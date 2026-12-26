import { Fragment, Schema, Slice, type Node as PMNode } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";

export function validRecordLink(href: string) {
  return (
    /^https?:\/\//i.test(href) && !/[\s<>]/.test(href) && URL.canParse(href)
  );
}

// Only links are markup in a record. Keep unrelated punctuation, whitespace
// and literal Markdown intact across edits, including parentheses in URLs.
export function recordParts(value: string) {
  const parts: { text: string; href?: string }[] = [];
  if (!value.includes("]("))
    return value ? [{ text: value, href: undefined }] : parts;
  let from = 0;
  const start = /\[((?:[^\[\]\\\n]|\\.)+)\]\(https?:\/\//gi;
  for (let m; (m = start.exec(value));) {
    const urlStart = m.index + m[1].length + 3;
    let end = start.lastIndex,
      depth = 1;
    for (; end < value.length; end++) {
      if (/\s/.test(value[end])) break;
      if (value[end] === "(") depth++;
      if (value[end] === ")" && --depth === 0) break;
    }
    const href = value.slice(urlStart, end);
    if (depth || !validRecordLink(href)) continue;
    if (from < m.index) parts.push({ text: value.slice(from, m.index) });
    parts.push({ text: m[1].replace(/\\([\[\]\\])/g, "$1"), href });
    start.lastIndex = from = end + 1;
  }
  if (from < value.length) parts.push({ text: value.slice(from) });
  return parts;
}

export const recordSchema = new Schema({
  nodes: {
    doc: { content: "paragraph" },
    paragraph: {
      content: "(text | break)*",
      parseDOM: [{ tag: "p" }],
      toDOM: () => ["p", 0],
    },
    text: { inline: true },
    break: {
      inline: true,
      selectable: false,
      parseDOM: [{ tag: "br" }],
      toDOM: () => ["br"],
    },
  },
  marks: {
    link: {
      attrs: { href: {}, index: { default: null } },
      inclusive: false,
      parseDOM: [
        {
          tag: "a[href]",
          getAttrs: (el) => {
            const href = el.getAttribute("href")!;
            return validRecordLink(href) ? { href } : false;
          },
        },
      ],
      toDOM: (mark) => [
        "a",
        { href: mark.attrs.href, target: "_blank", rel: "noreferrer" },
        0,
      ],
    },
  },
});

export function recordSlice(value: string) {
  const nodes: PMNode[] = [];
  for (const [index, { text, href }] of recordParts(value).entries()) {
    if (href) {
      nodes.push(
        recordSchema.text(text, [recordSchema.mark("link", { href, index })]),
      );
      continue;
    }
    text.split("\n").forEach((line, i) => {
      if (i) nodes.push(recordSchema.node("break"));
      if (line) nodes.push(recordSchema.text(line));
    });
  }
  return new Slice(Fragment.from(nodes), 0, 0);
}

export function recordDoc(value: string) {
  return recordSchema.node("doc", null, [
    recordSchema.node("paragraph", null, recordSlice(value).content),
  ]);
}

// Unmatched parentheses would close the Markdown link early.
function markdownAddress(href: string) {
  let balance = 0;
  for (const c of href) {
    if (c === "(") balance++;
    if (c === ")" && --balance < 0) break;
  }
  return balance ? href.replaceAll("(", "%28").replaceAll(")", "%29") : href;
}

export function recordSource(doc: PMNode) {
  let source = "";
  doc.firstChild!.forEach((node) => {
    if (!node.isText) {
      source += "\n";
      return;
    }
    const href = node.marks[0]?.attrs.href;
    source += href
      ? "[" +
        node.text!.replace(/[\\\[\]]/g, "\\$&") +
        "](" +
        markdownAddress(href) +
        ")"
      : node.text!;
  });
  return source;
}

export function recordLinkRange(state: EditorState, pos?: number) {
  const { from, to } = state.selection;
  const cursor = state.doc.resolve(pos ?? from);
  const node = cursor.nodeAfter?.marks.length
    ? cursor.nodeAfter
    : cursor.nodeBefore;
  const href = node?.marks[0]?.attrs.href;
  if (href) {
    const index = cursor.index() - (cursor.nodeAfter?.marks.length ? 0 : 1);
    const at = cursor.posAtIndex(index);
    const text = cursor.parent.child(index).text!;
    if (
      pos !== undefined ||
      from === to ||
      (from === at && to === at + text.length)
    )
      return { from: at, to: at + text.length, text, href: String(href) };
  }
  return { from, to, text: state.doc.textBetween(from, to, "", " "), href: "" };
}
