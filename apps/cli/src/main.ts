import { homedir } from "node:os";
import { join } from "node:path";
import { startMcp } from "../../mcp/src/main";
import { DesktopClient } from "./client";
import { runCommand } from "./commands";
import { version } from "../../desktop/package.json";

async function main() {
  const argv = process.argv.slice(2);
  const command =
    process.env.NOMI_CLI_NAME === "nomi-dev" ? "nomi-dev" : "nomi";
  const app = command === "nomi-dev" ? "Nomi(Dev)" : "Nomi";
  const legacy =
    !process.env.NOMI_CLI_NAME &&
    (argv.includes("--connection") ||
      (!argv.some((a) => !a.startsWith("-")) &&
        !!process.env.NOMI_MCP_CONNECTION));
  if (argv[0] === "--version") return console.log(command + " " + version);
  if (argv[0] === "mcp" || legacy) {
    if (!legacy) argv.shift();
    let file = legacy ? process.env.NOMI_MCP_CONNECTION : undefined;
    let readOnly = false;
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] === "--read-only") readOnly = true;
      else if (argv[i] === "--connection" && legacy) {
        file = argv[++i];
        if (!file) throw Error("Missing --connection file.");
      } else if (argv[i] === "--help" || argv[i] === "-h")
        return console.log(
          command +
            " mcp [--read-only]\nServe local tools over stdio. Open " +
            app +
            " and enable Settings → MCP.",
        );
      else throw Error("Unknown MCP option.");
    }
    return startMcp(new DesktopClient(file ?? connectionFile(app), readOnly));
  }
  return runCommand(command, argv, new DesktopClient(connectionFile(app)));
}

function connectionFile(app: string) {
  const root =
    process.platform === "darwin"
      ? join(homedir(), "Library", "Application Support")
      : process.platform === "win32"
        ? process.env.APPDATA
        : process.env.XDG_CONFIG_HOME;
  return join(
    root || join(homedir(), ".config"),
    app,
    "mcp",
    "connection.json",
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Nomi command failed");
  process.exitCode = 1;
});
