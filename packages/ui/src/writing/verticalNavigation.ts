import { NodeSelection, Selection, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

export type VerticalDirection = "previous" | "next";
export type BoundaryDirection = VerticalDirection | "left";

export function verticalDirection(event: KeyboardEvent) {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.shiftKey ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey
  )
    return;
  if (event.key === "ArrowUp") return "previous";
  if (event.key === "ArrowDown") return "next";
}

// The start/end of the stored Markdown can be inside a folded chapter or
// list. Use the same visible endpoint when entering and leaving an editor.
function visibleEdge(view: EditorView, first: boolean) {
  const { doc } = view.state;
  const step = first ? 1 : -1;
  let pos = first ? 0 : doc.content.size;
  for (;;) {
    const edge = Selection.findFrom(doc.resolve(pos), step);
    if (!edge) return null;
    const { $from, $to } = edge;
    const start = edge instanceof NodeSelection ? edge.from : $from.before();
    const element = view.nodeDOM(start);
    if (!(element instanceof HTMLElement) || element.getClientRects().length)
      return edge;
    pos = first
      ? edge instanceof NodeSelection
        ? edge.to
        : $to.after()
      : start;
  }
}

export function atVerticalEdge(view: EditorView, direction: VerticalDirection) {
  const { selection } = view.state;
  const up = direction === "previous";
  if (selection instanceof NodeSelection && selection.node.isBlock)
    return !!visibleEdge(view, up)?.eq(selection);
  if (!(selection instanceof TextSelection) || !selection.empty) return false;
  const edge = visibleEdge(view, up);
  if (!(edge instanceof TextSelection)) return false;
  const { $from } = selection;
  if (!edge.$from.sameParent($from)) {
    // Any column can exit the outer table row. Inside a multi-paragraph
    // cell, let the table keep moving until its first/last paragraph.
    const row = $from.depth - 2;
    if (
      row < 1 ||
      $from.node(row).type.spec.tableRole !== "row" ||
      $from.sharedDepth(edge.from) !== row ||
      $from.index(-1) !== (up ? 0 : $from.node(-1).childCount - 1)
    )
      return false;
  }
  return view.endOfTextblock(up ? "up" : "down");
}

export function atTextStart(view: EditorView) {
  const { selection } = view.state;
  return (
    selection instanceof TextSelection &&
    selection.$cursor?.parentOffset === 0 &&
    visibleEdge(view, true)?.eq(selection)
  );
}

export function enterEditor(view: EditorView, direction: BoundaryDirection) {
  const edge = visibleEdge(view, direction === "next");
  if (!edge || (direction === "left" && !(edge instanceof TextSelection)))
    return false;
  view.dispatch(view.state.tr.setSelection(edge).scrollIntoView());
  view.focus();
  return true;
}
