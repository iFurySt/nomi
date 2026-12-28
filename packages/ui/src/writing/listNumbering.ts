import { liftListItem } from "@tiptap/pm/schema-list";
import { TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

// An empty middle item becomes prose, but the items on either side still
// form one sequence. Keep the change in the same transaction as the lift.
export function handleListNumbering(view: EditorView, key: string) {
  const { state } = view;
  const { $from } = state.selection;
  if ($from.parent.type.name !== "paragraph" || $from.parentOffset)
    return false;
  if ($from.depth === 3) {
    const list = $from.node(1);
    const index = $from.index(1);
    if (
      list.type.name !== "orderedList" ||
      index === 0 ||
      index === list.childCount - 1 ||
      $from.node(2).childCount !== 1 ||
      (key === "Enter" && $from.parent.content.size)
    )
      return false;
    return liftListItem(state.schema.nodes.listItem)(state, (tr) => {
      tr.setNodeAttribute(
        tr.selection.$from.after(),
        "start",
        list.attrs.start + index,
      );
      view.dispatch(tr.scrollIntoView());
    });
  }
  // Without joining, inserting a new item above the old gap would leave
  // the second list's start stuck at the number saved during the split.
  if ($from.depth !== 1 || key !== "Backspace" || $from.parent.content.size)
    return false;
  const before = $from.before();
  const left = state.doc.resolve(before).nodeBefore;
  const right = state.doc.resolve($from.after()).nodeAfter;
  if (
    left?.type.name !== "orderedList" ||
    right?.type !== left.type ||
    right.attrs.type !== left.attrs.type ||
    right.attrs.start !== left.attrs.start + left.childCount
  )
    return false;
  const tr = state.tr.delete(before, $from.after()).join(before);
  tr.setSelection(TextSelection.near(tr.doc.resolve(before - 1), -1));
  view.dispatch(tr.scrollIntoView());
  return true;
}
