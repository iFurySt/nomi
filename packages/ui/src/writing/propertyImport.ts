import {
  newCanvasId,
  propertyKey,
  isSystemFormat,
  validScalar,
  propertyValues,
  withPropertyValues,
  writeNoteProperties,
  type CanvasCommand,
  type CanvasDocument,
  type CanvasNote,
  type NoteProperty,
} from "@nomi/core";

// Only called for an explicit preview. Never infer a schema when opening a note.
export function propertyImport(
  doc: CanvasDocument,
  note: CanvasNote,
  fields: NoteProperty[],
) {
  const byKey = new Map(fields.map((p) => [propertyKey(p.key), p]));
  const seen = new Set<string>();
  const properties: NoteProperty[] = [];
  const commands: CanvasCommand[] = [];
  let consumed = 0;
  for (const id of note.blocks) {
    const block = doc.blocks.find((b) => b.id === id);
    if (block?.type !== "markdown" || block.collection) break;
    let offset = 0;
    for (const line of block.source.matchAll(/[^\n]+\n?|\n/g)) {
      const text = line[0].trim();
      if (text) {
        const match = /^([^:：]{1,200})(?:：\s*|:\s+|:$)(.*)$/.exec(text);
        if (!match || /^(?:[-#>*+] |```|https?$)/i.test(match[1])) break;
        const key = match[1].replace(/^\*\*(.+)\*\*$/, "$1").trim();
        const name = propertyKey(key);
        const value = match[2].trim();
        const existing = byKey.get(name);
        if (
          !name ||
          seen.has(name) ||
          value.length > 10000 ||
          propertyValues(existing).length ||
          (existing?.type === "text" &&
            existing.format &&
            (isSystemFormat(existing.format) ||
              !validScalar(existing.format, value))) ||
          (existing &&
            existing.type !== "text" &&
            value &&
            !existing.options.includes(value))
        )
          return;
        seen.add(name);
        properties.push(
          existing
            ? withPropertyValues(existing, value ? [value] : [])
            : { id: newCanvasId("property"), key, type: "text", value },
        );
      }
      offset += line[0].length;
    }
    if (offset === block.source.length && consumed + 1 < note.blocks.length) {
      consumed++;
      continue;
    }
    if (offset) {
      // A partially consumed block may also appear on the canvas or another page.
      if (
        doc.notes.some((n) => n.id !== note.id && n.blocks.includes(id)) ||
        doc.board.placements.some((p) => p.content === id)
      )
        return;
      commands.push({
        type: "set_markdown",
        id,
        source: block.source.slice(offset),
      });
    }
    break;
  }
  if (!properties.length) return;
  if (consumed)
    commands.push({
      type: "set_note_blocks",
      id: note.id,
      blocks: note.blocks.slice(consumed),
    });
  commands.push({
    type: "set_note_properties",
    id: note.id,
    properties: writeNoteProperties(note, fields, properties),
  });
  return { properties, commands };
}
