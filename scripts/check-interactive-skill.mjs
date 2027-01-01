import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const skill = path.join(root, "skills/nomi-interactive");
const scratch = await mkdtemp(path.join(tmpdir(), "nomi-skill-check-"));
const validator = path.join(skill, "scripts/validate.mjs");
function run(file, eventsFile, valid = true) {
  const r = spawnSync(
    process.execPath,
    [validator, file, ...(eventsFile ? [eventsFile] : [])],
    { encoding: "utf8", cwd: scratch },
  );
  assert.equal(r.status, valid ? 0 : 1, r.stderr);
  const result = JSON.parse(valid ? r.stdout : r.stderr);
  assert.equal(result.valid, valid);
  return result;
}
try {
  for (const name of [
    "temperature",
    "steps",
    "wave",
    "task-list",
    "chart",
    "shared",
    "axis",
    "clock",
    "square",
    "graph",
  ])
    run(path.join(skill, `assets/${name}.dil`));
  const events = path.join(scratch, "events.json");
  await writeFile(events, JSON.stringify([{ change: 0, value: 2.5 }]));
  const test = run(path.join(skill, "assets/temperature.dil"), events);
  assert.equal(test.state.temperature, 2.5);
  const bad = path.join(scratch, "invalid.dil");
  for (const source of [
    '{"nodes":[]}',
    "<card>{window.document}</card>",
    "<iframe/>",
  ]) {
    await writeFile(bad, source);
    run(bad, null, false);
  }
  console.log("DIL authoring, input replay and validation passed");
} finally {
  await rm(scratch, { recursive: true, force: true });
}
