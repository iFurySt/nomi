import { expect, it } from "vitest";
import {
  applyCanvasCommands,
  createCanvasDocument,
  LIBRARY_DOCUMENT_BYTES,
  parseCanvasDocument,
} from "./document";
import { MarkdownEdits } from "./markdown-edits";

it("renames only the target note and shares the budget with body edits", () => {
  const before = parseCanvasDocument({
    ...createCanvasDocument(),
    revision: 9,
    notes: [
      { id: "other", title: "Other", blocks: [] },
      ...createCanvasDocument().notes,
    ],
  });
  const edits = new MarkdownEdits(before, { reuseValidatedSize: true });
  const id = before.notes[1].id;
  const title = '二六四🧪"\\';
  const renamed = edits.rename(id, title);
  expect(renamed).toEqual(
    applyCanvasCommands(before, 9, [{ type: "rename_note", id, title }]),
  );
  expect(renamed.notes[0]).toBe(before.notes[0]);
  expect(renamed.blocks).toBe(before.blocks);
  expect(renamed.notes[1].blocks).toBe(before.notes[1].blocks);
  const block = before.blocks.find((b) => b.type === "markdown")!;
  const body = edits.apply(11, [{ id: block.id, source: "新正文" }]);
  expect(body.notes).toBe(renamed.notes);
  expect(edits.rename(id, "").blocks).toBe(body.blocks);
  expect(renamed.notes[1].title).toBe(title);
  const snapshot = edits.document;
  expect(() => edits.rename("missing", "")).toThrow();
  expect(() => edits.rename(id, "汉".repeat(201))).toThrow();
  expect(edits.document).toBe(snapshot);
});

it("counts escaped UTF-8 and revision digits exactly, without consuming failed edits", () => {
  const doc = {
    ...createCanvasDocument(),
    revision: 9,
    extra: Array(32).fill(""),
  };
  doc.notes[0].title = "";
  const bytes = (s: string) => new TextEncoder().encode(s).length;
  const title = '汉"';
  const room =
    LIBRARY_DOCUMENT_BYTES -
    bytes(JSON.stringify(doc)) -
    bytes(JSON.stringify(title)) +
    2 -
    1;
  doc.extra = doc.extra.map((_, i) =>
    "a".repeat(Math.floor(room / 32) + Number(i < room % 32)),
  );
  const edits = new MarkdownEdits(parseCanvasDocument(doc), {
    reuseValidatedSize: true,
  });
  const id = doc.notes[0].id;
  expect(() => edits.rename(id, title + "x")).toThrow(/JSON/);
  const full = edits.rename(id, title);
  expect(bytes(JSON.stringify(full))).toBe(LIBRARY_DOCUMENT_BYTES);
  expect(() => edits.rename(id, title + "x")).toThrow(/JSON/);
  expect(edits.document).toBe(full);
  expect(edits.rename(id, "").revision).toBe(11);
});
