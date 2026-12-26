import type { CanvasCommand, CanvasNote } from "./document";
import type { CollectionRow } from "./collection";
import {
  noteProperties,
  propertyValues,
  resolvedProperty,
  propertySnapshot,
  propertyKey,
  type NoteProperty,
} from "./note-properties";

export type PlainRecord = Pick<
  CanvasNote,
  "id" | "title" | "properties" | "createdAt" | "editedAt"
>;
export type RecordEntry = PlainRecord | { id: string; noteId: string };
export type CollectionRecords = {
  titleKey?: string;
  fields: NoteProperty[];
  rows: RecordEntry[];
};

export function emptyRecords(): CollectionRecords {
  return { fields: [], rows: [] };
}

// A promoted row keeps its position and identity, but reads live note content.
// A missing target (e.g. in Trash) stays dormant until restored.
export function recordRows(
  notes: CanvasNote[],
  records: CollectionRecords,
): CollectionRow[] {
  const linked = new Map(notes.map((n) => [n.id, n]));
  const result: CollectionRow[] = [];
  for (const record of records.rows) {
    const note =
      "noteId" in record
        ? linked.get(record.noteId)
        : { ...record, blocks: [] };
    if (!note) continue;
    const { fields } = noteProperties([], note, records.fields);
    const byName = new Map(fields.map((f) => [propertyKey(f.key), f]));
    const cells = new Map<string, NoteProperty>();
    for (const col of records.fields) {
      const f = byName.get(propertyKey(col.key));
      if (f) cells.set(col.id, resolvedProperty(f, note));
    }
    result.push({ record, note, fields, cells, children: 0 });
  }
  return result;
}

// Portable projection for older readers. A changed projection is ordinary
// Markdown: never mask or overwrite edits made with a text-only client.
export function recordTable(records: CollectionRecords, notes?: CanvasNote[]) {
  const line = (values: string[]) =>
    "| " +
    values
      .map((v) =>
        v
          .replaceAll("\\", "\\\\")
          .replaceAll("|", "\\|")
          .replace(/\r?\n/g, "<br>"),
      )
      .join(" | ") +
    " |";
  const headers = [
    records.titleKey || "Name",
    ...records.fields.map((f) => f.key),
  ];
  const lines = [line(headers), line(headers.map(() => "---"))];
  const links = notes && new Map(notes.map((n) => [n.id, n]));
  for (const row of records.rows) {
    const item = "noteId" in row ? links?.get(row.noteId) : row;
    const cells = new Map(
      item?.properties?.map((p) => [p.id, propertyValues(p).join(", ")]),
    );
    lines.push(
      line([
        item?.title ?? ("noteId" in row ? "[[" + row.noteId + "]]" : ""),
        ...records.fields.map((f) => cells.get(f.id) ?? ""),
      ]),
    );
  }
  return lines.join("\n");
}

export function recordSource(records: CollectionRecords) {
  const table = recordTable(records);
  return table.length <= 200000 ? table : "";
}

// Only replace strings on an existing plain row. Creating a property or
// changing its type still goes through the structural edit path.
export type RecordTextChange = {
  type: "set_record_text";
  blockId: string;
  rowId: string;
  fieldId?: string;
  value: string;
  editedAt: string;
};
export function replaceRecordText(
  records: CollectionRecords,
  change: RecordTextChange,
) {
  const { rowId, fieldId, value, editedAt } = change;
  const index = records.rows.findIndex((r) => r.id === rowId);
  const row = records.rows[index];
  if (
    !row ||
    "noteId" in row ||
    typeof value !== "string" ||
    value.length > (fieldId ? 10000 : 200000)
  )
    throw Error("集合文本无效。");
  const next = { ...row, editedAt };
  if (fieldId === undefined) next.title = value;
  else {
    const properties = row.properties?.slice() ?? [];
    const pos = properties.findIndex((p) => p.id === fieldId);
    const field = properties[pos];
    if (!field || field.type !== "text" || field.format)
      throw Error("集合文本列不存在。");
    properties[pos] = { ...field, value };
    next.properties = properties;
  }
  const rows = records.rows.slice();
  rows[index] = next;
  return { ...records, rows };
}

export function promoteRecord(
  parentId: string,
  blockId: string,
  records: CollectionRecords,
  rowId: string,
  noteId: string,
  textId: string,
): CanvasCommand[] {
  const row = records.rows.find((r) => r.id === rowId);
  if (!row || "noteId" in row) throw Error("NOT_FOUND: Expected a plain row.");
  const first = row.title.trim().split(/\r?\n/, 1)[0].trim();
  const title =
    first.length <= 200
      ? first
      : first.slice(0, 199).replace(/[\uD800-\uDBFF]$/, "") + "…";
  const { fields } = noteProperties([], { ...row, blocks: [] }, records.fields);
  const note: CanvasNote = {
    id: noteId,
    parentId,
    title,
    blocks: [],
    properties: fields.map(propertySnapshot),
  };
  return [
    { type: "add_note", note },
    {
      type: "add_block",
      noteId,
      block: {
        type: "markdown",
        id: textId,
        source: title === row.title ? "" : row.title,
      },
    },
    {
      type: "set_records",
      id: parentId,
      blockId,
      records: {
        ...records,
        rows: records.rows.map((r) => (r === row ? { id: r.id, noteId } : r)),
      },
    },
  ];
}
