import { expect, it } from "vitest";
import {
  applyCanvasCommands,
  createCanvasDocument,
  parseCanvasDocument,
  type CanvasDocument,
} from "./document";
import {
  defaultCollection,
  isCollectionBlock,
  projectCollection,
} from "./collection";
import {
  promoteRecord,
  recordRows,
  recordSource,
  recordTable,
  type CollectionRecords,
} from "./collection-records";
import { MarkdownEdits } from "./markdown-edits";
import { fieldVersions } from "../sync/reconcile";

const tag = {
  type: "select" as const,
  id: "tag",
  key: "Status",
  value: "",
  options: ["Done", "Next"],
};
const records: CollectionRecords = {
  fields: [tag],
  rows: [
    { id: "first", title: "first row" },
    {
      id: "second",
      title: "Long | text\n[Link](https://example.com) " + "a".repeat(215),
      properties: [{ ...tag, value: "Done" }],
    },
  ],
};
const block = {
  id: "box",
  type: "markdown" as const,
  collection: defaultCollection("table"),
  records,
  source: recordSource(records),
};
const doc: CanvasDocument = {
  ...createCanvasDocument(),
  notes: [
    { id: "page", title: "Page", blocks: ["box"] },
    { id: "other", parentId: "page", title: "Unrelated", blocks: [] },
  ],
  blocks: [block],
  board: { id: "board", placements: [] },
};
it("projects only this collection's rows, including a live upgraded child in the same position", () => {
  const actions = promoteRecord(
    "page",
    "box",
    records,
    "second",
    "child",
    "body",
  );
  const result = applyCanvasCommands(doc, doc.revision, actions);
  expect(result.notes).toHaveLength(3);
  expect(result.notes[2]).toMatchObject({
    title: "Long | text",
    blocks: ["body"],
    parentId: "page",
    properties: [{ value: "Done" }],
  });
  expect(result.blocks[1]).toMatchObject({
    source: "title" in records.rows[1] ? records.rows[1].title : "",
  });
  expect(result.blocks[0]).toMatchObject({
    records: { rows: [records.rows[0], { id: "second", noteId: "child" }] },
  });
  const b = result.blocks[0];
  if (!isCollectionBlock(b) || !b.records) throw Error("Missing collection");
  expect(() =>
    promoteRecord("page", "box", b.records!, "second", "another", "new"),
  ).toThrow();
  result.notes[2].title = "Renamed";
  const rows = recordRows(result.notes, b.records);
  expect(rows.map((r) => r.note.title)).toEqual(["first row", "Renamed"]);
  expect(
    projectCollection(rows, records.fields, {
      layout: "board",
      id: "x",
      group: "tag",
      filter: { field: "tag", value: "Done" },
    }).columns.get("Done"),
  ).toEqual([rows[1]]);
  expect(recordTable(b.records, result.notes)).toContain("| Renamed | Done |");
  expect(recordRows(doc.notes, b.records)).toHaveLength(1);
  expect(doc.notes).toHaveLength(2);
});
it("keeps readable Markdown, never masks edits by an older client, validates records and allows a default", () => {
  expect(block.source).toContain("Long \\| text<br>[Link]");
  expect(isCollectionBlock({ ...block, source: block.source + "!" })).toBe(
    false,
  );
  expect(() =>
    parseCanvasDocument({
      ...doc,
      blocks: [
        {
          ...block,
          records: { ...records, rows: [...records.rows, records.rows[0]] },
        },
      ],
    }),
  ).toThrow();
  expect(
    applyCanvasCommands(doc, doc.revision, [
      { type: "set_index_view", id: "page", target: "box" },
    ]).notes[0].indexView,
  ).toEqual("box");
});
it("merges independent row edits and regenerates compatible text", () => {
  const side = (i: number) => {
    const data = {
      ...records,
      rows: records.rows.map((r, k) =>
        i === k ? { id: r.id, title: "updated" } : r,
      ),
    };
    return { ...block, records: data, source: recordSource(data) };
  };
  const result = fieldVersions("block", block, side(0), side(1))!;
  expect(result.local).toEqual(result.remote);
  expect((result.local.records as CollectionRecords).rows).toMatchObject([
    { title: "updated" },
    { title: "updated" },
  ]);
  for (const v of [result.local, result.remote])
    expect(v.source).toEqual(recordSource(v.records as CollectionRecords));
});
it("updates text without cloning unrelated rows or notes and preserves both representations", () => {
  const session = new MarkdownEdits(doc);
  const changed = session.recordText({
    type: "set_record_text",
    blockId: "box",
    rowId: "first",
    value: "word\nphrase",
    editedAt: new Date().toISOString(),
  });
  expect(changed.notes[1]).toBe(doc.notes[1]);
  const b = changed.blocks[0];
  if (!isCollectionBlock(b) || !b.records) throw Error("Missing collection");
  expect(b.records.rows[1]).toBe(records.rows[1]);
  expect(b.source).toContain("word<br>phrase");
  expect(parseCanvasDocument(changed)).toEqual(changed);
});
