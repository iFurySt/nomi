import type { CanvasDocument, CanvasNote } from "./document";

export function isNoteTime(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length === 24 &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value
  );
}

// Local structural edits only. Import, sync, restore and Undo preserve their
// snapshots. The incremental typing path updates owners in MarkdownEdits.
export function stampNoteEdits(
  before: CanvasDocument,
  after: CanvasDocument,
  now = new Date().toISOString(),
) {
  const notes = new Map(before.notes.map((n) => [n.id, n]));
  const blocks = new Map(before.blocks.map((b) => [b.id, b]));
  const changed = new Set<string>();
  for (const block of after.blocks) {
    const old = blocks.get(block.id);
    if (old !== block && JSON.stringify(old) !== JSON.stringify(block))
      changed.add(block.id);
  }
  return {
    ...after,
    notes: after.notes.map((note) => {
      const old = notes.get(note.id);
      if (!old) return { ...note, createdAt: now, editedAt: now };
      if (
        note.blocks.some((id) => changed.has(id)) ||
        (old !== note && JSON.stringify(old) !== JSON.stringify(note))
      )
        return { ...note, editedAt: now };
      return note;
    }),
  };
}

export function markBlockOwners(
  notes: CanvasNote[],
  times: Map<string, string>,
) {
  if (!times.size) return notes;
  return notes.map((note) => {
    let latest = note.editedAt ?? "";
    for (const id of note.blocks) {
      const time = times.get(id);
      if (time && time > latest) latest = time;
    }
    return latest && latest !== note.editedAt
      ? { ...note, editedAt: latest }
      : note;
  });
}
