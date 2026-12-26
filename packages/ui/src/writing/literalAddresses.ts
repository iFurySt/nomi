import { Extension, type JSONContent } from "@tiptap/core";

// A Markdown-only delimiter, never a ProseMirror mark or a stored document field.
// Otherwise removing a link whose label is itself a URL lasts only until reopen.
export const AddressEscape = Extension.create({
  name: "addressEscape",
  renderMarkdown: (node, helpers) => "\\" + helpers.renderChildren(node),
});

const delimiter =
  /(?<=https?):(?=\/\/)|(?<=www)\.(?=[\w-])|(?<=[\w.+-])@(?=[\w-]+\.[\w-])/gi;

// Work on the detached JSON produced for serialization. Leave actual links,
// code, formulas, and adjacent emphasis to their normal Markdown handlers.
export function escapeLiteralAddresses(doc: JSONContent): JSONContent {
  if (!doc.content || doc.type === "codeBlock") return doc;
  const content = doc.content;
  for (let i = content.length - 1; i >= 0; i--) {
    const child = content[i];
    if (child.content) escapeLiteralAddresses(child);
    if (
      child.type !== "text" ||
      !child.text ||
      !/[:.@]/.test(child.text) ||
      child.marks?.some((mark) => mark.type === "link" || mark.type === "code")
    )
      continue;
    let start = 0;
    const runs: JSONContent[] = [];
    for (const match of child.text.matchAll(delimiter)) {
      if (start < match.index)
        runs.push({ ...child, text: child.text.slice(start, match.index) });
      runs.push({
        ...child,
        text: match[0],
        marks: [...(child.marks ?? []), { type: AddressEscape.name }],
      });
      start = match.index + 1;
    }
    if (!start) continue;
    if (start < child.text.length)
      runs.push({ ...child, text: child.text.slice(start) });
    content.splice(i, 1, ...runs);
  }
  return doc;
}
