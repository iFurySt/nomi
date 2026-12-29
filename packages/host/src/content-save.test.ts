import { mkdtemp, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
  createCanvasDocument,
  emptyCanvasScene,
  parseCanvasDocument,
} from "../../core/src/canvas/index";
import { MarkdownEdits } from "../../core/src/canvas/markdown-edits";
import { packageTreeMatches, readPackageTree } from "./nomi-package";
import { treeFolder } from "./note-directory-tree";
import { DocumentStore } from "./document-store";

it("persists coalesced text edits without replacing unrelated objects or accepting stale patches", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nomi-content-"));
  try {
    const open = () =>
      new DocumentStore(join(dir, "config.json"), join(dir, "library"));
    const store = open();
    const doc = createCanvasDocument();
    const scope = { profile: "local-device", documentId: doc.id };
    const shape = {
      id: "box",
      type: "shape",
      shape: "rectangle",
      tone: "blue",
      text: "",
    } as const;
    const scene = emptyCanvasScene("scene");
    scene.blocks.push({ ...shape, id: "inner" });
    const canvas = { id: "drawing", type: "canvas" as const, scene };
    const paragraph = {
      id: "paragraph",
      type: "markdown" as const,
      source: "原文",
    };
    doc.blocks.push(shape, canvas, paragraph);
    doc.notes[0].blocks.push(canvas.id, paragraph.id);
    doc.board.connectors = [
      {
        id: "line",
        from: { point: { x: 10, y: 10 }, side: "e" },
        to: { point: { x: 100, y: 100 }, side: "w" },
        routing: "straight",
        style: "solid",
        startArrow: false,
        endArrow: true,
        label: "",
      },
    ];
    await store.status();
    await store.save({
      ...scope,
      document: doc,
      baseRevision: null,
      assets: [],
    });
    const base = (await store.load(scope.profile, doc.id))!;
    const edits = new MarkdownEdits(base);
    const now = new Date().toISOString();
    const id = base.notes[0].id;
    edits.apply(base.revision + 1, [
      { id: paragraph.id, source: "正文🌿", editedAt: now },
    ]);
    edits.rename(id, "标题", now);
    edits.properties(
      id,
      [{ id: "p", type: "text", key: "Name", value: "内容" }],
      now,
    );
    edits.shapeText("box", "矩形", now);
    edits.connectorLabel("line", "连接");
    const next = structuredClone(canvas);
    next.scene.blocks[0] = { ...shape, id: "inner", text: "嵌套" };
    const after = edits.sceneText(next, now);
    expect(after.notes[1]).toBe(base.notes[1]);
    expect(after.blocks[0]).toBe(base.blocks[0]);
    expect(() => edits.connectorLabel("line", "a".repeat(201))).toThrow();
    expect(() => edits.shapeText("box", "a".repeat(4001), now)).toThrow();
    expect(() =>
      edits.properties(
        id,
        [{ id: "p", type: "text", key: "", value: "无效" }],
        now,
      ),
    ).toThrow();
    expect(edits.shapeText("box", "矩形", now)).toBe(after);
    expect(edits.connectorLabel("line", "连接")).toBe(after);
    expect(edits.document).toBe(after);
    const content = {
      blocks: after.blocks.filter((b, i) => base.blocks[i] !== b),
      notes: [after.notes[0]],
      connectors: after.board.connectors,
    };
    const patch = {
      ...scope,
      baseRevision: base.revision,
      revision: after.revision,
      content,
    };
    for (const blocks of [
      [shape, shape],
      [{ ...paragraph, id: shape.id }],
      [{ ...shape, id: "unknown" }],
      [{ ...shape, text: "a".repeat(4001) }],
    ]) {
      await expect(
        store.saveMarkdown({ ...patch, content: { ...content, blocks } }),
      ).rejects.toThrow();
    }
    expect(await store.load(scope.profile, doc.id)).toEqual(base);
    await store.saveMarkdown(patch);
    await expect(store.saveMarkdown(patch)).rejects.toThrow();
    expect(await open().load(scope.profile, doc.id)).toEqual(
      parseCanvasDocument(after),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("detects changes to nested packages and their sources before commit", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nomi-recheck-"));
  try {
    const library = join(dir, "library");
    const store = new DocumentStore(join(dir, "config.json"), library);
    const document = createCanvasDocument();
    const profile = "local-device";
    const [parent, child] = document.notes;
    child.parentId = parent.id;
    document.blocks.push({ id: "sample", type: "markdown", source: "abc" });
    child.blocks.push("sample");
    await store.status();
    await store.save({
      profile,
      documentId: document.id,
      document,
      baseRevision: null,
      assets: [],
    });
    const root = join(library, treeFolder(profile, document.id));
    const tree = await readPackageTree(root);
    const entry = tree.entries.find((e) => e.manifest.packageId === child.id)!;
    expect(entry.parentId).toBe(parent.id);
    const matches = () => packageTreeMatches(root, tree);
    expect(await matches()).toBe(true);
    for (const name of ["document.json", entry.sourcePaths[0]]) {
      const file = join(entry.path, name);
      const original = entry.files.get(name)!;
      const changed = Buffer.from(original);
      changed[0] ^= 1;
      await writeFile(file, changed);
      expect(await matches()).toBe(false);
      await writeFile(file, original);
    }
    const moved = join(dir, "moved.nomi");
    await rename(entry.path, moved);
    expect(await matches()).toBe(false);
    await rename(moved, entry.path);
    expect(await matches()).toBe(true);
    const path = join(entry.path, entry.sourcePaths[0]);
    await rename(path, path + ".old");
    await symlink(path + ".old", path);
    await expect(matches()).rejects.toThrow();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
