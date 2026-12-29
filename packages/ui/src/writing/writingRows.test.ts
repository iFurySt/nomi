import { describe, it, expect } from "vitest";
import { createCanvasDocument, defaultCollection } from "@nomi/core";
import { remainingImageWidths, writingRows } from "./writingRows";
describe("continuous article input", () => {
  it("shows one input for adjacent empty text blocks without rewriting authored data", () => {
    const doc = createCanvasDocument();
    doc.blocks.push(
      { id: "empty.one", type: "markdown", source: "" },
      { id: "empty.two", type: "markdown", source: "" },
    );
    doc.notes[0].blocks = ["empty.one", "empty.two"];
    const original = structuredClone(doc);
    const rows = writingRows(doc, doc.notes[0], () => "draft");
    expect(rows).toHaveLength(1);
    expect(rows[0].block.id).toBe("empty.one");
    expect(rows[0].emptyPeers).toEqual(["empty.two"]);
    expect(doc).toEqual(original);
  });
  it("preserves a block consisting solely of authored returns", () => {
    const doc = createCanvasDocument();
    doc.blocks.push(
      { id: "blank", type: "markdown", source: "" },
      { id: "lines", type: "markdown", source: "\n\n" },
    );
    doc.notes[0].blocks = ["blank", "lines"];
    expect(writingRows(doc, doc.notes[0], () => "draft")).toHaveLength(2);
  });
  it("separates adjacent collections from blank paragraphs and each other", () => {
    const doc = createCanvasDocument();
    doc.blocks.push(
      { id: "blank", type: "markdown", source: "" },
      {
        id: "one",
        type: "markdown",
        source: "",
        collection: defaultCollection(),
      },
      {
        id: "two",
        type: "markdown",
        source: "",
        collection: defaultCollection("board"),
      },
    );
    doc.notes[0].blocks = ["blank", "one", "two"];
    expect(
      writingRows(doc, doc.notes[0], (after) => "gap." + after).map(
        (r) => r.block.id,
      ),
    ).toEqual(["blank", "one", "gap.one", "two", "gap.two"]);
  });
  it("keeps link and embed columns together without inserting a draft between them", () => {
    const doc = createCanvasDocument();
    const note = doc.notes[0];
    doc.blocks.push({
      id: "url",
      type: "markdown",
      source: "[Video](https://youtu.be/jNQXAC9IVRw)",
    });
    note.blocks = ["url", "interactive.temperature"];
    note.columnRows = [[...note.blocks]];
    const rows = writingRows(doc, note, (id) => "gap." + id);
    expect(rows.map((r) => r.block.id)).toEqual([
      "gap.",
      ...note.blocks,
      "gap.interactive.temperature",
    ]);
    expect(rows[1].columns).toBe(rows[2].columns);
    expect(rows[1].columns).toEqual(note.blocks);
    note.blocks.splice(1, 0, "text.start");
    expect(writingRows(doc, note, () => "gap").every((r) => !r.columns)).toBe(
      true,
    );
  });
  it("keeps text and separate writing positions around embeds", () => {
    const doc = createCanvasDocument();
    doc.blocks.push({ id: "empty", type: "markdown", source: "" });
    doc.notes[0].blocks = ["empty", "interactive.temperature", "text.start"];
    const rows = writingRows(doc, doc.notes[0], () => "draft");
    expect(rows.map((row) => row.block.id)).toEqual(doc.notes[0].blocks);
    expect(rows[2].block).toHaveProperty(
      "source",
      (doc.blocks.find((b) => b.id === "text.start") as { source: string })
        .source,
    );
  });
  it("offers text before and after embeds without mutating or serializing placeholder blocks", () => {
    const doc = createCanvasDocument();
    doc.notes[0].blocks = ["interactive.temperature"];
    const original = structuredClone(doc);
    const rows = writingRows(
      doc,
      doc.notes[0],
      (after) => `draft.${after || "start"}`,
    );
    expect(rows.map((r) => r.block.type)).toEqual([
      "markdown",
      "interactive",
      "markdown",
    ]);
    expect(rows[0].draft).toBe(true);
    expect(rows[2].after).toBe("interactive.temperature");
    expect(doc).toEqual(original);
  });
  it("reuses the draft identity after typing and needs no extra blank block after text", () => {
    const doc = createCanvasDocument();
    doc.notes[0].blocks = ["interactive.temperature", "new.text"];
    doc.blocks.push({ id: "new.text", type: "markdown", source: "继续写" });
    const rows = writingRows(doc, doc.notes[0], () => "draft");
    expect(rows.at(-1)?.block.id).toBe("new.text");
    expect(rows).toHaveLength(3);
  });
});

it("fills only the source row proportionally after detaching a photo", () => {
  const doc = createCanvasDocument();
  const note = doc.notes[0];
  const images = [20, 25, 15, 40, 50, 50].map((imageWidth, i) => ({
    id: "pic." + i,
    type: "image" as const,
    asset: "asset." + i,
    imageWidth,
  }));
  doc.blocks.push(...images);
  note.blocks = images.map((image) => image.id);
  const rows = writingRows(doc, note, (id) => "draft." + id);
  const detach = (i: number) =>
    remainingImageWidths(rows, rows.find((r) => r.block === images[i])!);
  expect(detach(0)).toEqual([
    { id: "pic.1", width: 31.25 },
    { id: "pic.2", width: 18.75 },
    { id: "pic.3", width: 50 },
  ]);
  expect(detach(1).reduce((sum, size) => sum + size.width, 0)).toBe(100);
  expect(detach(5)).toEqual([{ id: "pic.4", width: 100 }]);
});

it("packs sized images, preserves authored paragraphs and keeps unsized originals separate", () => {
  const doc = createCanvasDocument();
  const images = [40, 60, 50, 40, undefined].map((imageWidth, i) => ({
    id: "pic." + i,
    type: "image" as const,
    asset: "asset." + i,
    imageWidth,
  }));
  doc.blocks.push(...images, { id: "space", type: "markdown", source: "" });
  doc.notes[0].blocks = ["pic.0", "pic.1", "pic.2", "space", "pic.3", "pic.4"];
  const rows = writingRows(doc, doc.notes[0], (id) => "draft." + id);
  expect(rows.map((r) => r.imageLine ?? r.block.id)).toEqual([
    "draft.",
    "pic.0",
    "pic.0",
    "draft.pic.1",
    "pic.2",
    "space",
    "pic.3",
    "draft.pic.3",
    "pic.4",
    "draft.pic.4",
  ]);
});
