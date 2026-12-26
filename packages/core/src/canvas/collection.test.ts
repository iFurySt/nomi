import { expect, it } from "vitest";
import {
  applyCanvasCommands,
  createCanvasDocument,
  parseCanvasDocument,
  type CanvasNote,
} from "./document";
import {
  changeGroup,
  collectionRows,
  defaultCollection,
  isCollectionBlock,
  projectCollection,
} from "./collection";
import {
  noteProperties,
  writeNoteProperties,
  type NoteProperty,
} from "./note-properties";
import { emptyCanvasScene } from "./embedded-canvas";
import { documentFromSync, documentToSync } from "../sync/protocol";

const status = {
  id: "status",
  key: "Status",
  type: "select" as const,
  options: ["Draft", "Done"],
  value: "Done",
};
const platform: NoteProperty = {
  id: "platform",
  key: "Platform",
  type: "multi",
  options: ["Blog", "Social", "Mail"],
  value: ["Blog", "Social"],
};
const owner: NoteProperty = {
  id: "owner",
  key: "Owner",
  type: "text",
  value: "Leo",
};
const fields = [status, platform, owner];
function fixture() {
  const parent: CanvasNote = {
    id: "posts",
    title: "Posts",
    blocks: [],
    properties: fields,
  };
  const notes: CanvasNote[] = [
    parent,
    {
      id: "a",
      title: "Post 10",
      parentId: "posts",
      blocks: [],
      properties: [
        { ...status, value: "Draft" },
        platform,
        { ...owner, id: "local", key: "owner" },
      ],
    },
    { id: "b", title: "Post 2", parentId: "posts", blocks: [] },
    { id: "leaf", title: "Leaf", parentId: "a", blocks: [] },
  ];
  return collectionRows(notes, parent, fields);
}
it("groups only direct children and keeps empty lanes and empty inherited values", () => {
  const rows = fixture();
  const { columns } = projectCollection(rows, fields, {
    id: "x",
    layout: "board",
  });
  expect(
    [...columns].map(([key, lane]) => [key, lane.map((r) => r.note.id)]),
  ).toEqual([
    ["Draft", ["a"]],
    ["Done", []],
    ["", ["b"]],
  ]);
  expect(rows[0].children).toBe(1);
  expect(rows[1].cells.get("platform")).toEqual({ ...platform, value: [] });
  expect(rows[0].cells.get("owner")?.id).toBe("local");
});
it("filters, sorts naturally and handles removed fields without mutating sidebar order", () => {
  const rows = fixture();
  const view = {
    id: "all",
    layout: "table" as const,
    sort: { field: "$title", descending: false },
  };
  const project = (field: string, value: string) =>
    projectCollection(rows, fields, { ...view, filter: { field, value } })
      .visible;
  expect(project("owner", "EO")).toEqual([rows[0]]);
  expect(project("status", "")).toEqual([rows[1]]);
  expect(project("missing", "")).toEqual([rows[1], rows[0]]);
  expect(rows.map((r) => r.note.id)).toEqual(["a", "b"]);
});
it("moves a single multi-select membership, deduplicates and preserves retired values", () => {
  const rows = fixture();
  const { columns } = projectCollection(rows, fields, {
    id: "x",
    layout: "board",
    group: "platform",
    filter: { field: "platform", value: "Blog" },
  });
  expect([...columns.values()].map((l) => l.length)).toEqual([1, 1, 0]);
  expect(changeGroup(platform, "Blog", "Mail")?.value).toEqual([
    "Social",
    "Mail",
  ]);
  expect(changeGroup(platform, "Blog", "Social")?.value).toEqual(["Social"]);
  expect(changeGroup(platform, "Blog", "")?.value).toEqual(["Social"]);
  expect(changeGroup(platform, "Blog", "invalid")).toBeUndefined();
  const old = { ...platform, options: ["Blog", "Mail"] };
  const moved = changeGroup(old, "Blog", "Mail")!;
  expect(
    writeNoteProperties(rows[0].note, rows[0].fields, [moved]),
  ).toContainEqual({ ...moved, options: ["Blog", "Mail", "Social"] });
  expect(changeGroup(status, "Done", "")?.value).toBe("");
});
it("round trips independent inline and page settings across sync and restores the original body", () => {
  const doc = createCanvasDocument();
  const [parent, child] = doc.notes;
  child.parentId = parent.id;
  parent.properties = fields;
  const block = {
    id: "inline",
    type: "markdown" as const,
    source: "",
    collection: defaultCollection(),
  };
  parent.blocks.push(block.id);
  doc.blocks.push(block);
  const id = parent.id;
  const after = applyCanvasCommands(doc, doc.revision, [
    { type: "set_collection", id, settings: defaultCollection("table") },
    {
      type: "set_collection",
      id,
      blockId: block.id,
      settings: defaultCollection("board"),
    },
    { type: "set_index_view", id, target: block.id },
  ]);
  const remote = documentFromSync(
    documentToSync(parseCanvasDocument(JSON.stringify(after))),
    3,
  )!;
  expect(remote.notes).toEqual(after.notes);
  expect(new Map(remote.blocks.map((b) => [b.id, b]))).toEqual(
    new Map(after.blocks.map((b) => [b.id, b])),
  );
  expect(noteProperties(remote.notes, remote.notes[1]).fields[1].value).toEqual(
    [],
  );
  expect(isCollectionBlock({ ...block, source: "older client edits" })).toBe(
    false,
  );
  const restored = applyCanvasCommands(remote, remote.revision, [
    { type: "set_index_view", id, target: null },
  ]);
  expect(restored.notes[0]).toEqual({
    ...parent,
    collection: defaultCollection("table"),
  });
  expect(restored.blocks).toEqual(remote.blocks);
  expect(() =>
    applyCanvasCommands(doc, doc.revision, [
      { type: "set_index_view", id: child.id, target: block.id },
    ]),
  ).toThrow();
});
it("pins only a canvas in this note, without changing its content or treating it as a collection", () => {
  const doc = createCanvasDocument();
  const [{ id }, other] = doc.notes;
  const block = {
    type: "canvas" as const,
    id: "page.canvas",
    scene: emptyCanvasScene("page.scene"),
  };
  const after = applyCanvasCommands(doc, doc.revision, [
    { type: "add_block", noteId: id, block },
    { type: "set_index_view", id, target: block.id },
  ]);
  const remote = documentFromSync(documentToSync(after), 3)!;
  expect(remote.notes.find((n) => n.id === id)?.indexView).toBe(block.id);
  expect(() =>
    applyCanvasCommands(remote, remote.revision, [
      { type: "set_index_view", id: other.id, target: block.id },
    ]),
  ).toThrow();
  expect(() =>
    applyCanvasCommands(remote, remote.revision, [
      {
        type: "set_collection",
        id,
        blockId: block.id,
        settings: defaultCollection(),
      },
    ]),
  ).toThrow();
  const reset = applyCanvasCommands(remote, remote.revision, [
    { type: "set_index_view", id, target: null },
  ]);
  expect(reset.blocks.find((b) => b.id === block.id)).toEqual(block);
});
it.each(["list", "table", "board"] as const)(
  "starts a new %s collection with only its chosen layout",
  (layout) => {
    expect(defaultCollection(layout)).toEqual({
      active: layout,
      views: [{ id: layout, layout }],
    });
  },
);

it.each([
  { ...defaultCollection(), active: "missing" },
  {
    active: "a",
    views: [
      { id: "a", layout: "list" },
      { id: "a", layout: "table" },
    ],
  },
  { active: "a", views: [{ id: "a", layout: "invalid" }] },
])("rejects invalid collection settings", (settings) => {
  const doc = createCanvasDocument();
  expect(() =>
    parseCanvasDocument(
      JSON.stringify({
        ...doc,
        notes: [
          { ...doc.notes[0], collection: settings },
          ...doc.notes.slice(1),
        ],
      }),
    ),
  ).toThrow();
});

it("keeps imported times and partial dates while formatting columns with different local IDs", () => {
  const created = {
    ...owner,
    id: "created",
    key: "Created",
    format: "created" as const,
    value: "",
  };
  const date = {
    ...owner,
    id: "when",
    key: "Date",
    format: "date" as const,
    value: "",
  };
  const parent = {
    id: "parent",
    title: "",
    blocks: [],
    properties: [created, date],
  };
  const child = {
    id: "child",
    title: "",
    parentId: "parent",
    blocks: [],
    properties: [
      { ...owner, id: "old", key: "created", value: "May 12, 2023 3:40 PM" },
      { ...owner, id: "date", key: "Date", value: "2014-2017" },
    ],
  };
  const [row] = collectionRows([parent, child], parent, parent.properties);
  expect(row.cells.get("created")).toMatchObject({
    id: "old",
    format: "created",
    value: "May 12, 2023 3:40 PM",
  });
  expect(row.cells.get("when")).toMatchObject({
    id: "date",
    format: "date",
    value: "2014-2017",
  });
  expect(changeGroup(row.cells.get("created")!, "", "x")).toBeUndefined();
  expect(child.properties[0]).not.toHaveProperty("format");
  expect(
    projectCollection([row], [created], {
      id: "board",
      layout: "board",
      group: "created",
    }).group,
  ).toBeUndefined();
});

it("orders negative decimals numerically and filters equivalent numbers", () => {
  const price = { ...owner, format: "number" as const, value: "" };
  const parent = { id: "root", title: "", blocks: [], properties: [price] };
  const rows = collectionRows(
    ["2.3", "-3", "2.10", "-12", "", "approx"].map((value, i) => ({
      id: "n" + i,
      parentId: "root",
      title: value,
      blocks: [],
      properties: [{ ...price, value }],
    })),
    parent,
    [price],
  );
  const view = {
    id: "numbers",
    layout: "table" as const,
    sort: { field: price.id, descending: false },
  };
  expect(
    projectCollection(rows, [price], view).visible.map((r) => r.note.title),
  ).toEqual(["-12", "-3", "2.10", "2.3", "", "approx"]);
  expect(
    projectCollection(rows, [price], {
      ...view,
      filter: { field: price.id, value: "2.1" },
    }).visible,
  ).toEqual([rows[2]]);
});
