import { createCanvasDocument } from "@nomi/core";
import { describe, expect, it, vi } from "vitest";
import {
  compressionSelection,
  applyImages,
  estimateImages,
  noteImages,
} from "./noteCompression";

function fixture() {
  const doc = createCanvasDocument();
  const note = doc.notes[0];
  const meta = {
    id: "source",
    name: "one.png",
    mime: "image/png",
    bytes: 100,
    sha256: "1".repeat(64),
  };
  doc.assets.push(meta);
  const ids = ["one", "two"];
  for (const id of ids) {
    doc.blocks.push({ id, type: "image", asset: meta.id });
    note.blocks.push(id);
  }
  const image = {
    width: 100,
    height: 50,
    quality: "high" as const,
    blob: new Blob(["a"], { type: "image/webp" }),
  };
  const item = { ids, meta, image };
  const data = {
    current: { current: doc },
    edit: vi.fn(),
    flush: vi.fn(async () => true),
  };
  return { doc, note, item, data };
}

describe("current note image compression", () => {
  it("includes a 48 MP photo once and skips assets beyond the import budget", () => {
    const { doc, note, item } = fixture();
    Object.assign(item.meta, { mime: "image/jpeg", width: 8064, height: 6048 });
    expect([...noteImages(doc, note.id).groups.keys()]).toEqual([item.meta.id]);
    Object.assign(item.meta, { width: 8001, height: 8000 });
    expect(noteImages(doc, note.id).groups.size).toBe(0);
  });
  it("keeps originals until selected and applies pending column choices only when available", () => {
    const { item } = fixture();
    const rows = ["a", "b"].map((id) => ({
      meta: { ...item.meta, id },
      ids: [id],
      pending: true,
      options: [undefined, { ...item.image, qualified: true }],
    }));
    expect(compressionSelection(rows, new Map())).toEqual({
      candidates: [],
      before: 200,
      after: 200,
    });
    const selection = new Map([
      ["a", 1],
      ["b", 0],
    ]);
    for (const row of rows) row.pending = false;
    expect(compressionSelection(rows, selection).after).toBe(101);
    expect(compressionSelection(rows, selection).candidates).toHaveLength(1);
  });
  it("includes HEIC image and imported file references only with native decoding", () => {
    const { doc, note, item } = fixture();
    Object.assign(item.meta, {
      mime: "application/octet-stream",
      name: "Photo.HEIC",
    });
    doc.blocks.push({ id: "ios", type: "file", asset: item.meta.id });
    note.blocks.push("ios");
    expect(noteImages(doc, note.id).groups.size).toBe(0);
    vi.stubGlobal("window", { nomiPreview: { heic: vi.fn() } });
    try {
      expect(noteImages(doc, note.id).groups.get(item.meta.id)).toMatchObject({
        ids: ["one", "two", "ios"],
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("keeps history in document order, groups repeated assets and excludes shared blocks and child images", () => {
    const { doc, note, item } = fixture();
    doc.blocks.push(
      { id: "shared", type: "image", asset: item.meta.id },
      { id: "child-only", type: "image", asset: item.meta.id },
      {
        id: "done",
        type: "image",
        asset: "already",
        imageEdit: {
          originalBytes: 125,
          originalMime: "image/png",
          compressed: true,
        },
      },
    );
    doc.assets.push({ ...item.meta, id: "already" });
    note.blocks.push("shared", "done");
    doc.notes.push({ ...note, id: "child", blocks: ["shared", "child-only"] });
    const { groups, total } = noteImages(doc, note.id);
    expect(total).toBe(4);
    expect([...groups.values()]).toEqual([
      { meta: item.meta, ids: item.ids },
      {
        meta: doc.assets.at(-1),
        history: {
          originalBytes: 125,
          originalMime: "image/png",
          compressed: true,
        },
      },
    ]);
  });
  it("does not even read an already compressed asset or its duplicate", async () => {
    const { doc, note } = fixture();
    Object.assign(doc.blocks.at(-1)!, {
      imageEdit: {
        originalBytes: 120,
        originalMime: "image/png",
        compressed: true,
      },
    });
    const asset = vi.fn();
    const estimate = await estimateImages(
      doc,
      note.id,
      { asset },
      new AbortController().signal,
      vi.fn(),
    );
    expect(asset).not.toHaveBeenCalled();
    expect(estimate.rows).toEqual([
      {
        meta: doc.assets[0],
        history: {
          originalBytes: 120,
          originalMime: "image/png",
          compressed: true,
        },
      },
    ]);
  });
  it("applies mixed presets once per original and keeps unselected or incompatible images intact", async () => {
    const { doc, note, item, data } = fixture();
    const second = { ...item.meta, id: "second" };
    doc.assets.push(second);
    doc.blocks.push({ id: "third", type: "image", asset: second.id });
    note.blocks.push("third");
    const jpeg = {
      ...item.image,
      blob: new Blob(["jpg"], { type: "image/jpeg" }),
    };
    const rows = [
      { ...item, pending: false, options: [jpeg, undefined, item.image] },
      {
        meta: second,
        ids: ["third"],
        pending: false,
        options: [undefined, undefined, item.image],
      },
      {
        meta: { ...item.meta, id: "skip" },
        ids: ["skip"],
        pending: false,
        options: [jpeg],
      },
    ];
    const selection = new Map([
      [item.meta.id, 0],
      [second.id, 0],
    ]);
    expect(compressionSelection(rows, selection)).toMatchObject({
      before: 300,
      after: 203,
      candidates: [{ ids: item.ids }],
    });
    selection.set(second.id, 2);
    const { candidates, after } = compressionSelection(rows, selection);
    expect(after).toBe(104);
    await applyImages(data, note.id, doc.id, candidates, vi.fn());
    expect(data.edit.mock.calls[0][0]).toMatchObject([
      { id: "one", additionalIds: ["two"], asset: { mime: "image/jpeg" } },
      { id: "third", asset: { mime: "image/webp" } },
    ]);
  });
  it("checks for conflicting changes after flushing, before any writes", async () => {
    const { doc, note, item, data } = fixture();
    data.flush.mockImplementationOnce(async () => {
      doc.notes.push({ ...note, id: "other", blocks: ["one"] });
      return true;
    });
    await expect(
      applyImages(data, note.id, doc.id, [item], vi.fn()),
    ).rejects.toThrow();
    expect(data.edit).not.toHaveBeenCalled();
  });
  it("hands the last batch to the editor without waiting on disk again", async () => {
    const { doc, note, item, data } = fixture();
    const progress = vi.fn();
    await applyImages(data, note.id, doc.id, [item], progress);
    expect(data.flush).toHaveBeenCalledTimes(1);
    expect(data.edit.mock.calls[0][0]).toMatchObject([
      { id: "one", additionalIds: ["two"] },
    ]);
    expect(data.edit.mock.calls[0][2]).toMatchObject([
      { blob: item.image.blob, asset: { mime: "image/webp", bytes: 1 } },
    ]);
    expect(progress).not.toHaveBeenCalled();
  });
  it("stops before the next batch if the preceding save failed", async () => {
    const { doc, note, item, data } = fixture();
    const progress = vi.fn();
    const candidates = Array.from({ length: 601 }, (_, i) => {
      const id = "block." + i;
      const meta = { ...item.meta, id: "asset." + i };
      doc.assets.push(meta);
      doc.blocks.push({ id, type: "image", asset: meta.id });
      note.blocks.push(id);
      return { ...item, meta, ids: [id] };
    });
    data.flush.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await expect(
      applyImages(data, note.id, doc.id, candidates, progress),
    ).rejects.toThrow();
    expect(data.edit).toHaveBeenCalledTimes(1);
    expect(data.edit.mock.calls[0][0]).toHaveLength(600);
    expect(progress).not.toHaveBeenCalled();
  });
});
