// Isolated host benchmark. No user paths, network or live workspace data.
import { build } from "esbuild";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const dir = await mkdtemp(join(tmpdir(), "nomi-library-perf-"));
try {
  const outfile = join(dir, "fixture.cjs");
  await build({
    stdin: {
      contents: `
    export {planPackages} from "./packages/host/src/nomi-package";
    export {treeFolder} from "./packages/host/src/note-directory-tree";
    export {snapshotJSON} from "./packages/host/src/document-files";
    export {DocumentStore} from "./packages/host/src/document-store";
    export {createCanvasDocument} from "./packages/core/src/canvas/index";
  `,
      resolveDir: process.cwd(),
    },
    bundle: true,
    platform: "node",
    outfile,
  });
  const {
    DocumentStore,
    createCanvasDocument,
    planPackages,
    treeFolder,
    snapshotJSON,
  } = createRequire(import.meta.url)(outfile);
  const store = () => new DocumentStore(join(dir, "config"), join(dir, "lib"));
  const doc = createCanvasDocument();
  const assets = [];
  for (let n = 0; n < 128; n++) {
    const blocks = [];
    for (let i = 0; i < 32; i++) {
      const id = "text." + n + "." + i;
      doc.blocks.push({ id, type: "markdown", source: "a".repeat(500) });
      blocks.push(id);
    }
    const bytes = new Uint8Array(256 * 1024).fill(n);
    const asset = {
      id: "asset." + n,
      name: "fixture.png",
      bytes: bytes.length,
      mime: "image/png",
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
    assets.push({ asset, bytes });
    doc.assets.push(asset);
    doc.blocks.push({ id: "image." + n, type: "image", asset: asset.id });
    blocks.push("image." + n);
    doc.notes.push({ id: "note." + n, title: "Fixture " + n, blocks });
  }
  const scope = { profile: "fixture", documentId: doc.id };
  const times = {};
  async function measure(label, run) {
    const start = performance.now();
    const result = await run();
    times[label] = Math.round((performance.now() - start) * 10) / 10;
    console.log(label, times[label], "ms");
    return result;
  }
  // Materialize the fixture without measuring thousands of initial journal fsyncs.
  const { path: root } = await store().status();
  const key =
    createHash("sha256")
      .update(JSON.stringify([scope.profile, doc.id]))
      .digest("hex") + ".nomi.json";
  const originals = Object.fromEntries(doc.assets.map((a) => [a.id, a]));
  const snapshot = {
    format: "nomi-library-document/1",
    profile: scope.profile,
    document: doc,
    originals,
    packageVersion: 1,
  };
  await writeFile(join(root, "workspaces", key), snapshotJSON(snapshot));
  for (const { asset, bytes } of assets)
    await writeFile(join(root, "assets", asset.sha256), bytes);
  const plan = planPackages(
    doc,
    undefined,
    new Map(assets.map(({ asset, bytes }) => [asset.id, Buffer.from(bytes)])),
  );
  for (const { path, files } of plan.values())
    for (const [name, bytes] of files) {
      const file = join(root, treeFolder(scope.profile, doc.id), path, name);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, bytes);
    }
  console.log(
    doc.notes.length,
    "notes",
    doc.blocks.length,
    "blocks",
    doc.assets.length,
    "assets",
  );
  const host = store();
  const read = (revision, reuse = false) =>
    host.load(scope.profile, doc.id, revision, reuse);
  const first = await measure("initial document", () =>
    host.openDocument ? host.openDocument(scope.profile, doc.id) : read(),
  );
  assert.equal(first.blocks.length, doc.blocks.length);
  await measure("first six previews", () =>
    Promise.all(
      doc.assets
        .slice(0, 6)
        .map((a) => host.asset(scope.profile, doc.id, a.id, a.sha256)),
    ),
  );
  assert.equal(
    await measure("verify / poll", () => read(doc.revision)),
    undefined,
  );
  assert.equal(
    (await measure("sync read", () => read(undefined, true))).revision,
    doc.revision,
  );
  await measure("unchanged poll", () => read(doc.revision));
  // Exercise the former one-minute expiry across a simulated idle hour.
  // Count real file opens, not a machine-dependent latency threshold.
  const now = Date.now,
    open = fs.open;
  let packageReads = 0;
  const prefix = join(root, treeFolder(scope.profile, doc.id)) + "/";
  try {
    fs.open = async (path, ...args) => {
      if (String(path).startsWith(prefix)) packageReads++;
      return open(path, ...args);
    };
    await measure("60 idle polls + sync reads", async () => {
      for (let n = 1; n <= 60; n++) {
        Date.now = () => now() + n * 61_000;
        const [unchanged, synced] = await Promise.all([
          read(doc.revision),
          read(undefined, true),
        ]);
        assert.equal(unchanged, undefined);
        assert.equal(synced.revision, doc.revision);
      }
    });
    assert.equal(packageReads, 0, "idle package file reads");
    console.log("idle package file reads", packageReads);
  } finally {
    fs.open = open;
    Date.now = now;
  }
  const edited = await measure("text save", () =>
    host.saveMarkdown({
      ...scope,
      baseRevision: doc.revision,
      revision: doc.revision + 1,
      changes: [{ id: "text.0.0", source: "edited" }],
    }),
  );
  assert.equal(
    (await measure("sync after text", () => read(undefined, true))).revision,
    edited.revision,
  );
  const next = structuredClone(edited);
  next.revision++;
  next.notes[2].title = "Updated";
  await measure("structural save", () =>
    host.save({
      ...scope,
      baseRevision: edited.revision,
      document: next,
      assets: [],
    }),
  );
  assert.deepEqual(
    await measure("verified reopen", () => store().load(scope.profile, doc.id)),
    next,
  );
  await host.dispose();
} finally {
  await rm(dir, { recursive: true, force: true });
}
