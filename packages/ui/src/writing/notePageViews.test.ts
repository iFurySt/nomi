import { expect, it } from "vitest";
import {
  applyCanvasCommands,
  createCanvasDocument,
  defaultCollection,
  emptyCanvasScene,
  type CanvasBlock,
  type CanvasNote,
} from "@nomi/core";
import { notePageViews, renameView } from "./notePageViews";

const t = (s: string) => s;
const note: CanvasNote = { id: "page", title: "Page", blocks: [] };
const list = (blocks: CanvasBlock[]) =>
  notePageViews(
    note,
    blocks.map((block) => ({ block })),
    t,
  );

it("lists only real views, in block order, and disambiguates unnamed or duplicated blocks", () => {
  expect(list([]).map((v) => v.kind)).toEqual(["document"]);
  const canvas = {
    type: "canvas" as const,
    id: "first",
    scene: { ...emptyCanvasScene("a"), title: "Map" },
  };
  const table = {
    type: "markdown" as const,
    source: "",
    id: "table",
    collection: defaultCollection(),
  };
  const blocks = [
    canvas,
    table,
    { ...table, id: "text", source: "Keep this text" },
    { ...canvas, id: "other" },
    { ...table, id: "later" },
  ];
  expect(list(blocks).map((v) => [v.id, v.name])).toEqual([
    ["", "Document"],
    ["first", "Map"],
    ["table", "Collection"],
    ["other", "Map 2"],
    ["later", "Collection 2"],
  ]);
  expect(canvas.scene.title).toBe("Map");
  expect(table.collection.name).toBeUndefined();
});

it("keeps the legacy collection accessible when its marker is replaced and names it independently", () => {
  const doc = createCanvasDocument();
  const parent = doc.notes[0];
  parent.indexView = "children";
  const changed = applyCanvasCommands(doc, doc.revision, [
    { type: "set_index_view", id: parent.id, target: null },
  ]);
  const view = notePageViews(changed.notes[0], [], t)[1];
  if (view?.kind !== "collection") throw Error("Missing children view");
  const renamed = applyCanvasCommands(changed, changed.revision, [
    renameView(changed.notes[0], view, "Projects"),
  ]);
  expect(renamed.notes[0].collection).toEqual({
    ...defaultCollection(),
    name: "Projects",
  });
  expect(renamed.notes[0].blocks).toEqual(parent.blocks);
});
