import { expect, it } from "vitest";
import {
  applyCanvasCommands,
  createCanvasDocument,
  parseCanvasDocument,
  type CanvasNote,
} from "./document";
import {
  noteProperties,
  writeNoteProperties,
  type NoteProperty,
} from "./note-properties";
import {
  documentFromSync,
  documentToSync,
  syncMutations,
} from "../sync/protocol";

const status: NoteProperty = {
  id: "status",
  key: "Status",
  type: "select",
  options: ["In Progress", "Done"],
  value: "In Progress",
};
const owner: NoteProperty = {
  id: "owner",
  key: "Owner",
  type: "text",
  value: "Leo",
};
function tree() {
  const doc = createCanvasDocument();
  const [root, child] = doc.notes;
  child.parentId = root.id;
  const leaf: CanvasNote = {
    id: "leaf",
    title: "Leaf",
    parentId: child.id,
    blocks: [],
  };
  doc.notes.push(leaf);
  root.properties = [status, owner];
  const fields = (n: CanvasNote) => noteProperties(doc.notes, n).fields;
  return { doc, root, child, leaf, fields };
}
it("inherits definitions through existing descendants without carrying selections or text", () => {
  const { root, child, leaf, fields } = tree();
  expect(fields(child)).toEqual([
    { ...status, value: "" },
    { ...owner, value: "" },
  ]);
  expect(child.properties).toBeUndefined();
  child.properties = writeNoteProperties(child, fields(child), [
    { ...status, value: "Done" },
  ]);
  child.properties = writeNoteProperties(child, fields(child), [
    {
      id: "mine",
      key: "分组",
      type: "text",
      value: "A",
    },
  ]);
  expect(fields(leaf).map((p) => [p.key, p.value])).toEqual([
    ["Status", ""],
    ["Owner", ""],
    ["分组", ""],
  ]);
  expect(fields(root)).toEqual([status, owner]);
  root.properties = [
    { ...status, key: "State", options: [...status.options, "Later"] },
    owner,
  ];
  expect(fields(child)[0]).toEqual({ ...root.properties[0], value: "Done" });
  expect(fields(leaf)[0]).toEqual({ ...root.properties[0], value: "" });
  child.properties = writeNoteProperties(child, fields(child), [], status.id);
  expect(fields(child)[0].value).toBe("");
});
it("keeps the child's value on move, shadows matching names and drops unfilled inherited keys", () => {
  const { doc, child, fields } = tree();
  child.properties = [
    { ...owner, id: "local", key: "owner", value: "Ana" },
    { ...status, value: "Done" },
  ];
  expect(fields(child).map((p) => p.value)).toEqual(["Done", "Ana"]);
  const moved = applyCanvasCommands(doc, doc.revision, [
    { type: "move_note", id: child.id, parentId: null },
  ]);
  const detached = moved.notes.find((n) => n.id === child.id)!;
  expect(noteProperties(moved.notes, detached).fields).toEqual(
    child.properties,
  );
  expect(noteProperties(moved.notes, detached).inherited.size).toBe(0);
});
it("syncs only the edited note and preserves property definitions across JSON and sync", () => {
  const { doc, child } = tree();
  const base = documentToSync(doc).map((r) => ({
    ...r,
    version: 1,
    deleted: false,
    updatedAt: "",
  }));
  const after = applyCanvasCommands(doc, doc.revision, [
    {
      type: "set_note_properties",
      id: child.id,
      properties: [{ ...owner, value: "Ana" }],
    },
  ]);
  expect(
    syncMutations(documentToSync(after), base).map((r) => [r.kind, r.id]),
  ).toEqual([["note", child.id]]);
  const remote = documentFromSync(
    documentToSync(parseCanvasDocument(JSON.stringify(after))),
    3,
  )!;
  expect(noteProperties(remote.notes, remote.notes[1]).fields).toEqual([
    { ...status, value: "" },
    { ...owner, value: "Ana" },
  ]);
  expect(
    applyCanvasCommands(after, after.revision, [
      { type: "set_note_properties", id: child.id, properties: [] },
    ]).notes,
  ).toEqual(doc.notes);
  expect(doc.blocks).toEqual(after.blocks);
});
it.each([
  [{ ...owner, key: " " }],
  [owner, { ...owner, id: "other", key: " OWNER " }],
  [owner, { ...status, id: owner.id }],
  [{ ...status, options: ["One", "One"] }],
  [{ ...status, value: "Other" }],
  [{ ...owner, type: "html" }],
])("rejects invalid property definitions %j", (...properties) => {
  const { doc, root } = tree();
  Object.assign(root, { properties });
  expect(() => parseCanvasDocument(doc)).toThrow();
});

it("preserves prior selections without offering them to the next generation", () => {
  const { root, child, leaf, fields } = tree();
  child.properties = [{ ...status, value: "Done" }];
  root.properties = [
    { ...status, key: "Phase", options: ["In Progress", "Paused"] },
  ];
  expect(fields(child)[0]).toMatchObject({
    key: "Phase",
    value: "Done",
    options: ["In Progress", "Paused"],
  });
  child.properties = writeNoteProperties(child, fields(child), [
    { ...owner, key: "Status", value: "new" },
  ]);
  expect(child.properties.map((p) => [p.key, p.value])).toEqual([
    ["Phase", "Done"],
    ["Status", "new"],
  ]);
  expect(fields(leaf)[0]).toMatchObject({
    key: "Phase",
    value: "",
    options: ["In Progress", "Paused"],
  });
});
it("keeps both child values accessible if a parent renames a field into a local key", () => {
  const { root, child, fields } = tree();
  child.properties = [
    { ...status, value: "Done" },
    { ...owner, id: "other", key: "Phase", value: "mine" },
  ];
  root.properties = [{ ...status, key: "Phase" }];
  expect(fields(child)).toEqual(child.properties);
});

it("tracks renamed, recolored options through a legacy child and sync", () => {
  const { root, child, doc } = tree();
  child.properties = [{ ...status, value: "Done" }];
  const updated: NoteProperty = {
    ...status,
    options: ["Published", "In Progress"],
    optionMeta: [
      { id: "legacy:Done", tone: 8 },
      { id: "legacy:In Progress", tone: 1 },
    ],
  };
  root.properties = [updated];
  const synced = documentFromSync(
    documentToSync(parseCanvasDocument(JSON.stringify(doc))),
    3,
  )!;
  const row = synced.notes.find((n) => n.id === child.id)!;
  const { fields } = noteProperties(synced.notes, row);
  expect(fields).toEqual([{ ...updated, value: "Published" }]);
  expect(writeNoteProperties(row, fields, [])).toEqual(fields);
  expect(child.properties[0].value).toBe("Done");
  for (const optionMeta of [
    [],
    [
      { id: "one", tone: 0 },
      { id: "one", tone: 1 },
    ],
    [
      { id: "one", tone: 11 },
      { id: "two", tone: 2 },
    ],
  ]) {
    root.properties = [{ ...updated, optionMeta }];
    expect(() => parseCanvasDocument(doc)).toThrow();
  }
});
