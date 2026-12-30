import { Extension, type Editor, type JSONContent } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import type { MathAlignment } from "./mathSource";

export type Direction = MathAlignment;
export const marker = (direction: Direction) =>
  direction === "left" ? "" : `[](#nomi-align/${direction})`;

// The transient token is consumed after splitting Markdown's multi-line
// paragraphs. The editor document only stores a block attribute.
export const ParagraphAlignment = Extension.create({
  name: "paragraphAlignment",
  addGlobalAttributes() {
    return ["paragraph", "heading"].map((type) => ({
      types: [type],
      attributes: {
        textAlign: {
          default: null,
          keepOnSplit: type === "paragraph",
          parseHTML: (el: HTMLElement) =>
            /^(center|right)$/.test(el.style.textAlign)
              ? el.style.textAlign
              : null,
          renderHTML: ({ textAlign }) =>
            textAlign === "center" || textAlign === "right"
              ? { style: "text-align:" + textAlign }
              : {},
        },
      },
    }));
  },
  markdownTokenizer: {
    name: "paragraphAlignment",
    level: "inline",
    start: (src) => src.indexOf("[](#nomi-align/"),
    tokenize(src) {
      const raw = /^\[\]\(#nomi-align\/(center|right)\)/.exec(src)?.[0];
      if (raw) return { type: "paragraphAlignment", raw };
    },
  },
  parseMarkdown: (token) => ({
    type: "paragraphAlignment",
    attrs: { raw: token.raw },
  }),
});

export function consumeAlignment(node: JSONContent, allowed = true) {
  const first = node.content?.[0];
  if (
    allowed &&
    first?.type === "paragraphAlignment" &&
    (node.type === "paragraph" || node.type === "heading")
  ) {
    node.attrs = {
      ...node.attrs,
      textAlign: first.attrs?.raw === marker("center") ? "center" : "right",
    };
    node.content!.shift();
  }
  for (const child of node.content ?? []) {
    if (child.type === "paragraphAlignment") {
      child.type = "text";
      child.text = child.attrs!.raw;
      delete child.attrs;
    } else
      consumeAlignment(
        child,
        allowed && (node.type === "doc" || node.type === "blockquote"),
      );
  }
}

type Range = { from: number; to: number };
export function alignmentFor(doc: Node, { from, to }: Range) {
  const rows: { node: Node; pos: number }[] = [];
  let valid = true;
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === "blockquote") return;
    if (node.type.name !== "heading" && node.type.name !== "paragraph")
      valid = false;
    else if (from === to || (pos + 1 < to && pos + node.nodeSize - 1 >= from))
      rows.push({ node, pos });
    return false;
  });
  if (!valid || !rows.length) return;
  const values = new Set<Direction>(
    rows.map(({ node }) => node.attrs.textAlign || "left"),
  );
  return { rows, value: values.size === 1 ? [...values][0] : undefined };
}

export function alignParagraphs(
  editor: Editor,
  range: Range,
  value: Direction,
) {
  if (editor.isDestroyed || !editor.isEditable || editor.view.composing) return;
  const { doc, tr } = editor.state;
  if (range.to > doc.content.size) return;
  const target = alignmentFor(doc, range);
  if (!target) return;
  for (const { node, pos } of target.rows)
    tr.setNodeMarkup(pos, undefined, {
      ...node.attrs,
      textAlign: value === "left" ? null : value,
    });
  editor.view.dispatch(
    tr.setSelection(
      TextSelection.between(
        tr.doc.resolve(range.from),
        tr.doc.resolve(range.to),
      ),
    ),
  );
  editor.view.focus();
}
