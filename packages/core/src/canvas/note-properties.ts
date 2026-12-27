import { isSystemFormat, type ColumnFormat } from "./column-format";
import type { CanvasNote } from "./document";
import { noteAncestors } from "./note-tree";

export function propertyTone(value: string, index: number) {
  switch (value.trim().toLowerCase()) {
    case "draft":
    case "草稿":
    case "待办":
      return 0;
    case "in progress":
    case "进行中":
      return 1;
    case "done":
    case "完成":
    case "已完成":
      return 2;
    case "cancelled":
    case "canceled":
    case "已取消":
      return 3;
    case "published":
    case "已发布":
    case "发布":
      return 4;
    default:
      return Math.max(0, index) % 5;
  }
}

// Older snapshots only carry labels. Give those choices a deterministic ID
// on first edit so existing child selections can follow a parent rename.
export type OptionMeta = { id: string; tone: number };
export function optionDetails(options: string[], meta?: OptionMeta[]) {
  return options.map((name, i) => ({
    name,
    ...(meta?.[i] ?? { id: "legacy:" + name, tone: propertyTone(name, i) }),
  }));
}

export type NoteProperty = { id: string; key: string } & (
  | { type: "text"; value: string; format?: ColumnFormat }
  | {
      type: "select";
      options: string[];
      optionMeta?: OptionMeta[];
      value: string;
    }
  | {
      type: "multi";
      options: string[];
      optionMeta?: OptionMeta[];
      value: string[];
    }
);

export function propertyFormat(field?: NoteProperty) {
  return field?.type === "text" ? field.format : undefined;
}

// Keep source values separate from computed cells, including historical imports.
export function resolvedProperty(
  field: NoteProperty,
  note: CanvasNote,
): NoteProperty {
  if (field.type === "text") {
    if (field.format === "created")
      return { ...field, value: field.value || note.createdAt || "" };
    if (field.format === "edited")
      return {
        ...field,
        value: note.editedAt || field.value || note.createdAt || "",
      };
  }
  return field;
}

export function propertyValues(field?: NoteProperty): string[] {
  if (!field) return [];
  return field.type === "multi"
    ? field.value
    : field.value
      ? [field.value]
      : [];
}

export function withPropertyValues(
  field: NoteProperty,
  values: string[],
): NoteProperty {
  return field.type === "multi"
    ? { ...field, value: values }
    : { ...field, value: values[0] ?? "" };
}

export const propertyKey = (key: string) =>
  key.trim().normalize().toLowerCase();

/**
 * Only definitions cross a parent boundary. Filled inherited properties carry
 * their own snapshot so a move or removal never discards a child's data.
 */
export function noteProperties(
  notes: CanvasNote[],
  note: CanvasNote,
  parentFields?: NoteProperty[],
) {
  const fields = new Map<string, NoteProperty>();
  const names = new Map<string, string>();
  const inherited = new Set<string>();
  const ancestors = parentFields
    ? [{ properties: parentFields }]
    : noteAncestors(notes, note.id);
  for (const owner of [...ancestors, note]) {
    const localFields = owner.properties ?? [];
    // A parent rename must not hide a separately filled field on this page.
    const localNames = new Set(localFields.map((p) => propertyKey(p.key)));
    for (const local of localFields) {
      const parent = fields.get(local.id);
      const conflict =
        parent &&
        propertyKey(parent.key) !== propertyKey(local.key) &&
        localNames.has(propertyKey(parent.key));
      if (conflict) {
        names.delete(propertyKey(parent.key));
        inherited.delete(local.id);
      }
      const definition = parent && !conflict ? parent : local;
      const name = propertyKey(definition.key);
      const shadowed = names.get(name);
      // Imported rows can use a different property id for the same column.
      // Honour an explicit column format without rewriting those ids or values.
      const matched =
        shadowed && shadowed !== local.id ? fields.get(shadowed) : undefined;
      const mapped =
        matched?.type === "text" && matched.format && local.type === "text";
      if (matched) fields.delete(matched.id);
      names.set(name, local.id);
      if (owner !== note || mapped) inherited.add(local.id);
      let values = owner === note ? propertyValues(local) : [];
      if (
        values.length &&
        definition !== local &&
        definition.type !== "text" &&
        definition.optionMeta &&
        local.type !== "text"
      ) {
        const labels = new Map(
          definition.optionMeta.map((m, i) => [m.id, definition.options[i]]),
        );
        const ids = new Map(
          local.options.map((v, i) => [
            v,
            local.optionMeta?.[i]?.id ?? "legacy:" + v,
          ]),
        );
        values = [...new Set(values.map((v) => labels.get(ids.get(v)!) ?? v))];
      }
      // Preserve already filled multi-selects if an ancestor changes type.
      fields.set(
        local.id,
        values.length > 1 && definition.type !== "multi"
          ? local
          : withPropertyValues(
              mapped ? { ...local, format: matched.format } : definition,
              values,
            ),
      );
    }
  }
  return { fields: [...fields.values()], inherited };
}

/** Keep a retired choice readable without offering it to other descendants. */
export function propertySnapshot(field: NoteProperty): NoteProperty {
  if (field.type !== "text") {
    const retired = propertyValues(field).filter(
      (v) => !field.options.includes(v),
    );
    if (retired.length)
      return {
        ...field,
        options: [...field.options, ...retired],
        ...(field.optionMeta && {
          optionMeta: [
            ...field.optionMeta,
            ...retired.map((v) => ({
              id: "retired:" + v,
              tone: propertyTone(v, -1),
            })),
          ],
        }),
      };
  }
  return field;
}

/** Refresh renamed keys on the next local edit. Never copy unfilled inherited rows. */
export function writeNoteProperties(
  note: CanvasNote,
  fields: NoteProperty[],
  changes: NoteProperty[],
  remove?: string,
) {
  const current = new Map(fields.map((p) => [p.id, p]));
  const local = new Map(
    (note.properties ?? []).map((p) => [
      p.id,
      // Editing a sibling field must not freeze a temporary format on an
      // imported value or copy a computed timestamp into the snapshot.
      isSystemFormat(propertyFormat(current.get(p.id)))
        ? p
        : propertySnapshot(current.get(p.id) ?? p),
    ]),
  );
  for (const field of changes) {
    if (
      isSystemFormat(propertyFormat(field)) &&
      field.value !==
        (note.properties?.find((p) => p.id === field.id)?.value ?? "")
    )
      throw Error("READ_ONLY: Note times are computed.");
    local.set(field.id, propertySnapshot(field));
  }
  if (remove) local.delete(remove);
  return [...local.values()];
}
