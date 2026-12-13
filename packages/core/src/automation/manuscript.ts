import { temperatureProgram } from "../interactive/index";
import {
  CANVAS_SHAPES,
  collectionRows,
  defaultCollection,
  emptyCanvasScene,
  isCollectionBlock,
  noteProperties,
  projectCollection,
  propertyKey,
  propertyValues,
  writeNoteProperties,
  type CanvasDocument,
  type CanvasNote,
  type NoteProperty,
} from "../canvas/index";
import type { Operation } from "./contract";

export function blockTemplates(documentId: string) {
  const shape = {
    type: "shape",
    shape: "rectangle",
    text: "Start",
    tone: "sage",
  };
  return {
    templates: {
      markdown: {
        type: "markdown",
        source:
          "# Heading\n\n**Bold** and $x^2$\n\n- [ ] Task\n\n| A | B |\n| --- | --- |\n| 1 | 2 |",
      },
      collection: {
        type: "markdown",
        source: "",
        collection: defaultCollection("table"),
      },
      "note-reference": {
        type: "note-reference",
        documentId,
        noteId: "replace.with.note.id",
        title: "Fallback title",
      },
      image: {
        type: "image",
        asset: "replace.with.image.asset.id",
        caption: "Caption",
        imageWidth: 75,
        imageAlign: "left",
      },
      file: { type: "file", asset: "replace.with.asset.id" },
      interactive: { type: "interactive", program: temperatureProgram },
      drawing: {
        type: "drawing",
        width: 400,
        height: 240,
        elements: [
          {
            id: "line",
            kind: "arrow",
            color: "#336699",
            width: 2,
            points: [
              { x: 30, y: 80 },
              { x: 210, y: 80 },
            ],
          },
        ],
      },
      canvas: {
        type: "canvas",
        scene: emptyCanvasScene("scene.example"),
        preview: { width: 100, height: 320 },
      },
      shape,
    },
    shapes: CANVAS_SHAPES,
    commands: [
      ...["start", "end"].map((id, i) => ({
        type: "add_block",
        block: { ...shape, id, text: id },
        placement: {
          id: "place." + id,
          content: id,
          x: i * 280,
          y: 0,
          width: 180,
          height: 100,
        },
      })),
      {
        type: "connect",
        connector: {
          id: "edge",
          from: { placement: "place.start", side: "e" },
          to: { placement: "place.end", side: "w" },
          routing: "straight",
          style: "solid",
          startArrow: false,
          endArrow: true,
          label: "",
        },
      },
    ],
  };
}

export function editProperty(
  notes: CanvasNote[],
  note: CanvasNote,
  op: Extract<Operation, { type: "set_note_property" }>,
) {
  const { fields, inherited } = noteProperties(notes, note);
  const { propertyId: id, definition, value, remove } = op;
  const current = fields.find((f) => f.id === id);
  if (remove) {
    if (
      definition ||
      value !== undefined ||
      !note.properties?.some((f) => f.id === id)
    )
      throw Error(
        "INVALID_PROPERTY: Remove an existing local field or value without a definition or value.",
      );
    return writeNoteProperties(note, fields, [], id);
  }
  if (!definition && value === undefined)
    throw Error("INVALID_PROPERTY: Supply a definition or value.");
  if (definition && inherited.has(id))
    throw Error("INHERITED_PROPERTY: Edit the definition on the parent note.");
  const field = definition ?? current;
  if (!field) throw Error("NOT_FOUND: New properties require a definition.");
  if (
    fields.some(
      (f) => f.id !== id && propertyKey(f.key) === propertyKey(field.key),
    )
  )
    throw Error("DUPLICATE_PROPERTY: A visible field already has that name.");
  const prior = propertyValues(current);
  const v =
    value ??
    (field.type === "multi"
      ? prior
      : prior.length > 1
        ? prior
        : (prior[0] ?? ""));
  let next: NoteProperty;
  if (field.type === "multi" && Array.isArray(v))
    next = { ...field, id, value: v };
  else if (field.type !== "multi" && typeof v === "string")
    next = { ...field, id, value: v };
  else
    throw Error(
      "INVALID_PROPERTY: Use an array for multi and a string for other fields.",
    );
  // propertySnapshot preserves retired options. Never let a new value manufacture an option.
  if (
    next.type !== "text" &&
    propertyValues(next).some(
      (v) => !next.options.includes(v) && (definition || !prior.includes(v)),
    )
  )
    throw Error("INVALID_PROPERTY: Value is outside the available options.");
  return writeNoteProperties(
    note,
    fields,
    [next],
    inherited.has(id) && !propertyValues(next).length ? id : undefined,
  );
}

export function collectionView(
  d: CanvasDocument,
  note: CanvasNote,
  blockId?: string,
  viewId?: string,
) {
  const inline =
    blockId && note.blocks.includes(blockId)
      ? d.blocks.find((b) => b.id === blockId)
      : undefined;
  if (blockId && !isCollectionBlock(inline))
    throw Error("NOT_FOUND: Inline collection does not exist in this note.");
  const settings = isCollectionBlock(inline)
    ? inline.collection
    : (note.collection ?? defaultCollection());
  const view = settings.views.find((v) => v.id === (viewId ?? settings.active));
  if (!view) throw Error("NOT_FOUND: Collection view does not exist.");
  const { fields } = noteProperties(d.notes, note);
  const { visible, group } = projectCollection(
    collectionRows(d.notes, note, fields),
    fields,
    view,
  );
  return { settings, view, fields, groupId: group?.id, visible };
}
