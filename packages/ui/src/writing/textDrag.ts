import type { Editor } from "@tiptap/core";
import { Selection, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import type { MouseEvent as ReactMouseEvent } from "react";

// Chromium maps the entire paragraph margin to one block boundary, even
// immediately above a glyph. Hit-test the nearer line at the original x.
function textPosition(view: EditorView, x: number, y: number, gapOnly = false) {
  const rect = view.dom.getBoundingClientRect();
  const doc = view.state.doc;
  if (y < rect.top) return Selection.atStart(doc).head;
  if (y >= rect.bottom) return Selection.atEnd(doc).head;
  const left = Math.max(rect.left + 1, Math.min(rect.right - 1, x));
  const hit = view.posAtCoords({ left, top: y });
  const fallback = gapOnly ? undefined : hit?.pos;
  if (!hit || hit.inside !== -1) return fallback;
  const { nodeBefore, nodeAfter } = doc.resolve(hit.pos);
  if (
    nodeBefore?.type.name !== "paragraph" ||
    nodeAfter?.type.name !== "paragraph"
  )
    return fallback;
  const prev = view.nodeDOM(hit.pos - nodeBefore.nodeSize);
  const next = view.nodeDOM(hit.pos);
  if (!(prev instanceof HTMLElement && next instanceof HTMLElement))
    return fallback;
  const bottom = prev.getBoundingClientRect().bottom;
  const top = next.getBoundingClientRect().top;
  if (y < bottom || y >= top) return fallback;
  return view.posAtCoords({
    left,
    top: y < (bottom + top) / 2 ? bottom - 1 : top + 1,
  })?.pos;
}

// Only used where the mouse didn't land on editable text. Keep a fixed
// anchor even if the pointer leaves the editor or the last move is coalesced.
export function startTextDrag(editor: Editor, event: ReactMouseEvent) {
  const view = editor.view;
  const doc = view.state.doc;
  const start = textPosition(
    view,
    event.clientX,
    event.clientY,
    event.target === view.dom,
  );
  if (start === undefined) return;
  event.preventDefault();
  const anchor = doc.resolve(
    event.shiftKey ? view.state.selection.anchor : start,
  );
  const select = (head: number) => {
    const selection = TextSelection.between(anchor, doc.resolve(head));
    if (!selection.eq(view.state.selection))
      view.dispatch(view.state.tr.setSelection(selection));
  };
  select(start);
  view.focus();
  const controller = new AbortController();
  const { signal } = controller;
  const stop = () => {
    controller.abort();
    editor.off("destroy", stop);
  };
  const move = (e: MouseEvent) => {
    if (doc !== view.state.doc || view.composing || !view.hasFocus())
      return stop();
    const head = textPosition(view, e.clientX, e.clientY);
    if (head !== undefined) select(head);
  };
  editor.on("destroy", stop);
  document.addEventListener(
    "mousemove",
    (e) => {
      if (e.buttons & 1) move(e);
      else stop();
    },
    { signal },
  );
  document.addEventListener(
    "mouseup",
    (e) => {
      move(e);
      stop();
    },
    { signal },
  );
  document.addEventListener("pointercancel", stop, { signal });
  window.addEventListener("blur", stop, { signal });
}
