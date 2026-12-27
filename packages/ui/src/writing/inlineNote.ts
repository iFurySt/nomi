import { Node } from "@tiptap/core";
import type { CanvasBlock } from "@nomi/core";

export type ReferenceBlock = Extract<CanvasBlock, { type: "note-reference" }>;

// Keep the label readable in Markdown-only readers. Only the exact local
// fragment created here can become a reference; never open a URL for it.
const id = "([a-zA-Z][\\w.-]{0,95})";
const pattern = new RegExp(
  "^\\[([^\\[\\]\\r\\n]{0,2400})\\]\\(#nomi-note/" +
    id +
    "/" +
    id +
    "/" +
    id +
    "\\)",
);
export function referenceMarkdown(block: ReferenceBlock) {
  const title = block.title.replace(
    /[&[\]\\<>$!|\n\r]/g,
    (ch) => "&#" + ch.charCodeAt(0) + ";",
  );
  return `[${title}](#nomi-note/${block.documentId}/${block.noteId}/${block.id})`;
}

export const InlineNote = Node.create({
  name: "inlineNote",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { documentId: {}, noteId: {}, id: {}, title: {} };
  },
  renderText: ({ node }) => node.attrs.title,
  renderHTML: ({ node }) => [
    "span",
    { "data-nomi-reference": referenceMarkdown(node.attrs as ReferenceBlock) },
    node.attrs.title,
  ],
  parseHTML: () => [
    {
      tag: "span[data-nomi-reference]",
      getAttrs: (el) =>
        referenceAttrs(el.getAttribute("data-nomi-reference")!) ?? false,
    },
  ],
  markdownTokenizer: {
    name: "inlineNote",
    level: "inline",
    start: (src) => src.indexOf("["),
    tokenize(src) {
      const match = src.match(pattern);
      if (match) return { type: "inlineNote", raw: match[0] };
    },
  },
  parseMarkdown: (token) => ({
    type: "inlineNote",
    attrs: referenceAttrs(token.raw ?? ""),
  }),
  renderMarkdown: (node) => referenceMarkdown(node.attrs as ReferenceBlock),
});

export function referenceAttrs(source: string) {
  const match = source.match(pattern);
  if (!match || match[0] !== source) return;
  const [, label, documentId, noteId, id] = match;
  return {
    documentId,
    noteId,
    id,
    title: label.replace(/&#(\d{1,3});/g, (_, code) =>
      String.fromCharCode(Number(code)),
    ),
  };
}
