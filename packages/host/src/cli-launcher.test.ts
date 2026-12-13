import { afterEach, describe, expect, it } from "vitest";
import {
  mkdtemp,
  mkdir,
  writeFile,
  symlink,
  readlink,
  readFile,
  rm,
  stat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { installLauncher } from "./cli-launcher";

const roots: string[] = [];
async function setup() {
  const home = await mkdtemp(join(tmpdir(), "Nomi user's $dir-"));
  roots.push(home);
  const bin = join(home, ".local", "bin");
  const entry = join(home, "test ' $main.mjs");
  await writeFile(
    entry,
    "console.log(JSON.stringify([process.env.NOMI_CLI_NAME,process.env.NOMI_MCP_CONNECTION,...process.argv.slice(2)]))",
  );
  return { home, bin, entry };
}
afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});
describe.skipIf(process.platform === "win32")("Nomi CLI launcher", () => {
  it("installs both channels independently and quotes paths and arguments without invoking system node", async () => {
    const { home, bin, entry } = await setup();
    for (const name of ["nomi", "nomi-dev"] as const) {
      const run = () => installLauncher(home, name, process.execPath, entry);
      expect(await run()).toEqual({ command: name });
      const before = await stat(join(bin, name));
      expect(before.mode & 0o777).toBe(0o700);
      expect(await run()).toEqual({ command: name });
      expect((await stat(join(bin, name))).ino).toBe(before.ino);
      const args = ["note", "create", "a ' $test", "--markdown", "$(example)"];
      expect(
        JSON.parse(
          execFileSync(name, args, {
            encoding: "utf8",
            env: { PATH: bin, NOMI_MCP_CONNECTION: "other" },
          }),
        ),
      ).toEqual([name, null, ...args]);
    }
    await installLauncher(home, "nomi", process.execPath, entry + ".moved");
    expect(await readFile(join(bin, "nomi"), "utf8")).toContain(".moved");
    expect(await readFile(join(bin, "nomi-dev"), "utf8")).not.toContain(
      ".moved",
    );
  });
  it("leaves an unrelated command and a dangling symlink alone", async () => {
    const { home, bin, entry } = await setup();
    await mkdir(bin, { recursive: true });
    await writeFile(join(bin, "nomi"), "custom");
    await symlink("missing", join(bin, "nomi-dev"));
    for (const name of ["nomi", "nomi-dev"] as const)
      expect(
        (await installLauncher(home, name, process.execPath, entry)).problem,
      ).toBe("conflict");
    expect(await readFile(join(bin, "nomi"), "utf8")).toBe("custom");
    expect(await readlink(join(bin, "nomi-dev"))).toBe("missing");
  });
  it("reports install failures without preventing app startup", async () => {
    const { home, entry } = await setup();
    await writeFile(join(home, ".local"), "occupied");
    expect(
      (await installLauncher(home, "nomi", process.execPath, entry)).problem,
    ).toBe("unavailable");
  });
});
