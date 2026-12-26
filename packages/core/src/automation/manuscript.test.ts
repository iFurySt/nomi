import { describe, expect, it } from "vitest";
import {
  createCanvasDocument,
  defaultCollection,
  emptyCanvasScene,
  type NoteBlock,
  type CanvasDocument,
} from "../canvas/index";
import {
  applyOperations,
  readDocumentTool,
  documentChanges,
  reverseChanges,
} from "./document";
import {
  parseTool,
  mutationTools,
  operationSchemas,
  readOnlyTools,
  toolSchemas,
  descriptions,
} from "./contract";
import { blockTemplates } from "./manuscript";

function fixture(): CanvasDocument {
  return {
    ...createCanvasDocument(),
    notes: [
      { id: "a", title: "A", blocks: ["inline", "canvas"] },
      { id: "b", title: "B", parentId: "a", blocks: [] },
      { id: "c", title: "C", parentId: "a", blocks: [] },
    ],
    blocks: [
      {
        id: "inline",
        type: "markdown",
        source: "",
        collection: defaultCollection(),
      },
      { id: "canvas", type: "canvas", scene: emptyCanvasScene("scene") },
    ],
    board: { id: "board", placements: [] },
  };
}
function batch(d: CanvasDocument, ...operations: unknown[]) {
  const parsed = parseTool("apply_changes", {
    workspaceId: "w",
    expectedRevision: d.revision,
    requestId: "test",
    operations,
  });
  return applyOperations(d, parsed.operations).document;
}
const field = {
  type: "set_note_property",
  noteId: "a",
  propertyId: "tags",
  definition: { key: "Tags", type: "multi", options: ["red", "blue"] },
  value: ["red"],
};
const set = {
  type: "set_note_property",
  noteId: "b",
  propertyId: "tags",
  value: ["blue"],
};
const settings = {
  active: "board",
  views: [
    {
      id: "board",
      layout: "board",
      group: "tags",
      filter: { field: "tags", value: "blue" },
      sort: { field: "$title", descending: true },
    },
  ],
};
const collection = { type: "set_collection", noteId: "a", settings };
const board = { type: "edit_board", commands: blockTemplates("d").commands };
describe("MCP manuscript authoring", () => {
  it("classifies every tool, and exposes every batch operation individually", () => {
    expect(
      new Set([...mutationTools, ...readOnlyTools, "open_note", "export_note"]),
    ).toEqual(new Set(Object.keys(toolSchemas)));
    for (const name of Object.keys(toolSchemas)) {
      expect(descriptions[name]).toBeTruthy();
      expect(readOnlyTools.has(name) && mutationTools.has(name)).toBe(false);
    }
    for (const name of Object.keys(operationSchemas))
      expect(mutationTools.has(name)).toBe(true);
  });
  it("keeps native templates exhaustive and insertable with real asset IDs", () => {
    const d = fixture();
    const examples = blockTemplates(d.id).templates satisfies Record<
      NoteBlock["type"],
      unknown
    >;
    d.assets = [
      {
        id: "sample",
        name: "x.png",
        bytes: 1,
        mime: "image/png",
        sha256: "0".repeat(64),
      },
    ];
    const blocks = Object.values(examples).map((b) =>
      "asset" in b ? { ...b, asset: "sample" } : b,
    );
    expect(
      batch(d, { type: "insert_blocks", noteId: "b", blocks }).notes[1].blocks,
    ).toHaveLength(blocks.length);
  });
  it("keeps board shapes out of note inserts, links and replacements", () => {
    const d = fixture();
    const { commands, templates } = blockTemplates(d.id);
    expect(templates).not.toHaveProperty("shape");
    const board = batch(d, { type: "edit_board", commands });
    const shape = board.blocks.find((b) => b.type === "shape")!;
    const { id, ...content } = shape;
    for (const op of [
      { type: "insert_blocks", noteId: "b", blocks: [content] },
      { type: "link_blocks", noteId: "b", blockIds: [id] },
      { type: "update_block", blockId: "inline", block: content },
    ])
      expect(() => batch(board, op)).toThrow("形状只能放在画布中");
    expect(board.notes[1].blocks).toEqual([]);
  });
  it("projects inherited cells, filters and sorts before paging, and clears without removing the parent definition", () => {
    const d = batch(
      fixture(),
      field,
      set,
      { ...set, noteId: "c", value: ["red", "blue"] },
      collection,
      { type: "update_note", noteId: "a", indexView: "children" },
    );
    const read = (document: CanvasDocument) =>
      readDocumentTool(document, "get_collection", {
        workspaceId: d.id,
        noteId: "a",
        offset: 0,
        limit: 1,
      });
    expect(read(d)).toMatchObject({
      total: 2,
      nextOffset: 1,
      items: [{ noteId: "c", groups: ["red", "blue"] }],
    });
    const cleared = batch(
      d,
      { ...set, value: [] },
      { ...set, noteId: "c", value: undefined, remove: true },
    );
    expect(read(cleared)).toMatchObject({ total: 0 });
    expect(cleared.notes[0].properties?.[0].value).toEqual(["red"]);
    expect(cleared.notes[1].properties).toBeUndefined();
    expect(cleared.notes[2].properties).toBeUndefined();
  });
  it("rejects invalid inherited edits and ambiguous names without changing the batch input", () => {
    const d = fixture();
    for (const invalid of [
      { ...field, noteId: "b" },
      { ...set, value: ["green"] },
      { ...set, value: "red" },
      {
        ...field,
        propertyId: "other",
        definition: { type: "text", key: " tags " },
        value: "",
      },
    ])
      expect(() => batch(d, field, invalid)).toThrow(/PROPERTY/);
    expect(d.notes[0].properties).toBeUndefined();
  });
  it("protects shared special blocks and preserves embedded scene isolation", () => {
    const d = batch(fixture(), {
      type: "link_blocks",
      noteId: "b",
      blockIds: ["canvas", "inline"],
    });
    for (const op of [
      { ...board, canvasBlockId: "canvas" },
      { ...collection, blockId: "inline" },
    ]) {
      expect(() => batch(d, op)).toThrow("SHARED_BLOCK");
      expect(() => batch(d, { ...op, allowShared: true })).not.toThrow();
    }
    const edited = batch(d, {
      ...board,
      canvasBlockId: "canvas",
      allowShared: true,
    });
    expect(edited.board).toEqual(d.board);
    expect(edited.blocks[1]).toMatchObject({
      scene: { board: { connectors: [{ id: "edge" }] } },
    });
    expect(() =>
      batch(d, {
        type: "edit_board",
        commands: [{ type: "delete_note", id: "a" }],
      }),
    ).toThrow();
  });
  it("reverts board layer changes and rejects reorder conflicts", () => {
    const d = batch(fixture(), board);
    const reorder = {
      type: "edit_board",
      commands: [{ type: "reorder", id: "place.start", position: "front" }],
    };
    const after = batch(d, reorder);
    const changes = documentChanges(d, after);
    expect(changes).toHaveLength(2);
    expect(reverseChanges(after, changes).board).toEqual(d.board);
    expect(() => reverseChanges(d, changes)).toThrow("RESTORE_CONFLICT");
  });
});
