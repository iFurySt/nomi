import { afterEach, expect, it, vi } from "vitest";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  writeFile,
  rename,
  rm,
  cp,
  stat,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createCanvasDocument,
  emptyCanvasScene,
  planNoteExport,
  applyCanvasCommands,
  type CanvasDocument,
} from "../../core/src/canvas/index";
import {
  temperatureProgram,
} from "../../core/src/interactive";
import * as files from "./document-files";
import { DocumentStore } from "./document-store";
import { DocumentObserver } from "./document-observer";
import {
  encodePackage,
  readPackage,
  readPackageTree,
  packageHash,
} from "./nomi-package";
import { commitTree } from "./note-directory-tree";
import { commitPackages, recoverPackages } from "./package-transaction";
const temps: string[] = [];
afterEach(async () => {
  for (const p of temps.splice(0))
    await rm(p, { recursive: true, force: true });
});
async function fixture(save = true) {
  const path = await mkdtemp(join(tmpdir(), "nomi-package-test-"));
  temps.push(path);
  const root = join(path, "library"),
    config = join(path, "config.json"),
    store = new DocumentStore(config, root);
  const doc = createCanvasDocument();
  doc.notes[0].title = "A";
  doc.notes[1].title = "B";
  doc.notes[1].parentId = doc.notes[0].id;
  const input = {
    profile: "local-device",
    documentId: doc.id,
    document: doc,
    assets: [],
    baseRevision: null,
  };
  await store.status();
  if (save) await store.save(input);
  const tree = join(root, "文稿");
  const load = async () => (await store.load(input.profile, doc.id))!;
  const put = (d: CanvasDocument, baseRevision: number) =>
    store.save({ ...input, document: d, baseRevision });
  return { path, root, tree, store, doc, input, load, put, config };
}
it("compacts large manifests without changing note order", async () => {
  const { tree, doc } = await fixture();
  const path = join(tree, "画布.nomi");
  const { document, manifest } = await readPackage(path);
  const order = Array.from(
    { length: 60000 },
    (_, i) => "n" + String(i).padStart(63, "0"),
  );
  const encoded = encodePackage(
    document,
    "board",
    doc.id,
    "画布.nomi",
    manifest.references,
    [],
    order,
    new Map(),
  );
  const bytes = encoded.get("document.json")!;
  expect(Buffer.byteLength(JSON.stringify(order, null, 4))).toBeGreaterThan(
    4 * 1024 * 1024,
  );
  expect(bytes.length).toBeLessThan(4 * 1024 * 1024);
  await writeFile(join(path, "document.json"), bytes);
  expect((await readPackage(path)).manifest.noteOrder).toEqual(order);
});

it("rechecks a valid manifest larger than 4 MiB against its initial bytes", async () => {
  const { tree, doc } = await fixture();
  const path = join(tree, "画布.nomi");
  const file = join(path, "document.json");
  const original = await readFile(file, "utf8");
  await writeFile(file, original + " ".repeat(4 * 1024 * 1024));
  expect((await readPackage(path)).document.id).toBe(doc.id);
});

it("round trips parent and child properties without putting them in Markdown", async () => {
  const f = await fixture();
  const definition = {
    id: "status",
    key: "Status",
    type: "select" as const,
    options: ["Open", "Done"],
  };
  const next = applyCanvasCommands(
    f.doc,
    f.doc.revision,
    f.doc.notes.map((note, i) => ({
      type: "set_note_properties",
      id: note.id,
      properties: [{ ...definition, value: i ? "Done" : "Open" }],
    })),
  );
  await f.put(next, f.doc.revision);
  const loaded = await f.load();
  expect(loaded.notes).toEqual(next.notes);
  expect(loaded.blocks).toEqual(f.doc.blocks);
});

it("keeps the revision of a synced child when the package reconstructs its parentId", async () => {
  const f = await fixture(false);
  const child = f.doc.notes[1];
  f.doc.notes[1] = {
    id: child.id,
    title: child.title,
    parentId: child.parentId,
    blocks: child.blocks,
  };
  await f.store.save(f.input);
  expect(await f.load()).toEqual(f.doc);
});

it("stores verbatim DIL in notes and embedded canvases", async () => {
  const f = await fixture(false);
  const diagram = { source: "<card>hello</card>\r\n" };
  const scene = emptyCanvasScene("scene.format");
  scene.blocks.push({
    id: "inner.lab",
    type: "interactive",
    program: temperatureProgram,
  });
  f.doc.blocks.push(
    { id: "outer.lab", type: "interactive", program: diagram },
    { id: "canvas.format", type: "canvas", scene },
  );
  f.doc.notes[0].blocks.push("outer.lab", "canvas.format");
  await f.store.save(f.input);
  const path = join(f.tree, "A.nomi");
  const saved = await readPackage(path);
  for (const [file, program] of [
    ["interactive/outer.lab.dil", diagram],
    [
      "canvases/canvas.format/interactive/inner.lab.dil",
      temperatureProgram,
    ],
  ] as const) {
    const source = saved.files.get(file)!.toString();
    expect(source).toEqual(program.source);
  }
  expect((await readPackage(path)).document).toEqual(saved.document);
});

it("round trips embedded native scenes, nested sources and originals through external edits and import", async () => {
  const f = await fixture();
  const scene = emptyCanvasScene("scene.inline");
  const bytes = Buffer.from("nested original");
  const asset = {
    id: "asset.inner",
    name: "inner.png",
    mime: "image/png",
    bytes: bytes.length,
    sha256: packageHash(bytes),
  };
  scene.assets = [asset];
  scene.blocks = [
    { id: "text.inner", type: "markdown", source: "Nested text" },
    { id: "image.inner", type: "image", asset: asset.id },
  ];
  scene.board.placements = [
    { id: "place.inner", content: "text.inner", x: 0, y: 0, width: 300 },
  ];
  const changed = applyCanvasCommands(f.doc, f.doc.revision, [
    {
      type: "add_block",
      noteId: f.doc.notes[0].id,
      asset,
      block: {
        id: "canvas.inline",
        type: "canvas",
        scene,
        preview: { width: 65, height: 320 },
      },
    },
  ]);
  await f.store.save({
    ...f.input,
    document: changed,
    baseRevision: f.doc.revision,
    assets: [{ asset, bytes }],
  });
  expect(await f.load()).toEqual(changed);
  const source = join(
    f.tree,
    "A.nomi",
    "canvases",
    "canvas.inline",
    "text",
    "text.inner.md",
  );
  expect(await readFile(source, "utf8")).toBe("Nested text");
  await writeFile(source, "External nested text");
  const external = await f.load();
  expect(external.blocks.find((b) => b.id === "canvas.inline")).toMatchObject({
    scene: {
      blocks: [{ source: "External nested text" }, { asset: asset.id }],
    },
  });
  const outside = join(f.path, "Drawing.nomi");
  await cp(join(f.tree, "A.nomi"), outside, { recursive: true });
  const id = await f.store.importPackage(outside),
    imported = await f.load(),
    note = imported.notes.find((n) => n.id === id)!;
  const block = imported.blocks.find(
    (b) => note.blocks.includes(b.id) && b.type === "canvas",
  )!;
  expect(block.id).not.toBe("canvas.inline");
  if (block.type !== "canvas") throw Error("Missing canvas");
  expect(block.scene.blocks[0]).toMatchObject({
    source: "External nested text",
  });
  expect(block.scene.assets[0].id).not.toBe(asset.id);
  expect(block.scene.blocks[1]).toMatchObject({
    asset: block.scene.assets[0].id,
  });
  expect(imported.assets.some((a) => a.id === block.scene.assets[0].id)).toBe(
    true,
  );
  expect(
    (await readPackage(outside)).document.blocks.find(
      (b) => b.id === "canvas.inline",
    ),
  ).toMatchObject({ scene: { assets: [asset] } });
  // This integration test performs several durable package saves, imports and
  // directory scans; shared Intel runners can exceed the unit-test 5s budget.
}, 15_000);
it("round trips all existing document semantics and standalone notes with physical children", async () => {
  const f = await fixture();
  expect(await f.load()).toEqual(f.doc);
  expect((await readdir(f.tree)).sort()).toEqual(["A.nomi", "画布.nomi"]);
  const a = await readPackage(join(f.tree, "A.nomi"));
  expect(a.document.notes[0].blocks).toEqual(f.doc.notes[0].blocks);
  expect(await readdir(join(a.path, "children"))).toEqual(["B.nomi"]);
  const copied = join(f.path, "Detached.nomi");
  await cp(a.path, copied, { recursive: true });
  const standalone = await readPackageTree(f.path, copied);
  expect(standalone.document.notes).toHaveLength(2);
  expect(standalone.document.blocks).toEqual(
    f.doc.blocks.filter((b) =>
      f.doc.notes.some((n) => n.blocks.includes(b.id)),
    ),
  );
});
it("opens committed Markdown first, then reconciles external edits before sync or save", async () => {
  const f = await fixture();
  const { profile, documentId } = f.input;
  const id = f.doc.notes[0].blocks[0];
  const local = await f.store.saveMarkdown({
    profile,
    documentId,
    baseRevision: f.doc.revision,
    revision: f.doc.revision + 1,
    changes: [{ id, source: "local" }],
  });
  await writeFile(join(f.tree, "A.nomi", "text", id + ".md"), "external");
  const host = new DocumentStore(f.config, f.root);
  expect(await host.openDocument(profile, documentId)).toEqual(local);
  const verified = await host.load(profile, documentId, undefined, true);
  expect(verified?.revision).toBe(local.revision + 1);
  expect(verified?.blocks.find((b) => b.id === id)).toMatchObject({
    source: "external",
  });
  await expect(
    host.saveMarkdown({
      profile,
      documentId,
      baseRevision: local.revision,
      revision: local.revision + 1,
      changes: [{ id, source: "race" }],
    }),
  ).rejects.toThrow();
  expect(await f.load()).toEqual(verified);
});
it("never promotes a display checkpoint to verified data after a package fails validation", async () => {
  const f = await fixture();
  const { profile, documentId } = f.input;
  await f.store.load(profile, documentId, undefined, true);
  await writeFile(join(f.tree, "A.nomi", "document.json"), "{");
  expect(await f.store.openDocument(profile, documentId)).toEqual(f.doc);
  await expect(
    f.store.load(profile, documentId, f.doc.revision),
  ).rejects.toThrow();
  await expect(
    f.store.load(profile, documentId, undefined, true),
  ).rejects.toThrow();
  await expect(
    f.store.saveMarkdown({
      profile,
      documentId,
      baseRevision: f.doc.revision,
      revision: f.doc.revision + 1,
      changes: [{ id: f.doc.notes[0].blocks[0], source: "race" }],
    }),
  ).rejects.toThrow();
});
it("does not relocate the parent or board when renaming one child", async () => {
  const f = await fixture();
  const next = structuredClone(f.doc);
  next.revision++;
  next.notes[1].title = "C";
  const journal: string[] = [];
  const original = files.atomicFile;
  const spy = vi
    .spyOn(files, "atomicFile")
    .mockImplementation(async (path, bytes) => {
      if (path.endsWith(".package-journal")) {
        const ops = JSON.parse(bytes.toString()).operations;
        journal.push(
          ...ops
            .filter((op: { type: string }) => op.type === "move")
            .map((op: { from: string }) => op.from),
        );
      }
      return original(path, bytes);
    });
  try {
    await f.put(next, f.doc.revision);
  } finally {
    spy.mockRestore();
  }
  expect(journal).toContain("文稿/A.nomi/children/B.nomi");
  expect(journal).not.toContain("文稿/A.nomi");
  expect(journal).not.toContain("文稿/画布.nomi");
  expect(await f.load()).toEqual(next);
});
it("reads direct markdown edits without requiring revisions, and rejects stale local saves", async () => {
  const f = await fixture(),
    id = f.doc.notes[0].blocks[0];
  await writeFile(
    join(f.tree, "A.nomi", "text", id + ".md"),
    "# AI changed\n\n$E=mc^2$\n",
  );
  const external = await f.load();
  expect(external.blocks.find((b) => b.id === id)).toMatchObject({
    source: "# AI changed\n\n$E=mc^2$\n",
  });
  expect(external.revision).toBe(f.doc.revision + 1);
  expect((await f.load()).revision).toBe(external.revision);
  await expect(
    f.put({ ...f.doc, revision: f.doc.revision + 1 }, f.doc.revision),
  ).rejects.toThrow("另一处修改");
});
it("writes only changed source files and keeps package and unchanged source inodes", async () => {
  const f = await fixture();
  const a = join(f.tree, "A.nomi"),
    b = join(a, "children", "B.nomi");
  const before = await stat(a),
    child = await stat(b),
    file = join(b, "document.json"),
    previous = await stat(file);
  const edited = applyCanvasCommands(f.doc, f.doc.revision, [
    {
      type: "set_markdown",
      id: f.doc.notes[0].blocks[0],
      source: "Changed only A",
    },
  ]);
  await f.put(edited, f.doc.revision);
  expect((await stat(a)).ino).toBe(before.ino);
  expect((await stat(b)).ino).toBe(child.ino);
  expect((await stat(file)).mtimeMs).toBe(previous.mtimeMs);
  expect(await f.load()).toEqual(edited);
});
it("preserves unknown files, actual parent relations, and inodes through app move and undo", async () => {
  const f = await fixture(),
    path = join(f.tree, "A.nomi", "children", "B.nomi");
  await writeFile(join(path, "keep.txt"), "ordinary file");
  const before = await stat(path);
  const moved = applyCanvasCommands(f.doc, f.doc.revision, [
    { type: "move_note", id: f.doc.notes[1].id, parentId: null },
  ]);
  moved.notes[0].title = "Renamed";
  await f.put(moved, f.doc.revision);
  expect((await stat(join(f.tree, "B.nomi"))).ino).toBe(before.ino);
  expect(await readFile(join(f.tree, "B.nomi", "keep.txt"), "utf8")).toBe(
    "ordinary file",
  );
  expect(await f.load()).toEqual(moved);
  await f.put({ ...f.doc, revision: moved.revision + 1 }, moved.revision);
  expect((await stat(path)).ino).toBe(before.ino);
});
it("reads Finder rename, child moves and removal without deleting retained content", async () => {
  const f = await fixture();
  await rename(
    join(f.tree, "A.nomi", "children", "B.nomi"),
    join(f.tree, "B moved.nomi"),
  );
  await rename(join(f.tree, "A.nomi"), join(f.tree, "A renamed.nomi"));
  const d = await f.load();
  expect(d.notes.map((n) => n.title)).toEqual(["A renamed", "B moved"]);
  expect(d.notes[1].parentId).toBeUndefined();
  await rm(join(f.tree, "A renamed.nomi"), { recursive: true });
  const next = await f.load();
  expect(next.notes.map((n) => n.title)).toEqual(["B moved"]);
  expect(next.blocks).toEqual(f.doc.blocks);
  expect(
    next.board.placements.some((p) => p.content === f.doc.notes[0].id),
  ).toBe(false);
});
it("new valid packages are discovered and importing creates independent identities and content", async () => {
  const f = await fixture();
  const outside = join(f.path, "External.nomi");
  await cp(join(f.tree, "A.nomi"), outside, { recursive: true });
  const id = await f.store.importPackage(outside);
  const d = await f.load();
  expect(d.notes).toHaveLength(4);
  expect(id).not.toBe(f.doc.notes[0].id);
  expect(d.notes.find((n) => n.id === id)?.title).toBe("External");
  expect((await readPackage(outside)).manifest.packageId).toBe(
    f.doc.notes[0].id,
  );
  expect(new Set(d.blocks.map((b) => b.id)).size).toBe(d.blocks.length);
});
it("keeps AVIF originals and uses the detected extension on export", async () => {
  const f = await fixture(false);
  const bytes = await readFile(
    new URL("../../../scripts/fixtures/teal.avif", import.meta.url),
  );
  const asset = {
    id: "asset.avif",
    name: "photo.bin",
    mime: "image/avif",
    sha256: packageHash(bytes),
    bytes: bytes.length,
  };
  f.doc.assets.push(asset);
  f.doc.blocks.push({ id: "b_photo", type: "image", asset: asset.id });
  f.doc.notes[0].blocks.push("b_photo");
  await f.store.save({ ...f.input, assets: [{ asset, bytes }] });
  const entry = await readPackage(join(f.tree, "A.nomi"));
  expect(entry.manifest.assetPaths[asset.id]).toBe(`assets/${asset.sha256}.avif`);
  expect(entry.assets.get(asset.id)).toEqual(bytes);
  const exported = planNoteExport(entry.document, f.doc.notes[0].id, {
    format: "markdown",
    slug: "photo",
    date: "2026-12-29",
    lang: "zh",
    tags: [],
  });
  expect(exported.markdown).toMatch(/!\[photo\.bin\]\(.*\.avif\)/);
});
it("self-contained assets survive import into a new library without the original library", async () => {
  const f = await fixture(false),
    bytes = Buffer.from("portable attachment"),
    asset = {
      id: "asset.test",
      name: "sample.pdf",
      mime: "application/pdf",
      sha256: packageHash(bytes),
      bytes: bytes.length,
    };
  f.doc.assets.push(asset);
  f.doc.blocks.push({ id: "b_file", type: "file", asset: asset.id });
  f.doc.notes[0].blocks.push("b_file");
  await f.store.save({ ...f.input, assets: [{ asset, bytes }] });
  const copied = join(f.path, "Detached.nomi");
  await cp(join(f.tree, "A.nomi"), copied, { recursive: true });
  await rm(f.root, { recursive: true });
  const target = new DocumentStore(
    join(f.path, "target.json"),
    join(f.path, "target"),
  );
  await target.importPackage(copied);
  const loaded = (await target.load("local-device", "document.home"))!;
  const imported = loaded.assets.find((a) => a.sha256 === asset.sha256)!;
  expect(
    (await target.asset("local-device", "document.home", imported.id))?.bytes,
  ).toEqual(new Uint8Array(bytes));
});
it("shared block has one owner, live references and a usable detached fallback", async () => {
  const f = await fixture(false);
  const id = f.doc.notes[0].blocks[0];
  f.doc.notes[1].blocks.push(id);
  await f.store.save(f.input);
  const b = await readPackage(join(f.tree, "A.nomi", "children", "B.nomi"));
  expect(b.manifest.references[id]).toBe(f.doc.notes[0].id);
  await writeFile(join(f.tree, "A.nomi", "text", id + ".md"), "Shared edit");
  const d = await f.load();
  expect(d.blocks.find((b) => b.id === id)).toMatchObject({
    source: "Shared edit",
  });
  expect(d.notes[1].blocks).toContain(id);
  await f.put({ ...d, revision: d.revision + 1 }, d.revision);
  const standalone = await readPackageTree(f.tree, b.path);
  expect(standalone.document.blocks.find((b) => b.id === id)).toMatchObject({
    source: "Shared edit",
  });
});
it("rejects duplicate identities, symlink escape and future versions without replacing snapshots", async () => {
  const f = await fixture();
  const path = join(f.tree, "A.nomi");
  await cp(path, join(f.tree, "Copy.nomi"), { recursive: true });
  await expect(f.load()).rejects.toThrow("重复");
  await rm(join(f.tree, "Copy.nomi"), { recursive: true });
  const file = join(path, "document.json"),
    raw = await readFile(file, "utf8"),
    manifest = JSON.parse(raw);
  manifest.version = 999;
  await writeFile(file, JSON.stringify(manifest));
  await expect(f.load()).rejects.toThrow("版本");
  await writeFile(file, raw);
  const text = join(path, "text");
  await rename(text, text + "-saved");
  await symlink(text + "-saved", text);
  await expect(f.load()).rejects.toThrow("符号链接");
});
it("invalid or missing source can be repaired and then read without losing the previous data", async () => {
  const f = await fixture();
  const path = join(f.tree, "A.nomi", "document.json"),
    saved = await readFile(path);
  await writeFile(path, "{");
  await expect(f.load()).rejects.toThrow();
  await writeFile(path, saved);
  expect(await f.load()).toEqual(f.doc);
});
it("migrates legacy physical folders and retains the complete previous tree and DSL", async () => {
  const f = await fixture(false);
  const key =
    packageHash(JSON.stringify(["local-device", f.doc.id])) + ".nomi.json";
  const legacy = {
    format: "nomi-library-document/1",
    profile: "local-device",
    document: f.doc,
    originals: {},
    treeVersion: 1,
  };
  await commitTree(f.root, "文稿", key, legacy, f.doc);
  await writeFile(join(f.tree, "A", "keep.txt"), "legacy extra");
  expect(await f.load()).toEqual(f.doc);
  expect(await readdir(f.tree)).toContain("A.nomi");
  const histories = await readdir(join(f.root, ".nomi-history"));
  let backup = false;
  for (const h of histories) {
    try {
      expect(
        await readFile(
          join(f.root, ".nomi-history", h, "legacy-tree", "A", "keep.txt"),
          "utf8",
        ),
      ).toBe("legacy extra");
      backup = true;
    } catch {}
  }
  expect(backup).toBe(true);
});
it("rebuilds the workspace projection from packages if the cache file is missing", async () => {
  const f = await fixture();
  for (const file of await readdir(join(f.root, "workspaces")))
    await rm(join(f.root, "workspaces", file));
  expect(await f.load()).toEqual(f.doc);
});
it("portable title names handle duplicates and invalid filename characters", async () => {
  const f = await fixture(false);
  f.doc.notes[0].title = "A/B";
  f.doc.notes[1].title = "A/B";
  delete f.doc.notes[1].parentId;
  await f.store.save(f.input);
  expect((await readdir(f.tree)).sort()).toEqual([
    "A B (2).nomi",
    "A B.nomi",
    "画布.nomi",
  ]);
  expect(await f.load()).toEqual(f.doc);
});
it("adds child packages without moving existing manuscripts into transaction storage", async () => {
  const f = await fixture();
  const doc = await f.load();
  const added = {
    ...doc.notes[1],
    id: "new.child",
    title: "New child",
    blocks: [],
  };
  doc.notes.push(added);
  const journals: { type: string }[][] = [];
  const atomic = files.atomicFile;
  const publish = vi
    .spyOn(files, "atomicFile")
    .mockImplementation(async (path, bytes) => {
      if (path.endsWith(".package-journal"))
        journals.push(JSON.parse(bytes.toString()).operations);
      await atomic(path, bytes);
    });
  try {
    const base = doc.revision++;
    await f.put(doc, base);
    expect(await f.load()).toEqual(doc);
    expect(journals).toHaveLength(1);
    expect(journals[0].some((op) => op.type === "move")).toBe(false);
  } finally {
    publish.mockRestore();
  }
});
it("reclaims old sources after a package move and retains their exact bytes", async () => {
  const f = await fixture();
  const doc = await f.load();
  const note = doc.notes[0];
  const name = "text/restored.md";
  const stale = Buffer.from("previous text\r\n");
  await writeFile(join(f.tree, "A.nomi", name), stale);
  await writeFile(join(f.tree, "A.nomi", "private.txt"), "unrelated");
  note.title = "Renamed";
  note.blocks.push("restored");
  doc.blocks.push({
    type: "markdown",
    id: "restored",
    source: "restored text",
  });
  const base = doc.revision++;
  await f.put(doc, base);
  expect(await f.load()).toEqual(doc);
  expect(await readFile(join(f.tree, "Renamed.nomi", name), "utf8")).toBe(
    "restored text",
  );
  expect(
    await readFile(join(f.tree, "Renamed.nomi", "private.txt"), "utf8"),
  ).toBe("unrelated");
  const history = join(f.root, ".nomi-history");
  const copies = await readdir(history, { recursive: true });
  const copy = copies.find((p) =>
    p.endsWith("/unlisted/" + note.id + "/" + name),
  );
  expect(await readFile(join(history, copy!))).toEqual(stale);
});

it("detects edits to a reclaimed source even when its bytes initially match", async () => {
  const f = await fixture();
  const previous = await readPackageTree(f.tree);
  const doc = structuredClone(previous.document);
  doc.revision++;
  doc.blocks.push({ type: "markdown", id: "restored", source: "first" });
  doc.notes[0].blocks.push("restored");
  const file = join(f.tree, "A.nomi", "text/restored.md");
  await writeFile(file, "first");
  const key =
    packageHash(JSON.stringify([f.input.profile, doc.id])) + ".nomi.json";
  const snapshot = JSON.parse(
    await readFile(join(f.root, "workspaces", key), "utf8"),
  );
  await expect(
    commitPackages(
      f.root,
      "文稿",
      key,
      { ...snapshot, document: doc },
      doc,
      previous,
      previous.originals,
      () => writeFile(file, "concurrent edit"),
    ),
  ).rejects.toThrow("外部修改");
  expect(await readFile(file, "utf8")).toBe("concurrent edit");
  expect(await readdir(join(f.root, "workspaces"))).not.toContain(
    key + ".package-journal",
  );
  expect(await f.load()).toEqual(previous.document);
});
it.each([1, 2])(
  "resumes an interrupted v%i transaction without overwriting later external writes",
  async (version) => {
    const f = await fixture();
    const key =
        packageHash(JSON.stringify(["local-device", f.doc.id])) + ".nomi.json",
      token = "00000000-0000-4000-8000-000000000001";
    const source = `.nomi-history/${token}/staged/0`,
      target = "文稿/A.nomi/text/" + f.doc.notes[0].blocks[0] + ".md";
    await mkdir(join(f.root, ".nomi-history", token, "staged"), {
      recursive: true,
    });
    const old = await readFile(join(f.root, target));
    const next = Buffer.from("Recovered edit");
    await writeFile(join(f.root, source), next);
    const journal = {
      version,
      token,
      cursor: 0,
      operations: [
        {
          type: "write",
          path: target,
          source,
          before: packageHash(old),
          after: packageHash(next),
        },
      ],
    };
    const pointer = join(f.root, "workspaces", key + ".package-journal");
    await writeFile(pointer, JSON.stringify(journal));
    await recoverPackages(f.root, key);
    expect(await readFile(join(f.root, target), "utf8")).toBe("Recovered edit");
    await writeFile(pointer, JSON.stringify(journal));
    await writeFile(join(f.root, target), "Newer external");
    await expect(recoverPackages(f.root, key)).rejects.toThrow("外部修改");
    expect(await readFile(join(f.root, target), "utf8")).toBe("Newer external");
  },
);
it("opens a detached board with its complete note fallback, shapes, connectors and interaction sources", async () => {
  const f = await fixture(false);
  f.doc.blocks.push({
    id: "shape.test",
    type: "shape",
    shape: "diamond",
    text: "Decision",
    tone: "sage",
  });
  f.doc.board.placements.push({
    id: "place.shape",
    content: "shape.test",
    x: 50,
    y: 50,
    width: 120,
    height: 100,
  });
  f.doc.board.connectors = [
    {
      id: "connection.test",
      from: { placement: "place.start", side: "e" },
      to: { placement: "place.shape", side: "n" },
      routing: "rounded",
      style: "dashed",
      startArrow: false,
      endArrow: true,
      label: "link",
      waypoints: [{ x: 30, y: 40 }],
    },
  ];
  await f.store.save(f.input);
  const board = join(f.path, "Board.nomi");
  await cp(join(f.tree, "画布.nomi"), board, { recursive: true });
  expect((await readPackageTree(f.path, board)).document).toEqual(f.doc);
  const pkg = await readPackage(board);
  expect([...pkg.files.keys()].some((p) => p.startsWith("interactive/"))).toBe(
    true,
  );
});
it("reads sibling ordering from package childOrder and retains complete deletion backup", async () => {
  const f = await fixture();
  let d = applyCanvasCommands(f.doc, f.doc.revision, [
    {
      type: "add_note",
      note: {
        id: "note.third",
        title: "C",
        blocks: [],
        parentId: f.doc.notes[0].id,
      },
    },
  ]);
  await f.put(d, f.doc.revision);
  const file = join(f.tree, "A.nomi", "document.json");
  const m = JSON.parse(await readFile(file, "utf8"));
  m.childOrder.reverse();
  await writeFile(file, JSON.stringify(m));
  d = await f.load();
  expect(
    d.notes.filter((n) => n.parentId === f.doc.notes[0].id).map((n) => n.title),
  ).toEqual(["C", "B"]);
  const gone = applyCanvasCommands(d, d.revision, [
    { type: "delete_note", id: f.doc.notes[0].id },
  ]);
  await f.put(gone, d.revision);
  expect((await f.load()).notes).toHaveLength(0);
  const history = join(f.root, ".nomi-history");
  let saved = false;
  for (const token of await readdir(history)) {
    try {
      if (
        JSON.parse(await readFile(join(history, token, "before.json"), "utf8"))
          .document.revision === d.revision
      )
        saved = true;
    } catch {}
  }
  expect(saved).toBe(true);
});

it("keeps note icons in standalone packages and remaps image IDs on import", async () => {
  const f = await fixture(false);
  const bytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jAusAAAAASUVORK5CYII=",
    "base64",
  );
  const asset = {
    id: "icon.portable",
    name: "icon.png",
    mime: "image/png",
    bytes: bytes.length,
    sha256: packageHash(bytes),
  };
  f.doc.assets.push(asset);
  f.doc.notes[0].icon = { type: "image", asset: asset.id };
  f.doc.notes[1].icon = { type: "emoji", value: "🧑🏽‍💻" };
  await f.store.save({ ...f.input, assets: [{ asset, bytes }] });
  expect((await f.load()).notes).toEqual(f.doc.notes);
  const a = await readPackage(join(f.tree, "A.nomi"));
  expect(a.assets.get(asset.id)).toEqual(bytes);
  const copy = join(f.path, "Icon.nomi");
  await cp(a.path, copy, { recursive: true });
  await rm(f.root, { recursive: true });
  const target = new DocumentStore(
    join(f.path, "target.json"),
    join(f.path, "target"),
  );
  await target.importPackage(copy);
  const loaded = (await target.load("local-device", "document.home"))!;
  const imported = loaded.notes.find((n) => n.icon?.type === "image")!;
  expect(imported.icon!.type).toBe("image");
  if (imported.icon?.type !== "image") throw Error("Image icon missing");
  expect(imported.icon.asset).not.toBe(asset.id);
  expect(
    (await target.asset("local-device", "document.home", imported.icon.asset))
      ?.bytes,
  ).toEqual(new Uint8Array(bytes));
  expect(
    loaded.notes.some((n) => n.icon?.type === "emoji" && n.icon.value === "🧑🏽‍💻"),
  ).toBe(true);
});

it("retains future manifest and document fields through external reads, editing, moving and reopening", async () => {
  const f = await fixture();
  for (const name of ["A.nomi", "画布.nomi"]) {
    const path = join(f.tree, name, "document.json");
    const raw = JSON.parse(await readFile(path, "utf8"));
    raw.futureManifest = { label: name };
    raw.document.futureDocument = { label: name };
    raw.document.board.futureBoard = { label: name };
    raw.document.notes[0].futureNote = { label: "retained" };
    raw.document.blocks[0].futureBlock = { label: "retained" };
    await writeFile(path, JSON.stringify(raw));
  }
  const loaded = await f.load();
  const edited = applyCanvasCommands(loaded, loaded.revision, [
    {
      type: "set_markdown",
      id: loaded.notes[0].blocks[0],
      source: "Edited with future metadata",
    },
    { type: "rename_note", id: loaded.notes[0].id, title: "Renamed" },
  ]);
  await f.put(edited, loaded.revision);
  for (const [name, original] of [
    ["Renamed.nomi", "A.nomi"],
    ["画布.nomi", "画布.nomi"],
  ]) {
    const raw = JSON.parse(
      await readFile(join(f.tree, name, "document.json"), "utf8"),
    );
    expect(raw.futureManifest).toEqual({ label: original });
    expect(raw.document.futureDocument).toEqual({ label: original });
    expect(raw.document.board.futureBoard).toEqual({ label: original });
    expect(raw.document.notes[0].futureNote).toEqual({ label: "retained" });
    expect(raw.document.blocks[0].futureBlock).toEqual({ label: "retained" });
  }
  expect(
    await new DocumentStore(f.config, f.root).load(f.input.profile, f.doc.id),
  ).toEqual(edited);
  // No revision churn on unchanged reads, and package-local metadata survives subsequent writes.
  expect(await f.load()).toEqual(edited);
});

it("retains extension fields on interactive file declarations without relaxing the program", async () => {
  const f = await fixture();
  const path = join(f.tree, "画布.nomi", "document.json");
  const raw = JSON.parse(await readFile(path, "utf8"));
  const block = raw.document.blocks.find((b: any) => b.type === "interactive");
  block.futureDescription = { text: "Learning" };
  await writeFile(path, JSON.stringify(raw));
  const loaded = await f.load();
  expect(loaded.blocks.find((b) => b.id === block.id)).toHaveProperty(
    "futureDescription",
    block.futureDescription,
  );
  const saved = JSON.parse(await readFile(path, "utf8"));
  expect(
    saved.document.blocks.find((b: any) => b.id === block.id).futureDescription,
  ).toEqual(block.futureDescription);
});

it("round trips note reference blocks and remaps only imported targets", async () => {
  const f = await fixture(false);
  f.doc.blocks.push(
    {
      id: "ref.child",
      type: "note-reference",
      documentId: f.doc.id,
      noteId: f.doc.notes[1].id,
      title: "B",
    },
    {
      id: "ref.external",
      type: "note-reference",
      documentId: "document.external",
      noteId: "note.external",
      title: "External",
    },
  );
  f.doc.notes[0].blocks.push("ref.child", "ref.external");
  await f.store.save(f.input);
  expect((await f.load()).blocks).toEqual(f.doc.blocks);
  const single = await readPackage(join(f.tree, "A.nomi"));
  expect(
    single.document.blocks.find((b) => b.id === "ref.child"),
  ).toMatchObject({ type: "note-reference", noteId: f.doc.notes[1].id });
  const copy = join(f.path, "Copy.nomi");
  await cp(join(f.tree, "A.nomi"), copy, { recursive: true });
  const root = await f.store.importPackage(copy);
  const next = await f.load(),
    parent = next.notes.find((n) => n.id === root)!;
  const child = next.notes.find((n) => n.parentId === root)!;
  const references = next.blocks.filter(
    (b) => parent.blocks.includes(b.id) && b.type === "note-reference",
  );
  expect(references).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ noteId: child.id, documentId: next.id }),
      expect.objectContaining({
        noteId: "note.external",
        documentId: "document.external",
      }),
    ]),
  );
});

it("saves, edits and reopens a library past the original package and child-order limits", async () => {
  const { store, input, config, root } = await fixture(false);
  const doc = input.document;
  for (let i = 0; i < 110; i++) {
    doc.notes.push({
      id: `child.${i}`,
      title: `Child ${i}`,
      parentId: doc.notes[0].id,
      blocks: [],
    });
  }
  await store.save(input);
  const reopened = new DocumentStore(config, root);
  expect(await reopened.load(input.profile, doc.id)).toEqual(doc);
  await reopened.load(input.profile, doc.id, doc.revision);
  expect(
    await reopened.load(input.profile, doc.id, doc.revision),
  ).toBeUndefined();
  const edited = applyCanvasCommands(doc, doc.revision, [
    { type: "rename_note", id: "child.109", title: "Edited" },
  ]);
  await reopened.save({
    ...input,
    document: edited,
    baseRevision: doc.revision,
  });
  expect(await reopened.load(input.profile, doc.id, doc.revision)).toEqual(
    edited,
  );
}, 30000);

it("checkpoints just the changed Markdown and updates every portable copy", async () => {
  const f = await fixture(false);
  const block = f.doc.blocks.find(
    (b) => b.type === "markdown" && f.doc.notes[0].blocks.includes(b.id),
  )!;
  f.doc.notes[1].blocks.push(block.id);
  await f.store.save(f.input);
  const key = (await readdir(join(f.root, "workspaces")))[0];
  const snapshot = join(f.root, "workspaces", key);
  const base = await stat(snapshot);
  const editedAt = "2026-12-20T01:02:03.000Z";
  const changes = [{ id: block.id, source: "Edited\n\n正文 📝", editedAt }];
  const request = {
    ...f.input,
    baseRevision: f.doc.revision,
    revision: f.doc.revision + 2,
    changes,
  };
  const saved = await f.store.saveMarkdown(request);
  expect(saved.notes.map((n) => n.editedAt)).toEqual([editedAt, editedAt]);
  expect(
    (await readPackage(join(f.tree, "A.nomi"))).document.notes[0].editedAt,
  ).toBe(editedAt);
  for (const dir of ["画布.nomi", "A.nomi", "A.nomi/children/B.nomi"]) {
    expect(
      await readFile(join(f.tree, dir, "text", block.id + ".md"), "utf8"),
    ).toBe(changes[0].source);
  }
  expect((await stat(snapshot)).ino).toBe(base.ino);
  expect(
    await new DocumentStore(f.config, f.root).load(f.input.profile, f.doc.id),
  ).toEqual(saved);
  await expect(f.store.saveMarkdown(request)).rejects.toThrow();
  const target = join(f.path, "moved");
  await mkdir(target);
  await f.store.relocate(target);
  expect(await f.load()).toEqual(saved);
  const changed = applyCanvasCommands(saved, saved.revision, [
    { type: "rename_note", id: f.doc.notes[0].id, title: "Renamed" },
  ]);
  await f.put(changed, saved.revision);
  expect(await f.load()).toEqual(changed);
});

it("preserves external changes across incremental edits and structural checkpoints", async () => {
  const f = await fixture();
  const block = f.doc.blocks.find(
    (b) => b.type === "markdown" && f.doc.notes[0].blocks.includes(b.id),
  )!;
  const owner = join(f.tree, "A.nomi", "text", block.id + ".md");
  const request = {
    ...f.input,
    baseRevision: f.doc.revision,
    revision: f.doc.revision + 1,
    changes: [{ id: block.id, source: "Local" }],
  };
  await writeFile(owner, "External");
  await expect(f.store.saveMarkdown(request)).rejects.toThrow(/外部/);
  expect(await readFile(owner, "utf8")).toBe("External");
  const external = await f.load();
  const saved = await f.store.saveMarkdown({
    ...request,
    baseRevision: external.revision,
    revision: external.revision + 1,
  });
  const snapshot = (await readdir(join(f.root, "workspaces"))).find((p) =>
    p.endsWith(".nomi.json"),
  )!;
  await rm(join(f.root, "workspaces", snapshot));
  expect(await f.load()).toEqual(saved);
  const next = applyCanvasCommands(saved, saved.revision, [
    { type: "rename_note", id: f.doc.notes[0].id, title: "Updated" },
  ]);
  await f.put(next, saved.revision);
  expect(await readdir(join(f.root, "workspaces"))).toEqual([snapshot]);
  expect(await f.load()).toEqual(next);
});

it("recovers a text transaction interrupted after publishing its Markdown", async () => {
  const f = await fixture();
  const block = f.doc.blocks.find((b) => b.type === "markdown")!;
  const request = {
    ...f.input,
    baseRevision: f.doc.revision,
    revision: f.doc.revision + 1,
    changes: [{ id: block.id, source: "Recovered" }],
  };
  const realWrite = files.atomicFile;
  const fault = vi
    .spyOn(files, "atomicFile")
    .mockImplementation(async (path, bytes) => {
      if (path.endsWith(".markdown/head"))
        throw Error("simulated interruption");
      await realWrite(path, bytes);
    });
  try {
    await expect(f.store.saveMarkdown(request)).rejects.toThrow(
      "simulated interruption",
    );
  } finally {
    fault.mockRestore();
  }
  const reopened = await new DocumentStore(f.config, f.root).load(
    f.input.profile,
    f.doc.id,
  );
  expect(reopened?.revision).toBe(request.revision);
  expect(reopened?.blocks.find((b) => b.id === block.id)).toMatchObject({
    source: "Recovered",
  });
  expect(
    (await readdir(join(f.root, "workspaces"))).some((f) =>
      f.endsWith(".package-journal"),
    ),
  ).toBe(false);
});

it("reopens independently deleted note trees with their original assets and newer shared content", async () => {
  const f = await fixture(false);
  const [parent, child] = f.doc.notes;
  const bytes = Buffer.from("trash icon original");
  const asset = {
    id: "asset.recover",
    name: "cover.png",
    mime: "image/png",
    bytes: bytes.length,
    sha256: packageHash(bytes),
  };
  f.doc.assets.push(asset);
  child.icon = { type: "image", asset: asset.id };
  const shared = {
    id: "text.shared",
    type: "markdown" as const,
    source: "First",
  };
  f.doc.blocks.push(shared);
  child.blocks.push(shared.id);
  f.doc.notes.push({ id: "note.keep", title: "Other", blocks: [shared.id] });
  await f.store.save({ ...f.input, assets: [{ asset, bytes }] });
  let doc = await f.load();
  const save = async (commands: Parameters<typeof applyCanvasCommands>[2]) => {
    const revision = doc.revision;
    doc = applyCanvasCommands(doc, revision, commands);
    await f.put(doc, revision);
  };
  await save([{ type: "delete_note", id: child.id }]);
  await save([{ type: "delete_note", id: parent.id }]);
  const relocated = join(f.path, "relocated");
  await mkdir(relocated);
  await f.store.relocate(relocated);
  const again = new DocumentStore(f.config, f.root);
  const trash = (id?: string) => again.trash(f.input.profile, f.doc.id, id);
  expect(await trash()).toHaveLength(2);
  await save([{ type: "rename_note", id: "note.keep", title: "New title" }]);
  await save([{ type: "set_markdown", id: shared.id, source: "New content" }]);
  await save([{ type: "restore_note", entry: await trash(child.id) }]);
  expect(
    (await f.load()).notes.find((n) => n.id === child.id)?.parentId,
  ).toBeUndefined();
  expect(await trash()).toHaveLength(1);
  await save([{ type: "restore_note", entry: await trash(parent.id) }]);
  const recovered = await f.load();
  expect(recovered.notes.find((n) => n.id === "note.keep")?.title).toBe(
    "New title",
  );
  expect(recovered.blocks.find((b) => b.id === shared.id)).toMatchObject({
    source: "New content",
  });
  expect(recovered.notes.find((n) => n.id === child.id)?.icon).toEqual(
    child.icon,
  );
  expect(
    (await again.asset(f.input.profile, f.doc.id, asset.id))?.bytes,
  ).toEqual(new Uint8Array(bytes));
  expect(await trash()).toEqual([]);
  await expect(trash(child.id)).rejects.toThrow();
});

it("purges precisely the confirmed trash entry and keeps other entries", async () => {
  const f = await fixture();
  const [parent, child] = f.doc.notes;
  let before = f.doc;
  for (const note of [child, parent]) {
    const after = applyCanvasCommands(before, before.revision, [
      { type: "delete_note", id: note.id },
    ]);
    await f.put(after, before.revision);
    before = after;
  }
  const { profile, documentId } = f.input;
  const entry = await f.store.trash(profile, documentId, child.id);
  await expect(
    f.store.purgeTrash(profile, documentId, child.id, entry.deletedAt - 1),
  ).rejects.toThrow();
  expect(
    await f.store.purgeTrash(profile, documentId, child.id, entry.deletedAt),
  ).toEqual([child.id]);
  const reopened = new DocumentStore(f.config, f.root);
  await expect(reopened.trash(profile, documentId, child.id)).rejects.toThrow();
  expect(await reopened.trash(profile, documentId)).toMatchObject([
    { id: parent.id },
  ]);
  expect((await reopened.load(profile, documentId))?.notes).toEqual(
    before.notes,
  );
});

it("preserves column membership and the original link in a note package", async () => {
  const f = await fixture(false);
  const note = f.doc.notes[0];
  f.doc.blocks.push(
    { id: "url", type: "markdown", source: "https://youtu.be/jNQXAC9IVRw?t=3s" },
    { id: "caption", type: "markdown", source: "A short description" },
  );
  note.blocks.push("url", "caption");
  note.columnRows = [["url", "caption"]];
  await f.store.save(f.input);
  const reloaded = await f.load();
  expect(reloaded.notes).toEqual(f.doc.notes);
  expect(reloaded.blocks).toEqual(f.doc.blocks);
});

it("preserves inline collections, full-page mode and multi-select in .nomi packages", async () => {
  const f = await fixture(false);
  const note = f.doc.notes[0];
  note.properties = [
    {
      id: "field",
      key: "Channel",
      type: "multi",
      options: ["Blog", "Mail"],
      value: ["Blog", "Mail"],
    },
  ];
  note.collection = { active: "all", views: [{ id: "all", layout: "list" }] };
  note.indexView = "inline";
  note.blocks.push("inline");
  f.doc.blocks.push({
    id: "inline",
    type: "markdown",
    source: "",
    collection: {
      active: "channel",
      views: [
        { id: "channel", layout: "board", group: "field", hidden: ["field"] },
      ],
    },
  });
  await f.store.save(f.input);
  const reloaded = await f.load();
  expect(reloaded.notes).toEqual(f.doc.notes);
  expect(reloaded.blocks).toEqual(f.doc.blocks);
});

it("retires only a committed replacement from the active package and digest store", async () => {
  const f = await fixture(false);
  const bytes = Buffer.from("original image");
  const asset = {
    id: "asset.old",
    name: "a.png",
    mime: "image/png",
    sha256: packageHash(bytes),
    bytes: bytes.length,
  };
  f.doc.assets.push(asset);
  f.doc.blocks.push({ id: "image.block", type: "image", asset: asset.id });
  f.doc.notes[0].blocks.push("image.block");
  await f.store.save({ ...f.input, assets: [{ asset, bytes }] });
  const dir = join(f.tree, "A.nomi", "assets");
  const old = join(dir, asset.sha256 + ".png");
  const path = join(f.root, "assets", asset.sha256);
  await writeFile(join(dir, "mine.png"), bytes);
  const smaller = Buffer.from("smaller");
  const replacement = {
    ...asset,
    id: "asset.new",
    mime: "image/webp",
    name: "a.webp",
    bytes: smaller.length,
    sha256: packageHash(smaller),
  };
  const document = applyCanvasCommands(f.doc, f.doc.revision, [
    {
      type: "replace_image",
      id: "image.block",
      previous: asset.id,
      asset: replacement,
      operation: "compress",
    },
  ]);
  const input = { ...f.input, document, baseRevision: f.doc.revision };
  await expect(
    f.store.save({ ...input, assets: [{ asset: replacement, bytes }] }),
  ).rejects.toThrow();
  expect(await readFile(old)).toEqual(bytes);
  expect(await readFile(path)).toEqual(bytes);
  await f.store.save({
    ...input,
    assets: [{ asset: replacement, bytes: smaller }],
  });
  expect(await readFile(join(dir, "mine.png"))).toEqual(bytes);
  await expect(readFile(old)).rejects.toMatchObject({ code: "ENOENT" });
  await expect(readFile(path)).rejects.toMatchObject({ code: "ENOENT" });
  expect((await f.load()).assets).toEqual([replacement]);
  expect(await readFile(join(dir, replacement.sha256 + ".webp"))).toEqual(
    smaller,
  );
});

it("persists sixteen compressed images in one revision and reopens them", async () => {
  const f = await fixture(false);
  const files = (small: boolean) =>
    Array.from({ length: 16 }, (_, i) => {
      const bytes = Buffer.alloc(small ? 150_000 : 1_200_000, i);
      const name = i + (small ? ".webp" : ".png");
      const asset = {
        id: "asset." + name,
        name,
        mime: small ? "image/webp" : "image/png",
        sha256: packageHash(bytes),
        bytes: bytes.length,
      };
      return { asset, bytes };
    });
  const originals = files(false);
  for (const { asset } of originals) {
    const id = "block." + asset.id;
    f.doc.assets.push(asset);
    f.doc.blocks.push({ id, type: "image", asset: asset.id });
    f.doc.notes[0].blocks.push(id);
  }
  await f.store.save({ ...f.input, assets: originals });
  const assets = files(true);
  const document = applyCanvasCommands(
    f.doc,
    f.doc.revision,
    assets.map(({ asset }, i) => ({
      type: "replace_image",
      id: "block." + originals[i].asset.id,
      previous: originals[i].asset.id,
      asset,
      operation: "compress",
    })),
  );
  const start = performance.now();
  await f.store.save({
    ...f.input,
    document,
    baseRevision: f.doc.revision,
    assets,
  });
  if (process.env.NOMI_CHECK_IMAGES)
    console.log(
      "16-image disk save (ms)",
      Math.round(performance.now() - start),
    );
  const reopened = await f.load();
  expect(reopened.revision).toBe(f.doc.revision + 1);
  expect(reopened.blocks).toEqual(document.blocks);
  expect(reopened.assets).toEqual(document.assets);
  // Includes two durable multi-file transactions and full readback on Intel CI.
}, 20_000);

// macOS can deliver the fixture creation events after watch() subscribes.
// Start measuring only once the first reconciliation has settled.
async function verifiedFixture(f: Awaited<ReturnType<typeof fixture>>) {
  const { profile, documentId } = f.input;
  const reads = vi.spyOn(files, "regularFile");
  try {
    await f.store.load(profile, documentId, undefined, true);
    await vi.waitFor(
      async () => {
        reads.mockClear();
        await f.store.load(profile, documentId, f.doc.revision);
        expect(reads.mock.calls.some(([path]) => path.startsWith(f.tree))).toBe(
          false,
        );
      },
      { timeout: 3000 },
    );
  } finally {
    reads.mockRestore();
  }
}

it("keeps verified idle polls and sync off package files across clock changes, yet notices actual edits", async () => {
  const f = await fixture();
  const { profile, documentId } = f.input;
  const read = () => f.store.load(profile, documentId, undefined, true);
  const poll = () => f.store.load(profile, documentId, f.doc.revision);
  await verifiedFixture(f);
  const clock = vi.spyOn(Date, "now");
  const filesRead = vi.spyOn(files, "regularFile");
  try {
    const first = await read();
    first!.notes[0].title = "changed by caller";
    filesRead.mockClear();
    const start = Date.now();
    for (const n of [1, 2, 60, 1440]) {
      clock.mockReturnValue(start + n * 61000);
      const [unchanged, synced] = await Promise.all([poll(), read()]);
      expect(unchanged).toBeUndefined();
      expect(synced).toEqual(f.doc);
    }
    expect(
      filesRead.mock.calls.filter(([path]) => path.startsWith(f.tree)),
    ).toHaveLength(0);
    clock.mockRestore();
    const id = f.doc.notes[0].blocks[0];
    await writeFile(join(f.tree, "A.nomi", "text", id + ".md"), "outside");
    await vi.waitFor(
      async () => {
        const result = await read();
        expect(result?.blocks.find((b) => b.id === id)).toMatchObject({
          source: "outside",
        });
      },
      { timeout: 3000 },
    );
  } finally {
    clock.mockRestore();
    filesRead.mockRestore();
    await f.store.dispose();
  }
});

it("drains the current read batch, cancels further scans and still commits an admitted write on shutdown", async () => {
  const f = await fixture();
  const { profile, documentId } = f.input;
  let unblock!: () => void, notify!: () => void;
  const gate = new Promise<void>((r) => (unblock = r)),
    started = new Promise<void>((r) => (notify = r));
  const regular = files.regularFile;
  let manifests = 0;
  const spy = vi
    .spyOn(files, "regularFile")
    .mockImplementation(async (path, limit) => {
      if (path.startsWith(f.tree) && path.endsWith("document.json")) {
        manifests++;
        notify();
        await gate;
      }
      return regular(path, limit);
    });
  try {
    const read = f.store.load(profile, documentId, f.doc.revision);
    await started;
    const write = f.store.backup(f.input);
    let done = false;
    const closing = f.store.dispose().then(() => {
      done = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(done).toBe(false);
    unblock();
    await expect(read).rejects.toMatchObject({ name: "AbortError" });
    await write;
    await closing;
    expect(manifests).toBe(1);
    expect(
      (await readdir(join(f.root, ".nomi-history"))).some((n) =>
        n.startsWith("draft-"),
      ),
    ).toBe(true);
    await expect(f.store.status()).rejects.toMatchObject({
      name: "AbortError",
    });
    await f.store.dispose();
  } finally {
    unblock();
    spy.mockRestore();
  }
});

it("stages sync originals without rescanning packages and still checks both copies", async () => {
  const f = await fixture(false);
  const { profile, documentId } = f.input;
  const bytes = Buffer.from("original");
  const asset = {
    id: "asset.original",
    name: "original.pdf",
    mime: "application/pdf",
    sha256: packageHash(bytes),
    bytes: bytes.length,
  };
  f.doc.assets.push(asset);
  f.doc.blocks.push({ id: "file.original", type: "file", asset: asset.id });
  f.doc.notes[0].blocks.push("file.original");
  await f.store.save({ ...f.input, assets: [{ asset, bytes }] });
  const folder = join(f.tree, "A.nomi");
  const { manifest } = await readPackage(folder);
  await verifiedFixture(f);
  const reads = vi.spyOn(files, "regularFile");
  const poll = () => f.store.load(profile, documentId, f.doc.revision);
  try {
    for (let i = 0; i < 3; i++) {
      const data = Buffer.from("incoming" + i);
      const meta = { ...asset, sha256: packageHash(data), bytes: data.length };
      await f.store.syncOriginal(f.root, meta, data);
      await new Promise((r) => setTimeout(r, 200));
      expect(await poll()).toBeUndefined();
    }
    expect(reads.mock.calls.filter(([p]) => p.startsWith(f.tree))).toHaveLength(
      0,
    );
    await writeFile(join(f.root, "assets", asset.sha256), "tampered");
    await expect(f.store.syncOriginal(f.root, asset)).rejects.toThrow("原件");
    await writeFile(join(folder, manifest.assetPaths[asset.id]), "tampered");
    await vi.waitFor(
      async () => {
        await expect(poll()).rejects.toThrow();
      },
      { timeout: 3000 },
    );
  } finally {
    reads.mockRestore();
    await f.store.dispose();
  }
});

it("does not reread the library for delayed Markdown notifications", async () => {
  const f = await fixture();
  const { profile, documentId } = f.input;
  await verifiedFixture(f);
  const spy = vi.spyOn(files, "regularFile");
  try {
    const result = await f.store.saveMarkdown({
      profile,
      documentId,
      baseRevision: f.doc.revision,
      revision: f.doc.revision + 1,
      changes: [{ id: f.doc.notes[0].blocks[0], source: "changed" }],
    });
    await new Promise((r) => setTimeout(r, 250));
    spy.mockClear();
    expect(await f.store.load(profile, documentId, undefined, true)).toEqual(
      result,
    );
    expect(
      spy.mock.calls.filter(([path]) => path.endsWith("document.json")),
    ).toHaveLength(0);
  } finally {
    spy.mockRestore();
    await f.store.dispose();
  }
});

it("falls back to metadata comparisons on watcher loss and detects replaced files", async () => {
  const f = await fixture();
  const observer = new DocumentObserver(f.root, "fixture", "文稿", "fixture");
  const signal = new AbortController().signal;
  observer.remember(f.doc, await observer.version(signal));
  observer.close();
  expect(observer.cached).toBeUndefined();
  const before = await observer.version(signal);
  observer.remember(f.doc, before);
  expect(observer.verifiedToken).toBeUndefined();
  expect(await observer.unchanged(await observer.version(signal), signal)).toBe(
    true,
  );
  const path = join(f.tree, "A.nomi", "document.json");
  const replacement = join(f.path, "replacement");
  await writeFile(replacement, await readFile(path));
  await rename(replacement, path);
  expect(await observer.unchanged(await observer.version(signal), signal)).toBe(
    false,
  );
});

it("commits a title and coalesced text from the same checkpoint and rejects stale retries", async () => {
  const f = await fixture();
  const note = f.doc.notes[0];
  const id = f.doc.blocks.find(
    (b) => b.type === "markdown" && note.blocks.includes(b.id),
  )!.id;
  const patch = {
    profile: f.input.profile,
    documentId: f.doc.id,
    baseRevision: f.doc.revision,
    revision: f.doc.revision + 5,
    changes: [{ id, source: "中文正文" }],
    rename: { id: note.id, title: "新标题" },
  };
  await expect(
    f.store.saveMarkdown({
      ...patch,
      rename: { id: note.id, title: "字".repeat(201) },
    }),
  ).rejects.toThrow();
  const saved = await f.store.saveMarkdown(patch);
  expect(saved.notes[0].title).toBe("新标题");
  expect(saved.blocks.find((b) => b.id === id)).toMatchObject({
    source: "中文正文",
  });
  await expect(f.store.saveMarkdown(patch)).rejects.toThrow();
  expect(await f.load()).toEqual(saved);
  const renamed = await f.store.saveMarkdown({
    ...patch,
    baseRevision: saved.revision,
    revision: saved.revision + 1,
    changes: [],
    rename: { id: note.id, title: "" },
  });
  expect(renamed.notes[0].title).toBe("");
  expect(await f.load()).toEqual(renamed);
});

it("saves neighboring text without rewriting incompatible blocks or nested legacy sources", async () => {
  const f = await fixture(false);
  const legacy = {
    schema: "nomi-interactive-ir/draft-2",
    nodes: [{ component: "Stepper" }],
  };
  const scene = emptyCanvasScene("scene.opaque");
  scene.blocks.push({ id: "inner", type: "interactive", program: legacy });
  f.doc.blocks.push(
    { id: "legacy", type: "interactive", program: legacy },
    {
      id: "future",
      type: "interactive",
      program: { source: "<FutureWidget/>" },
    },
    { id: "scene", type: "canvas", scene },
  );
  f.doc.notes[0].blocks.push("legacy", "future", "scene");
  await f.store.save(f.input);
  const paths = [
    "interactive/legacy.nomi-ui.json",
    "canvases/scene/interactive/inner.nomi-ui.json",
  ].map((file) => join(f.tree, "A.nomi", file));
  const original = JSON.stringify(legacy, null, 4) + "\r\n";
  for (const file of paths) await writeFile(file, original);
  const opened = await f.store.load(f.input.profile, f.doc.id, undefined, true);
  expect(opened?.blocks).toContainEqual({
    id: "legacy",
    type: "interactive",
    program: legacy,
  });
  const changed = applyCanvasCommands(opened!, opened!.revision, [
    { type: "set_markdown", id: "text.start", source: "still editable" },
  ]);
  await f.put(changed, opened!.revision);
  const fresh = new DocumentStore(f.config, f.root);
  try {
    const reopened = await fresh.load(f.input.profile, f.doc.id);
    expect(reopened?.blocks).toEqual(changed.blocks);
    for (const file of paths)
      expect(await readFile(file, "utf8")).toEqual(original);
    expect(
      await readFile(join(f.tree, "A.nomi", "interactive/future.dil"), "utf8"),
    ).toBe("<FutureWidget/>");
  } finally {
    await fresh.dispose();
    await f.store.dispose();
  }
});
