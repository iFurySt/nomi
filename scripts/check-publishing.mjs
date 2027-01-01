import { build } from "esbuild";
import { createRequire } from "node:module";
import { mkdtemp, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const reports = join(root, ".artifacts/publishing");
await mkdir(reports, { recursive: true });
const output = await mkdtemp(join(reports, "run-"));
const require = createRequire(import.meta.url);
const main = join(output, "main.cjs");
await build({
  entryPoints: [join(root, "scripts/fixtures/publishing.mjs")],
  outfile: main,
  platform: "node",
  bundle: true,
  external: ["electron"],
  format: "cjs",
});
const run = spawnSync(
  require("electron"),
  [require.resolve("./fixtures/background-electron.cjs"), main, root],
  {
    stdio: "inherit",
    timeout: 40000,
    env: { ...process.env, GIT_ALLOW_PROTOCOL: "file" },
  },
);
if (run.error || run.status !== 0)
  throw run.error ?? Error("Publishing smoke failed");
console.log("Publishing smoke passed", output);
