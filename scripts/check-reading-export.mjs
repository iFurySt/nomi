import { build } from "esbuild";
import { createRequire } from "node:module";
import { cp, mkdtemp, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

if (process.platform !== "darwin") {
  console.log("macOS reading export check skipped on this platform.");
  process.exit(0);
}
const root = fileURLToPath(new URL("../", import.meta.url));
const reports = join(root, ".artifacts/reading-export");
await mkdir(reports, { recursive: true });
const output = await mkdtemp(join(reports, "run-"));
const require = createRequire(import.meta.url);
await cp(
  join(root, "apps/desktop/dist/brand/spectral"),
  join(output, "brand/spectral"),
  { recursive: true },
);
const main = join(output, "main.cjs");
await build({
  entryPoints: [join(root, "scripts/fixtures/reading-export-window.mjs")],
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
  },
);
if (run.error || run.status !== 0)
  throw run.error ?? Error("Reading export smoke failed");
console.log("Reading export smoke passed", output);
