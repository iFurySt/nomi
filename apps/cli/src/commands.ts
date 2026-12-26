import { z } from "zod";
import {
  descriptions,
  mutationTools,
  toolSchemas,
} from "../../../packages/core/src/automation/contract";
import type { DesktopClient } from "./client";
import { randomUUID } from "node:crypto";

// One path per tool, with optional positional shorthand for the common field.
// All other options, validation and help come from the shared input schema.
const routes: Record<string, [tool: string, positional?: string]> = {
  context: ["get_context"],
  search: ["search", "query"],
  apply: ["apply_changes", "operations"],
  "note list": ["list_notes"],
  "note get": ["get_note", "noteId"],
  "note create": ["create_note", "title"],
  "note update": ["update_note", "noteId"],
  "note move": ["move_note", "noteId"],
  "note trash": ["trash_note", "noteId"],
  "note open": ["open_note", "noteId"],
  "note property": ["set_note_property", "noteId"],
  "note references": ["get_references", "noteId"],
  "note import": ["import_note", "path"],
  "note export": ["export_note", "noteId"],
  "collection get": ["get_collection", "noteId"],
  "collection promote": ["promote_record", "noteId"],
  "collection set": ["set_collection", "noteId"],
  "block templates": ["get_block_templates"],
  "block list": ["list_blocks", "noteId"],
  "block get": ["get_block", "blockId"],
  "block insert": ["insert_blocks", "noteId"],
  "block update": ["update_block", "blockId"],
  "block edit": ["edit_text", "blockId"],
  "block move": ["move_blocks", "noteId"],
  "block link": ["link_blocks", "noteId"],
  "block remove": ["remove_blocks", "noteId"],
  "board get": ["get_board", "canvasBlockId"],
  "board edit": ["edit_board", "canvasBlockId"],
  "asset list": ["list_assets", "noteId"],
  "asset read": ["read_asset", "assetId"],
  "asset import": ["import_asset", "path"],
  "asset edit-images": ["edit_images"],
  "trash list": ["list_desktop_trash"],
  "trash restore": ["restore_desktop_note", "noteId"],
  "history trash": ["list_trash"],
  "history restore": ["restore_note", "changeId"],
  "history list": ["list_changes"],
  "history get": ["get_change", "changeId"],
  "history revert": ["revert_change", "changeId"],
};

const flag = (name: string) =>
  "--" + name.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
const help = (token?: string) => token === "--help" || token === "-h";
const print = (value: unknown) => console.log(JSON.stringify(value));

async function jsonInput(raw: string) {
  if (raw === "-") {
    if (process.stdin.isTTY) throw Error("Pipe a JSON object to --json -.");
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of process.stdin) {
      size += chunk.length;
      if (size > 3 * 1024 * 1024) throw Error("REQUEST_TOO_LARGE");
      chunks.push(chunk);
    }
    raw = Buffer.concat(chunks).toString("utf8");
  }
  const object = JSON.parse(raw);
  if (!object || Array.isArray(object) || typeof object !== "object")
    throw Error("--json expects an object.");
  return object;
}

function optionValue(schema: z.core.JSONSchema.JSONSchema, raw: string) {
  if (schema.type === "string") return raw;
  if (schema.anyOf?.some((s) => typeof s === "object" && s.type === "string")) {
    if (
      raw === "null" &&
      schema.anyOf.some((s) => typeof s === "object" && s.type === "null")
    )
      return null;
    if (
      !raw.startsWith("[") ||
      !schema.anyOf.some((s) => typeof s === "object" && s.type === "array")
    )
      return raw;
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw Error("Expected JSON for a structured, numeric or boolean argument.");
  }
}

export async function runCommand(
  name: string,
  argv: string[],
  client: DesktopClient,
) {
  const first = argv[0];
  if (first === "--schema" && argv.length === 1)
    return print(
      Object.fromEntries(
        Object.entries(routes).map(([path, [tool]]) => [path, tool]),
      ),
    );
  const paths = Object.keys(routes);
  const group = first && !help(first) ? first : "";
  const path = Object.hasOwn(routes, group)
    ? group
    : [group, argv[1]].join(" ");
  if (!Object.hasOwn(routes, path)) {
    const available = paths.filter((p) => !group || p.startsWith(group + " "));
    if (!available.length || (group && argv[1] && !help(argv[1])))
      throw Error("Unknown command. Run " + name + " --help.");
    console.log(
      "Usage: " +
        name +
        " " +
        (group ? group + " " : "") +
        "<command> [options]\n",
    );
    if (!group) {
      console.log("  mcp [--read-only]       Start the stdio MCP server");
      for (const module of new Set(paths.map((key) => key.split(" ")[0]))) {
        const actions = paths
          .filter((key) => key.startsWith(module + " "))
          .map((key) => key.split(" ")[1]);
        console.log(
          "  " +
            module.padEnd(23) +
            (actions.length
              ? actions.join("  ")
              : descriptions[routes[module][0]]),
        );
      }
      console.log(
        "\nExamples\n  " +
          name +
          " note list\n  " +
          name +
          ' note create "Ideas" --markdown "First draft"\n  ' +
          name +
          ' search "Ideas"',
      );
    } else
      for (const key of available) {
        const [tool, field] = routes[key];
        console.log(
          "  " +
            (key + (field ? " [" + field + "]" : "")).padEnd(30) +
            descriptions[tool],
        );
      }
    console.log(
      "\nUse --help or --schema after a command. Pass fields as --kebab-case options or --json OBJECT (use - for stdin). Results are JSON.",
    );
    return;
  }
  const [tool, positional] = routes[path];
  const schema = z.toJSONSchema(toolSchemas[tool], { io: "input" });
  const properties = schema.properties as Record<
    string,
    z.core.JSONSchema.JSONSchema
  >;
  const options = Object.entries(properties);
  const tail = argv.slice(path.split(" ").length);
  if (tail.length === 1 && tail[0] === "--schema") return print(schema);
  if (help(tail[0])) {
    console.log(
      name +
        " " +
        path +
        (positional ? " [" + positional + "]" : "") +
        " [options]\n" +
        descriptions[tool] +
        "\n",
    );
    for (const [key, s] of options) {
      const auto = ["workspaceId", "expectedRevision", "requestId"].includes(
        key,
      );
      console.log(
        "  " +
          flag(key).padEnd(26) +
          (s.enum?.join("|") ?? s.type ?? "JSON") +
          (auto
            ? " (automatic)"
            : schema.required?.includes(key)
              ? " (required)"
              : ""),
      );
    }
    console.log(
      "  --json <object|->         Supply tool fields as JSON or pipe stdin\n  --schema                  Print JSON Schema",
    );
    return;
  }
  const args: Record<string, unknown> = Object.create(null);
  const put = (key: string, value: unknown) => {
    if (Object.hasOwn(args, key)) throw Error("Duplicate argument " + key);
    args[key] = value;
  };
  for (let i = 0; i < tail.length; i++) {
    const word = tail[i];
    if (!word.startsWith("--")) {
      if (!positional) throw Error("Unexpected positional argument.");
      put(positional, optionValue(properties[positional], word));
      continue;
    }
    const at = word.indexOf("=");
    const key = at < 0 ? word : word.slice(0, at);
    const option = options.find(([k]) => flag(k) === key);
    if (!option && key !== "--json") throw Error("Unknown option " + key);
    const boolean = option?.[1].type === "boolean";
    const raw =
      at >= 0
        ? word.slice(at + 1)
        : boolean && !["true", "false"].includes(tail[i + 1])
          ? "true"
          : tail[++i];
    if (raw === undefined || (at < 0 && raw.startsWith("--")))
      throw Error("Missing value for " + key);
    if (option) put(option[0], optionValue(option[1], raw));
    else for (const [k, v] of Object.entries(await jsonInput(raw))) put(k, v);
  }
  const write = mutationTools.has(tool);
  if (
    tool !== "get_context" &&
    (args.workspaceId === undefined ||
      (write && args.expectedRevision === undefined))
  ) {
    const context = await client.call("get_context", {});
    if (args.workspaceId === undefined) args.workspaceId = context.workspaceId;
    if (write && args.expectedRevision === undefined)
      args.expectedRevision = context.revision;
  }
  if (write && args.requestId === undefined) args.requestId = randomUUID();
  try {
    const result = await client.call(tool, args);
    print(write ? { ...result, requestId: args.requestId } : result);
  } catch (e) {
    if (write && !(e instanceof z.ZodError)) {
      const { workspaceId, expectedRevision, requestId } = args;
      console.error(
        "Write identifiers (reuse with unchanged input for transport retries): " +
          JSON.stringify({ workspaceId, expectedRevision, requestId }),
      );
    }
    throw e;
  }
}
