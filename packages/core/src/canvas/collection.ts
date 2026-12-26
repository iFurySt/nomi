import { recordSource, type RecordEntry } from "./collection-records";
import { isSystemFormat, scalarOrder, validScalar } from "./column-format";
import type { CanvasBlock, CanvasNote } from "./document";
import {
  noteProperties,
  propertyKey,
  propertyFormat,
  resolvedProperty,
  propertyValues,
  withPropertyValues,
  type NoteProperty,
} from "./note-properties";

export type CollectionView = {
  id: string;
  name?: string;
  layout: "list" | "table" | "board";
  group?: string;
  sort?: { field: string; descending: boolean };
  filter?: { field: string; value: string };
  hidden?: string[];
};
export type CollectionSettings = {
  name?: string;
  views: CollectionView[];
  active: string;
};

export function defaultCollection(
  layout: CollectionView["layout"] = "list",
): CollectionSettings {
  return { active: layout, views: [{ id: layout, layout }] };
}

// Only claim empty sources or our exact table projection. Keep external edits visible.
export function isCollectionBlock(block?: CanvasBlock): block is Extract<
  CanvasBlock,
  { type: "markdown" }
> & {
  collection: CollectionSettings;
} {
  return (
    block?.type === "markdown" &&
    !!block.collection &&
    (!block.source ||
      (!!block.records && block.source === recordSource(block.records)))
  );
}

export type CollectionRow = {
  record?: RecordEntry;
  note: CanvasNote;
  fields: NoteProperty[];
  cells: Map<string, NoteProperty>;
  children: number;
};
export function collectionRows(
  notes: CanvasNote[],
  parent: CanvasNote,
  definitions: NoteProperty[],
) {
  const counts = new Map<string, number>();
  for (const n of notes)
    if (n.parentId) counts.set(n.parentId, (counts.get(n.parentId) ?? 0) + 1);
  const rows: CollectionRow[] = [];
  for (const note of notes) {
    if (note.parentId !== parent.id) continue;
    const { fields } = noteProperties(notes, note, definitions);
    const names = new Map(fields.map((f) => [propertyKey(f.key), f]));
    const cells = new Map<string, NoteProperty>();
    for (const column of definitions) {
      const f = names.get(propertyKey(column.key));
      if (f) cells.set(column.id, resolvedProperty(f, note));
    }
    rows.push({ note, fields, cells, children: counts.get(note.id) ?? 0 });
  }
  return rows;
}

export function projectCollection(
  rows: CollectionRow[],
  definitions: NoteProperty[],
  view: CollectionView,
) {
  const get = (id?: string) => definitions.find((f) => f.id === id);
  const filter = get(view.filter?.field);
  const groupable = definitions.filter(
    (f) => !isSystemFormat(propertyFormat(f)),
  );
  const group =
    view.layout === "board"
      ? (groupable.find((f) => f.id === view.group) ??
        definitions.find((f) => f.type === "select") ??
        definitions.find((f) => f.type === "multi") ??
        groupable[0])
      : undefined;
  const sort =
    view.sort?.field === "$title" || get(view.sort?.field)
      ? view.sort
      : undefined;
  const visible = rows.filter((row) => {
    if (!filter || !view.filter) return true;
    const values = propertyValues(row.cells.get(filter.id));
    const query = view.filter.value;
    if (!query) return !values.length;
    const format = propertyFormat(filter);
    if (format && !isSystemFormat(format))
      return values.some(
        (v) =>
          v === query || scalarOrder(format, v) === scalarOrder(format, query),
      );
    return filter.type === "text"
      ? values.some((v) => v.toLowerCase().includes(query.toLowerCase()))
      : values.includes(query);
  });
  if (sort) {
    const collator = new Intl.Collator(undefined, {
      numeric: true,
      sensitivity: "base",
    });
    const key = (row: CollectionRow) =>
      sort.field === "$title"
        ? row.note.title
        : propertyValues(row.cells.get(sort.field)).join(", ");
    const format = propertyFormat(get(sort.field));
    const ordered = new Map(
      visible.map((row) => [row, format ? scalarOrder(format, key(row)) : NaN]),
    );
    visible.sort((a, b) => {
      const x = ordered.get(a)!,
        y = ordered.get(b)!;
      if (Number.isNaN(x) !== Number.isNaN(y)) return Number.isNaN(x) ? 1 : -1;
      return (
        (Number.isNaN(x) ? collator.compare(key(a), key(b)) : x - y) *
        (sort.descending ? -1 : 1)
      );
    });
  }
  const columns = new Map<string, CollectionRow[]>();
  if (group) {
    if (group.type !== "text")
      for (const name of group.options) columns.set(name, []);
    const unassigned: CollectionRow[] = [];
    for (const row of visible) {
      const values = propertyValues(row.cells.get(group.id));
      if (!values.length) unassigned.push(row);
      for (const name of values) {
        if (!columns.has(name)) columns.set(name, []);
        columns.get(name)!.push(row);
      }
    }
    if (unassigned.length || group.type === "text") columns.set("", unassigned);
  }
  return { visible, group, columns, filter, sort };
}

export function changeGroup(field: NoteProperty, from: string, to: string) {
  const format = propertyFormat(field);
  if (format && (isSystemFormat(format) || !validScalar(format, to))) return;
  if (field.type !== "text" && to && !field.options.includes(to)) return;
  const kept =
    field.type === "multi"
      ? field.value.filter((v) => v !== from && v !== to)
      : [];
  return withPropertyValues(field, to ? [...kept, to] : kept);
}
