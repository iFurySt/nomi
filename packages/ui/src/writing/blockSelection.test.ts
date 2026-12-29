import { expect, it } from "vitest";
import { Schema, type Node as PMNode } from "@tiptap/pm/model";
import { createCanvasDocument, applyCanvasCommands } from "@nomi/core";
import {
  deleteSelected,
  encodeSelected,
  decodeSelected,
} from "./blockSelection";
import { writingRows } from "./writingRows";
const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { content: "text*", group: "block" },
    text: {},
  },
});
const snapshot = {
  doc: schema.node(
    "doc",
    null,
    ["first", "second", "third"].map((s) =>
      schema.node("paragraph", null, schema.text(s)),
    ),
  ),
  serialize(node: PMNode): string {
    const lines: string[] = [];
    node.forEach((n) => lines.push(n.textContent));
    return lines.join("\n\n");
  },
};
function fixture() {
  const doc = createCanvasDocument();
  doc.blocks.push({
    id: "text.test",
    type: "markdown",
    source: "first\n\nsecond\n\nthird",
  });
  doc.notes[0].blocks = ["text.test", "interactive.temperature"];
  return doc;
}
it("deletes only intersected paragraphs and detaches embeds without deleting shared content", () => {
  const doc = fixture();
  const result = applyCanvasCommands(
    doc,
    doc.revision,
    deleteSelected(doc, doc.notes[0], [
      { id: "text.test", from: 7, to: 15, snapshot },
      { id: "interactive.temperature" },
    ]),
  );
  expect(result.notes[0].blocks).toEqual(["text.test"]);
  expect(result.blocks.find((b) => b.id === "text.test")).toMatchObject({
    source: "first\n\nthird",
  });
  expect(result.blocks.some((b) => b.id === "interactive.temperature")).toBe(
    true,
  );
});
it("round trips mixed content with fresh IDs and the original interactive program", () => {
  const doc = fixture();
  const copy = encodeSelected(doc, [
    { id: "text.test", from: 7, to: 15, snapshot },
    { id: "interactive.temperature" },
  ]);
  const blocks = decodeSelected(copy.payload, doc);
  expect(blocks[0]).toMatchObject({ source: "second" });
  expect(blocks[0].id).not.toBe("text.test");
  expect(blocks[1]).toMatchObject({
    type: "interactive",
    program: doc.blocks.find((b) => b.type === "interactive")!.program,
  });
  expect(copy.plain).toContain("second");
});
it("removes fully selected text from the note while keeping its source available for undo", () => {
  const doc = fixture();
  const result = applyCanvasCommands(
    doc,
    doc.revision,
    deleteSelected(doc, doc.notes[0], [{ id: "text.test" }]),
  );
  expect(result.notes[0].blocks).toEqual(["interactive.temperature"]);
  expect(result.blocks.find((b) => b.id === "text.test")).toMatchObject({
    source: "first\n\nsecond\n\nthird",
  });
});
it("refills each selected image row independently and leaves adjacent rows intact", () => {
  const doc = fixture();
  const note = doc.notes[0];
  doc.assets.push({
    id: "photo",
    name: "photo.png",
    mime: "image/png",
    bytes: 1,
    sha256: "0".repeat(64),
  });
  const images = [20, 30, 10, 40, 50, 50, 35, 65].map((imageWidth, i) => ({
    id: "photo." + i,
    type: "image" as const,
    asset: "photo",
    imageWidth,
    caption: "Photo " + i,
  }));
  doc.blocks.push(...images);
  note.blocks = images.map((b) => b.id);
  const rows = writingRows(doc, note, () => "gap");
  const remove = (...indices: number[]) =>
    applyCanvasCommands(
      doc,
      doc.revision,
      deleteSelected(
        doc,
        note,
        indices.map((i) => ({ id: images[i].id })),
        rows,
      ),
    );
  const next = remove(0, 1, 5);
  expect(next.notes[0].blocks).toEqual([
    "photo.2",
    "photo.3",
    "photo.4",
    "photo.6",
    "photo.7",
  ]);
  expect(next.blocks.slice(-8)).toEqual(
    images.map((image, i) => ({
      ...image,
      imageWidth: [20, 30, 20, 80, 100, 50, 35, 65][i],
    })),
  );
  expect(remove(4, 5).blocks).toEqual(doc.blocks);
});

it("rejects malformed clipboard payloads", () => {
  expect(() =>
    decodeSelected('{"schema":"nomi-blocks/v1","document":{}}', fixture()),
  ).toThrow();
});
