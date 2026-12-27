import { Plugin, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import Heading from "@tiptap/extension-heading";

// An empty heading is still a heading. StarterKit serializes it as an empty
// string, losing the selected block type on shared undo/redo or reopening.
export const WritingHeading = Heading.extend({
  // Only inspect the caret's parent. Decorations never enter Markdown or history.
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          decorations({ doc, selection }) {
            if (!(selection instanceof TextSelection) || !selection.empty)
              return null;
            const { $from } = selection;
            const node = $from.parent;
            if (node.type.name !== "heading" || node.content.size) return null;
            return DecorationSet.create(doc, [
              Decoration.node($from.before(), $from.after(), {
                "data-heading-hint": `H${node.attrs.level}`,
              }),
            ]);
          },
        },
      }),
    ];
  },
  renderMarkdown: (node, helpers) =>
    `${"#".repeat(Number(node.attrs?.level) || 1)} ${helpers.renderChildren(node.content ?? [])}`,
});
