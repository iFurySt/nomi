import { emptyDraft } from "./manuscriptLines";
import {
  newCanvasId,
  type CanvasCommand,
  type CanvasDocument,
  type CanvasNote,
  type NoteProperty,
} from "@nomi/core";
import type { CanvasDocumentData } from "../canvas/useCanvasDocument";
import { revealNoteBody } from "./reveal-note-body";

let pendingFocus: AbortController | undefined;

// New Note can reuse the open article, or mount Notes from another workspace.
// Keep focus out of the route so ordinary navigation never grabs the caret.
export function focusNewNoteBody(id: string) {
  pendingFocus?.abort();
  const request = new AbortController();
  pendingFocus = request;
  const route = "#/notes?note=" + encodeURIComponent(id);
  const selector = `.rich-writing .tiptap[contenteditable=true]`;
  const overlay = document.querySelector('[role="dialog"], [role="menu"]');
  let closing = !!overlay;
  const deadline = performance.now() + 2500;
  const cancel = () => request.abort();
  document.addEventListener("pointerdown", cancel, {
    capture: true,
    signal: request.signal,
  });
  function focus() {
    if (request.signal.aborted || location.hash !== route) return cancel();
    const body = revealNoteBody(id)?.querySelector<HTMLElement>(selector);
    if (!body || closing) {
      // Radix restores the launcher after the popup leaves the DOM. Allow
      // that close cycle to finish before placing the caret in the article.
      closing = !!overlay?.isConnected;
      if (performance.now() < deadline) requestAnimationFrame(focus);
      else cancel();
      return;
    }
    body.focus();
    cancel();
  }
  requestAnimationFrame(focus);
}

function isBlankDraft(doc: CanvasDocument, note: CanvasNote) {
  // Desktop stores the translated default title. Other clients may leave it empty.
  if (
    !["", "未命名文稿", "Untitled note"].includes(note.title.trim()) ||
    note.icon ||
    note.collection ||
    note.indexView ||
    note.properties?.length ||
    note.blocks.length > 1 ||
    doc.notes.some((child) => child.parentId === note.id)
  )
    return false;
  if (!note.blocks.length) return true;
  const block = doc.blocks.find((b) => b.id === note.blocks[0]);
  return (
    block?.type === "markdown" &&
    emptyDraft(block.source) &&
    !block.collection &&
    !doc.board.placements.some((p) => p.content === block.id) &&
    !doc.notes.some((n) => n !== note && n.blocks.includes(block.id))
  );
}

export function prependNoteCommands(
  note: CanvasNote,
  first?: CanvasNote,
): CanvasCommand[] {
  const commands: CanvasCommand[] = [{ type: "add_note", note }];
  if (first)
    commands.push({
      type: "move_note",
      id: note.id,
      parentId: note.parentId ?? null,
      before: first.id,
    });
  return commands;
}

export function createManuscript(
  data: Pick<CanvasDocumentData, "current" | "edit">,
  title: string,
  parentId?: string,
  properties?: NoteProperty[],
) {
  // A second click can arrive before React renders the previous edit.
  const doc = data.current.current;
  if (!doc) throw Error("画布尚未载入。");
  const first = doc.notes.find((n) => n.parentId === parentId);
  if (!properties?.length && first && isBlankDraft(doc, first)) return first.id;

  const block = {
    id: newCanvasId("text"),
    type: "markdown" as const,
    source: "",
  };
  const note = {
    id: newCanvasId("note"),
    title,
    blocks: [block.id],
    ...(properties?.length ? { properties } : {}),
    ...(parentId ? { parentId } : {}),
  };
  data.edit([
    { type: "add_block", block },
    ...prependNoteCommands(note, first),
  ]);
  return note.id;
}
