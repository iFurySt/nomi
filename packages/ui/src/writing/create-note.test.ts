import { describe, expect, it } from "vitest";
import {
  applyCanvasCommands,
  createCanvasDocument,
  defaultCollection,
  type CanvasCommand,
  type CanvasNote,
  type NoteProperty,
} from "@nomi/core";
import { createManuscript } from "./create-note";

const property: NoteProperty = {
  id: "status",
  key: "Status",
  type: "text",
  value: "Draft",
};

function library() {
  const current = { current: createCanvasDocument() };
  const edit = (commands: CanvasCommand[]) => {
    const doc = current.current;
    return (current.current = applyCanvasCommands(doc, doc.revision, commands));
  };
  const create = (parentId?: string, properties?: NoteProperty[]) =>
    createManuscript({ current, edit }, "未命名文稿", parentId, properties);
  return { current, edit, create };
}

describe("new manuscript", () => {
  it("prepends once per parent and reopens only the first blank sibling", () => {
    const { current, create, edit } = library();
    const before = current.current;
    const [a, b] = before.notes;
    const root = create();
    expect(create()).toBe(root);
    const first = create(a.id);
    const second = create(b.id);
    expect(create(a.id)).toBe(first);
    expect(create()).toBe(root);
    expect(current.current.revision).toBe(before.revision + 3);
    expect(current.current.blocks.length).toBe(before.blocks.length + 3);
    expect(
      current.current.notes.filter((n) => !n.parentId).map((n) => n.id),
    ).toEqual([root, a.id, b.id]);
    expect(second).not.toBe(first);

    edit([{ type: "move_note", id: root, parentId: null }]);
    const fresh = create();
    expect(fresh).not.toBe(root);
    expect(
      current.current.notes.filter((n) => !n.parentId).map((n) => n.id),
    ).toEqual([fresh, a.id, b.id, root]);
  });

  it("distinguishes inherited properties from values prefilled by a collection", () => {
    const { current, create } = library();
    const parent = create(undefined, [property]);
    const blank = create(parent);
    expect(create(parent, [])).toBe(blank);
    const card = create(parent, [property]);
    const fresh = create(parent);
    const children = current.current.notes.filter((n) => n.parentId === parent);
    expect(children.map((n) => n.id)).toEqual([fresh, card, blank]);
    expect(children[1].properties).toEqual([property]);
  });

  it("does not reuse a note with authored blank lines", () => {
    const { current, create, edit } = library();
    const id = create();
    edit([
      {
        type: "set_markdown",
        id: current.current.notes[0].blocks[0],
        source: "\n",
      },
    ]);
    expect(create()).not.toBe(id);
  });

  it("preserves untitled pages with text or children", () => {
    const { current, create, edit } = library();
    const id = create();
    const block = current.current.notes[0].blocks[0];
    edit([{ type: "set_markdown", id: block, source: "正文" }]);
    const parent = create();
    expect(parent).not.toBe(id);
    create(parent);
    expect(create()).not.toBe(parent);
    expect(current.current.blocks.find((b) => b.id === block)).toMatchObject({
      source: "正文",
    });
  });

  it.each<Partial<CanvasNote>>([
    { title: "Plan" },
    { icon: { type: "emoji", value: "🌲" } },
    { properties: [property] },
    { collection: defaultCollection() },
    { blocks: ["interactive.temperature"] },
  ])("keeps configured pages intact %o", (fields) => {
    const { current, create } = library();
    const id = create();
    Object.assign(current.current.notes[0], fields);
    expect(create()).not.toBe(id);
    expect(current.current.notes[1]).toMatchObject({ id, ...fields });
  });

  it("recognizes blank titles and translated defaults after switching language", () => {
    const { current, create } = library();
    const id = create();
    current.current.notes[0].title = "Untitled note";
    expect(create()).toBe(id);
    current.current.notes[0].title = "";
    current.current.notes[0].blocks = [];
    expect(create()).toBe(id);
  });
});
