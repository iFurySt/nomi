import {
  link,
  lstat,
  mkdir,
  readFile,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

export type CliName = "nomi" | "nomi-dev";
export type LauncherStatus = {
  command: CliName;
  problem?: "conflict" | "unavailable";
};

function quote(value: string) {
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

/** Install only in the current user's bin directory. Never follow a command symlink. */
export async function installLauncher(
  home: string,
  command: CliName,
  runtime: string,
  entry: string,
): Promise<LauncherStatus> {
  const bin = join(home, ".local", "bin");
  const target = join(bin, command);
  const marker = "#!/bin/sh\n# Nomi managed launcher v1 (" + command + ")\n";
  const content =
    marker +
    "unset NODE_OPTIONS NODE_PATH NOMI_MCP_CONNECTION\nexport ELECTRON_RUN_AS_NODE=1 NOMI_CLI_NAME=" +
    command +
    "\nexec " +
    quote(runtime) +
    " " +
    quote(entry) +
    ' "$@"\n';
  try {
    await mkdir(bin, { recursive: true, mode: 0o755 });
    let replace = false;
    try {
      const info = await lstat(target);
      if (
        !info.isFile() ||
        info.uid !== process.getuid?.() ||
        info.size > 16384
      )
        return { command, problem: "conflict" };
      const current = await readFile(target, "utf8");
      if (!current.startsWith(marker)) return { command, problem: "conflict" };
      if (current === content && (info.mode & 0o777) === 0o700)
        return { command };
      replace = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const temp = join(bin, "." + command + "-" + randomUUID());
    await writeFile(temp, content, { flag: "wx", mode: 0o700 });
    try {
      if (replace) await rename(temp, target);
      else await link(temp, target); // No overwrite on first install, even if a command just appeared.
    } finally {
      await unlink(temp).catch(() => {});
    }
    return { command };
  } catch {
    return { command, problem: "unavailable" };
  }
}
