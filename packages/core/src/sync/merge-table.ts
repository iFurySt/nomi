import { readWritingTableLayout } from "../canvas/table-markdown";
import {
  recordSource,
  type CollectionRecords,
} from "../canvas/collection-records";
import { equalJSON, type SyncEntity, type SyncRecord } from "./protocol";
import type { SyncConflict } from "./reconcile";

// Only accept one rectangular GFM table. Ignore delimiter padding and dash
// count, never alignment, inner whitespace, cell order, escapes or prose.
function table(source: string) {
  const layout = readWritingTableLayout(source);
  const body = source
    .slice(layout?.prefix.length ?? 0)
    .replace(/\r?\n(?:\r?\n)?$/, "");
  if (!body.startsWith("|") || body.includes("\\|")) return;
  const rows = body.split(/\r?\n/).map((line) => {
    if (line.length < 2 || !line.startsWith("|") || !line.endsWith("|"))
      return [];
    return line
      .slice(1, -1)
      .split("|")
      .map((cell) => {
        let start = 0,
          end = cell.length;
        while (cell[start] === " ") start++;
        while (end > start && cell[end - 1] === " ") end--;
        return cell.slice(start, end);
      });
  });
  const n = rows[0].length;
  if (
    rows.length < 3 ||
    !n ||
    n > 200 ||
    rows.some((row) => row.length !== n) ||
    (layout?.widths && layout.widths.length !== n) ||
    (layout?.kinds && layout.kinds.length !== n) ||
    !rows[1].every((cell) => /^:?-+:?$/.test(cell))
  )
    return;
  rows[1] = rows[1].map((cell) => cell.replace(/-+/, "-"));
  return { rows, layout };
}

export function equivalentTable(left: string, right: string) {
  const a = table(left),
    b = table(right);
  if (!a || !b || !equalJSON(a.rows, b.rows)) return;
  // Keep a complete original, never manufacture a hybrid of incompatible layouts.
  for (const [rich, other, source] of [
    [a, b, left],
    [b, a, right],
  ] as const) {
    if (
      (["kinds", "headers", "widths"] as const).every(
        (k) =>
          !other.layout?.[k] || equalJSON(rich.layout?.[k], other.layout[k]),
      )
    )
      return source;
  }
}

function plain(data: SyncEntity["data"] | null | undefined) {
  return (
    data?.type === "markdown" &&
    typeof data.source === "string" &&
    Object.keys(data).every((k) => ["id", "type", "source"].includes(k))
  );
}

type Entry = SyncEntity | SyncRecord;
// An edited table was removed on one branch, but a neighbour still carries
// every cell. Never deduplicate intentional repeats without that deletion.
export function foldTable(
  c: SyncConflict,
  base: Map<string, SyncRecord>,
  local: Map<string, SyncEntity>,
  remote: Map<string, SyncRecord>,
  merged: SyncEntity[],
) {
  if (
    !c.key.startsWith("block:") ||
    !plain(c.base?.data) ||
    !!c.local === !!c.remote?.data ||
    !c.remote ||
    c.remote.version <= c.base!.version
  )
    return false;
  const edited = c.local ?? c.remote;
  if (!plain(edited.data)) return false;
  const id = edited.id;
  const source = edited.data!.source as string;
  if (!table(source)) return false;
  const original = [...base.values()].find(
    (e) =>
      e.kind === "order" &&
      (e.data?.blocks as string[] | undefined)?.includes(id),
  );
  if (!original) return false;
  const key = "order:" + original.id;
  const order = original.data!.blocks as string[];
  const without = order.filter((k) => k !== id);
  if (
    !equalJSON((c.local ? local : remote).get(key)?.data?.blocks, order) ||
    !equalJSON((c.local ? remote : local).get(key)?.data?.blocks, without)
  )
    return false;
  const pos = order.indexOf(id);
  const matches = without.flatMap((other) => {
    const block = "block:" + other;
    const data = local.get(block)?.data;
    if (
      data?.type !== "markdown" ||
      typeof data.source !== "string" ||
      !equalJSON(data, remote.get(block)?.data)
    )
      return [];
    const richer = equivalentTable(source, data.source);
    if (!richer) return [];
    return [{ other, data, richer }];
  });
  if (matches.length !== 1) return false;
  const { other, data, richer } = matches[0];
  if (Math.abs(pos - order.indexOf(other)) !== 1) return false;
  const survivor = merged.find((e) => e.kind === "block" && e.id === other);
  if (!survivor || !equalJSON(survivor.data, data)) return false;
  // Also guard embedded references and opaque metadata. False positives
  // simply leave the conflict available for review.
  function referenced(entries: Iterable<Entry>) {
    for (const row of entries) {
      if (!row.data || (row.kind === "order" && row.id === original!.id))
        continue;
      const raw = JSON.stringify(row.data);
      if (!(row.kind === "block" && row.id === id) && raw.includes(id))
        return true;
      if (
        richer !== data.source &&
        !data.records &&
        !(row.kind === "block" && row.id === other) &&
        raw.includes(other)
      )
        return true;
    }
    return false;
  }
  if (
    referenced(base.values()) ||
    referenced(local.values()) ||
    referenced(remote.values())
  )
    return false;
  if (data.records && data.collection) {
    // Native rows own their projection. Never replace them with Markdown.
    const records = data.records as CollectionRecords;
    const layout = readWritingTableLayout(source);
    if (
      layout?.headers ||
      records.rows.some((row) => "noteId" in row) ||
      recordSource(records) !== data.source ||
      (layout?.kinds &&
        !equalJSON(layout.kinds, [
          "text",
          ...records.fields.map((f) =>
            f.type === "text" ? (f.format ?? "text") : f.type,
          ),
        ]))
    )
      return false;
  } else {
    if (!plain(data)) return false;
    survivor.data = { ...data, source: richer };
  }
  const index = merged.findIndex((e) => e.kind === "block" && e.id === id);
  if (index >= 0) merged.splice(index, 1);
  return true;
}
