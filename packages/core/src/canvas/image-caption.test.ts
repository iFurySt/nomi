import { describe, expect, it } from "vitest";
import {
  createCanvasDocument,
  applyCanvasCommands,
  LIBRARY_DOCUMENT_BYTES,
  parseCanvasDocument,
} from "./document";
import { replacedImages, resizeDimensions } from "./image-edit";
import { MarkdownEdits } from "./markdown-edits";
import { stampNoteEdits } from "./note-times";
import { planNoteExport } from "./note-export";
function fixture() {
  const doc = createCanvasDocument();
  doc.assets.push({
    id: "image.asset",
    name: "sample.png",
    mime: "image/png",
    bytes: 1,
    sha256: "0".repeat(64),
  });
  doc.blocks.push({ id: "image.block", type: "image", asset: "image.asset" });
  doc.notes[0].blocks.push("image.block");
  return doc;
}
describe("authored image captions", () => {
  it("shares unrelated content and updates every owner like a full transaction", () => {
    const doc = fixture();
    const id = "image.block";
    doc.notes.push({ id: "shared", title: "Shared", blocks: [id] });
    Object.assign(doc.blocks.at(-1)!, { imageWidth: 42, extra: "retained" });
    const edits = new MarkdownEdits(parseCanvasDocument(doc), {
      reuseValidatedSize: true,
    });
    for (const caption of ['图 "一"\n🧪', "  更新 ", "   "]) {
      const before = edits.document;
      const time = new Date(before.revision * 1000).toISOString();
      const expected = applyCanvasCommands(before, before.revision, [
        { type: "set_image_caption", id, caption },
      ]);
      const after = edits.imageCaption(id, caption, time);
      expect(after).toEqual(stampNoteEdits(before, expected, time));
      expect(after.assets).toBe(before.assets);
      expect(after.board).toBe(before.board);
      expect(after.blocks[0]).toBe(before.blocks[0]);
      expect(after.notes[1]).toBe(before.notes[1]);
      expect(after.notes[0].editedAt).toBe(time);
      expect(after.notes.at(-1)?.editedAt).toBe(time);
      expect(edits.imageCaption(id, caption, time)).toBe(after);
    }
    expect(edits.document.blocks.at(-1)).not.toHaveProperty("caption");
  });

  it("keeps the edit session intact when a caption is invalid", () => {
    const doc = fixture();
    const edits = new MarkdownEdits(doc);
    const time = new Date().toISOString();
    for (const [id, caption, editedAt] of [
      ["missing", "text", time],
      ["text.start", "text", time],
      ["image.block", "x".repeat(2001), time],
      ["image.block", "text", "invalid"],
    ]) {
      expect(() => edits.imageCaption(id, caption, editedAt)).toThrow();
      expect(edits.document).toBe(doc);
    }
    expect(
      edits.imageCaption("image.block", "x".repeat(2000), time).revision,
    ).toBe(doc.revision + 1);
  });

  it("accounts for adding and removing a caption at the library byte limit", () => {
    const doc = { ...fixture(), revision: 9, extra: Array(32).fill("") };
    const id = "image.block";
    const time = new Date(0).toISOString();
    const caption = '图 "一"\n🧪';
    const expected = stampNoteEdits(
      doc,
      applyCanvasCommands(doc, 9, [{ type: "set_image_caption", id, caption }]),
      time,
    );
    const room =
      LIBRARY_DOCUMENT_BYTES -
      new TextEncoder().encode(JSON.stringify(expected)).length;
    doc.extra = doc.extra.map((_, i) =>
      "x".repeat(Math.floor(room / 32) + Number(i < room % 32)),
    );
    const edits = new MarkdownEdits(parseCanvasDocument(doc), {
      reuseValidatedSize: true,
    });
    expect(() => edits.imageCaption(id, caption + "x", time)).toThrow(/JSON/);
    expect(edits.imageCaption(id, caption, time).revision).toBe(10);
    edits.imageCaption(id, "", time);
    expect(() => edits.imageCaption(id, caption + "x", time)).toThrow(/JSON/);
    expect(edits.imageCaption(id, caption, time).revision).toBe(12);
  });

  it("round trips a caption without changing the original asset, and exports it as text", () => {
    const before = fixture();
    const after = applyCanvasCommands(before, before.revision, [
      {
        type: "set_image_caption",
        id: "image.block",
        caption: "图 1 · Q、K 与 V 的关系",
      },
    ]);
    expect(after.assets).toEqual(before.assets);
    expect(before.blocks.at(-1)).not.toHaveProperty("caption");
    expect(parseCanvasDocument(JSON.parse(JSON.stringify(after)))).toEqual(
      after,
    );
    const exported = planNoteExport(after, "note.start", {
      format: "markdown",
      slug: "caption",
      date: "2026-10-25",
      lang: "zh",
      tags: [],
    });
    expect(exported.snapshot.blocks.at(-1)).toHaveProperty(
      "caption",
      "图 1 · Q、K 与 V 的关系",
    );
    expect(exported.markdown).toContain("*图 1 · Q、K 与 V 的关系*");
    expect(
      applyCanvasCommands(after, after.revision, [
        { type: "set_image_caption", id: "image.block", caption: "" },
      ]).blocks.at(-1),
    ).not.toHaveProperty("caption");
  });
  it("rejects invalid caption targets and oversized captions atomically", () => {
    const doc = fixture();
    for (const command of [
      { type: "set_image_caption" as const, id: "text.start", caption: "bad" },
      {
        type: "set_image_caption" as const,
        id: "image.block",
        caption: "x".repeat(2001),
      },
    ])
      expect(() => applyCanvasCommands(doc, doc.revision, [command])).toThrow();
    expect(doc.blocks.at(-1)).not.toHaveProperty("caption");
  });
});

describe("image layout", () => {
  it("round trips alignment without rewriting the asset and omits the centered default", () => {
    const doc = fixture();
    const cmd = {
      type: "set_image_align",
      id: "image.block",
      align: "right",
    } as const;
    const aligned = applyCanvasCommands(doc, doc.revision, [cmd]);
    expect(
      parseCanvasDocument(JSON.parse(JSON.stringify(aligned))).blocks.at(-1),
    ).toHaveProperty("imageAlign", "right");
    expect(aligned.assets).toEqual(doc.assets);
    expect(
      applyCanvasCommands(aligned, aligned.revision, [
        { ...cmd, align: "center" },
      ]).blocks.at(-1),
    ).not.toHaveProperty("imageAlign");
    Object.assign(aligned.blocks.at(-1)!, { imageAlign: "unknown" });
    expect(() => parseCanvasDocument(aligned)).toThrow();
  });
  it("stores only the relative display width and can return to intrinsic size", () => {
    const doc = fixture();
    const resize = {
      type: "set_image_width",
      id: "image.block",
      width: 42,
    } as const;
    const after = applyCanvasCommands(doc, doc.revision, [resize]);
    expect(
      parseCanvasDocument(JSON.parse(JSON.stringify(after))).blocks.at(-1),
    ).toMatchObject({ imageWidth: 42 });
    expect(after.assets).toEqual(doc.assets);
    expect(doc.blocks.at(-1)).not.toHaveProperty("imageWidth");
    expect(
      applyCanvasCommands(after, after.revision, [
        { ...resize, width: null },
      ]).blocks.at(-1),
    ).not.toHaveProperty("imageWidth");
  });
  it("accepts SVG files and rejects arbitrary attachments, text and invalid widths", () => {
    const doc = fixture();
    doc.blocks[doc.blocks.length - 1] = {
      id: "image.block",
      type: "file",
      asset: "image.asset",
    };
    const resize = {
      type: "set_image_width",
      id: "image.block",
      width: 50,
    } as const;
    expect(() => applyCanvasCommands(doc, doc.revision, [resize])).toThrow();
    Object.assign(doc.assets.at(-1)!, {
      mime: "application/octet-stream",
      name: "diagram.svg",
    });
    expect(
      applyCanvasCommands(doc, doc.revision, [resize]).blocks.at(-1),
    ).toHaveProperty("imageWidth", 50);
    for (const width of [0, 9, 101, NaN, Infinity])
      expect(() =>
        applyCanvasCommands(doc, doc.revision, [{ ...resize, width }]),
      ).toThrow();
    expect(() =>
      applyCanvasCommands(doc, doc.revision, [{ ...resize, id: "text.start" }]),
    ).toThrow();
  });
});

describe("non-destructive cropping", () => {
  const crop = { left: 0.1, top: 0.2, right: 0.3, bottom: 0.4 };
  const command = { type: "set_image_crop", id: "image.block", crop } as const;
  it("round trips per block, then restores without touching other layout or asset data", () => {
    const doc = fixture();
    const image = doc.blocks.at(-1)!;
    Object.assign(image, {
      imageWidth: 50,
      imageListItem: { block: "text.start", item: 1 },
      imageAlign: "right",
      caption: "sample",
    });
    doc.blocks.push({ ...image, id: "second" });
    doc.notes[0].blocks.push("second");
    const after = applyCanvasCommands(doc, doc.revision, [command]);
    const saved = parseCanvasDocument(JSON.parse(JSON.stringify(after)));
    expect(saved.blocks.at(-2)).toMatchObject({ ...image, imageCrop: crop });
    expect(saved.blocks.at(-1)).not.toHaveProperty("imageCrop");
    expect(saved.assets).toEqual(doc.assets);
    const restored = applyCanvasCommands(saved, saved.revision, [
      { ...command, crop: null },
    ]);
    expect(restored.blocks).toEqual(doc.blocks);
    expect(restored.assets).toEqual(doc.assets);
    const rotated = applyCanvasCommands(saved, saved.revision, [
      {
        type: "replace_image",
        id: command.id,
        previous: "image.asset",
        operation: "rotate",
        asset: { ...saved.assets[0], id: "rotated", sha256: "1".repeat(64) },
      },
    ]);
    expect(rotated.blocks.at(-2)).toHaveProperty("imageCrop", {
      left: 0.4,
      top: 0.1,
      right: 0.2,
      bottom: 0.3,
    });
  });
  it("rejects empty, inverted, out-of-bounds and invalid crops atomically", () => {
    const doc = fixture();
    const invalidEdges: Partial<typeof crop>[] = [
      { left: -0.1 },
      { right: NaN },
      { top: Infinity },
      { bottom: 0.8 },
      { right: 0.95 },
      { left: 1.2 },
    ];
    for (const invalid of invalidEdges) {
      expect(() =>
        applyCanvasCommands(doc, doc.revision, [
          { ...command, crop: { ...crop, ...invalid } },
        ]),
      ).toThrow();
    }
    expect(() =>
      applyCanvasCommands(doc, doc.revision, [
        { ...command, id: "text.start" },
      ]),
    ).toThrow();
    expect(doc.blocks.at(-1)).not.toHaveProperty("imageCrop");
  });
});

describe("image replacement", () => {
  it("replaces repeated images together and rejects a stale or conflicting batch", () => {
    const doc = fixture();
    const source = doc.assets.at(-1)!;
    source.bytes = 120;
    doc.blocks.push({
      type: "image",
      id: "second",
      asset: source.id,
      caption: "second",
      imageWidth: 42,
    });
    doc.notes[0].blocks.push("second");
    const changes = ["image.block", "second"].map((id) => ({
      type: "replace_image" as const,
      id,
      previous: source.id,
      operation: "compress" as const,
      asset: {
        ...source,
        id: "replacement",
        bytes: 50,
        sha256: "1".repeat(64),
      },
    }));
    const result = applyCanvasCommands(doc, doc.revision, changes);
    expect(
      applyCanvasCommands(doc, doc.revision, [
        { ...changes[0], additionalIds: ["second"] },
      ]),
    ).toEqual(result);
    expect(result.assets.filter((a) => a.id === "replacement")).toHaveLength(1);
    expect(result.assets).not.toContainEqual(source);
    expect(result.blocks.at(-1)).toMatchObject({
      caption: "second",
      imageWidth: 42,
      asset: "replacement",
      imageEdit: { originalBytes: 120, compressed: true },
    });
    for (const invalid of [
      changes[0],
      { ...changes[1], previous: "missing" },
      { ...changes[1], asset: { ...changes[1].asset, bytes: 99 } },
    ])
      expect(() =>
        applyCanvasCommands(doc, doc.revision, [changes[0], invalid]),
      ).toThrow();
    expect(doc.blocks.slice(-2).map((b) => "asset" in b && b.asset)).toEqual([
      source.id,
      source.id,
    ]);
  });
  it("promotes only compressed HEIC files and keeps shared originals until the last use", () => {
    const doc = fixture();
    const old = doc.assets[0];
    Object.assign(old, { mime: "image/heic", name: "photo.heic", bytes: 1200 });
    doc.blocks.push({ id: "ios", type: "file", asset: old.id });
    doc.notes[0].blocks.push("ios");
    const command = {
      type: "replace_image",
      id: "ios",
      previous: old.id,
      operation: "compress",
      asset: {
        ...old,
        id: "new",
        mime: "image/jpeg",
        name: "photo.jpg",
        bytes: 500,
        sha256: "1".repeat(64),
      },
    } as const;
    const apply = () => applyCanvasCommands(doc, doc.revision, [command]);
    const one = parseCanvasDocument(apply());
    expect(one.blocks.at(-1)).toMatchObject({
      type: "image",
      asset: "new",
      imageEdit: {
        originalBytes: 1200,
        originalMime: "image/heic",
        compressed: true,
      },
    });
    expect(replacedImages(doc, one)).toEqual([]);
    const both = applyCanvasCommands(doc, doc.revision, [
      { ...command, additionalIds: ["image.block"] },
    ]);
    expect(replacedImages(doc, both)).toEqual([old]);
    expect(() =>
      applyCanvasCommands(doc, doc.revision, [
        { ...command, operation: "rotate" },
      ]),
    ).toThrow();
    old.bytes = 500;
    expect(apply).toThrow();
    old.bytes = 1200;
    old.mime = "application/pdf";
    expect(apply).toThrow();
  });
  it("keeps layout and compression status when shrinking image pixels", () => {
    const doc = fixture();
    const old = doc.assets[0];
    Object.assign(old, { width: 1200, height: 600, bytes: 500 });
    Object.assign(doc.blocks.at(-1)!, {
      caption: "sample",
      imageWidth: 40,
      imageCrop: { left: 0.3, right: 0, top: 0, bottom: 0 },
      imageAlign: "left",
    });
    const asset = {
      ...old,
      id: "smaller",
      width: 600,
      height: 300,
      bytes: 320,
      sha256: "1".repeat(64),
    };
    const command = {
      type: "replace_image",
      id: "image.block",
      previous: old.id,
      operation: "resize",
      asset,
    } as const;
    for (const change of [
      { width: 1201 },
      { width: 640, height: 303 },
      { height: 0 },
      { mime: "image/jpeg" },
      { width: undefined },
    ]) {
      expect(() =>
        applyCanvasCommands(doc, doc.revision, [
          { ...command, asset: { ...asset, ...change } },
        ]),
      ).toThrow();
    }
    for (const compressed of [false, true]) {
      if (compressed)
        Object.assign(doc.blocks.at(-1)!, {
          imageEdit: {
            originalBytes: 900,
            originalMime: "image/jpeg",
            compressed,
          },
        });
      const next = applyCanvasCommands(doc, doc.revision, [command]);
      expect(next.blocks.at(-1)).toMatchObject({
        asset: asset.id,
        caption: "sample",
        imageWidth: 40,
        imageCrop: { left: 0.3, right: 0, top: 0, bottom: 0 },
        imageAlign: "left",
        imageEdit: { originalBytes: compressed ? 900 : 500, compressed },
      });
      expect(next.assets).toEqual([asset]);
    }
  });
  it("preserves caption, width and the first source across edits, without removing a shared image", () => {
    const doc = fixture();
    const old = doc.assets[0];
    old.bytes = 100;
    Object.assign(doc.blocks.at(-1)!, { caption: "example", imageWidth: 43 });
    doc.notes[1].icon = { type: "image", asset: old.id };
    const asset = {
      ...old,
      id: "new.asset",
      bytes: 63,
      mime: "image/webp",
      sha256: "1".repeat(64),
    };
    const command = {
      type: "replace_image",
      id: "image.block",
      operation: "compress",
      previous: old.id,
      asset,
    } as const;
    const next = applyCanvasCommands(doc, doc.revision, [command]);
    expect(next.assets).toContainEqual(old);
    expect(() => applyCanvasCommands(next, next.revision, [command])).toThrow();
    const again = applyCanvasCommands(next, next.revision, [
      {
        ...command,
        previous: asset.id,
        asset: {
          ...asset,
          id: "third.asset",
          bytes: 42,
          sha256: "2".repeat(64),
        },
      },
    ]);
    expect(again.assets).not.toContainEqual(asset);
    expect(again.blocks.at(-1)).toMatchObject({
      caption: "example",
      imageWidth: 43,
      imageEdit: {
        originalMime: "image/png",
        originalBytes: 100,
        compressed: true,
      },
    });
    expect(() =>
      applyCanvasCommands(doc, doc.revision, [
        { ...command, asset: { ...asset, bytes: 101 } },
      ]),
    ).toThrow();
  });
});

it("scales the longest edge in pixels and only rounds the short edge", () => {
  expect(resizeDimensions({ width: 3024, height: 4032 }, 1920)).toEqual({
    width: 1440,
    height: 1920,
  });
  expect(resizeDimensions({ width: 1200, height: 680 }, 501)).toEqual({
    width: 501,
    height: 284,
  });
  expect(resizeDimensions({ width: 640, height: 640 }, 256)).toEqual({
    width: 256,
    height: 256,
  });
  expect(resizeDimensions({ width: 1, height: 300 }, 1)).toEqual({
    width: 1,
    height: 1,
  });
  for (const value of [0, -5, 1.5, NaN, Infinity, 640, 800]) {
    expect(
      resizeDimensions({ width: 640, height: 480 }, value),
    ).toBeUndefined();
  }
});
