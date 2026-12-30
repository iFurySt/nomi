import { consumeAlignment, marker } from "./paragraphAlignment";
import { emptyRows } from "./manuscriptLines";
import type { AnyExtension, JSONContent } from "@tiptap/core";
import { Markdown, MarkdownManager } from "@tiptap/markdown";
import { Lexer, Marked, type marked, type Token } from "marked";

// Marked attaches a single trailing newline to the preceding block, but can
// also put several in a space token. Count both before Tiptap groups them
// into pairs. Only inspect top-level boundaries, never code or list contents.
class ManuscriptLexer<P = string, R = string> extends Lexer<P, R> {
  override lex(source: string) {
    const tokens = super.lex(source);
    const result: Token[] = [];
    let previous: Token | undefined;
    let breaks = 0;
    function flush(next?: Token) {
      if (!breaks) return;
      const count = emptyRows(breaks, previous?.type, next?.type);
      for (let i = 0; i < count; i++)
        result.push({ type: "paragraph", raw: "", text: "", tokens: [] });
      breaks = 0;
    }
    for (const token of tokens) {
      if (token.type === "space") {
        breaks += token.raw.split("\n").length - 1;
        continue;
      }
      flush(token);
      const end = token.raw.indexOf("\n", token.raw.trimEnd().length);
      const raw = end < 0 ? token.raw : token.raw.slice(0, end);
      breaks = token.raw.slice(raw.length).split("\n").length - 1;
      result.push(raw === token.raw ? token : { ...token, raw });
      previous = token;
    }
    flush();
    return Object.assign(result, { links: tokens.links });
  }
}

// Split after inline parsing to keep marks and atoms on the correct side.
// An explicit Shift+Enter is a Markdown hardBreak and stays inside its row.
function proseRows(node: JSONContent): JSONContent[] {
  if (
    node.type !== "paragraph" ||
    !node.content?.some((child) => child.text?.includes("\n"))
  )
    return [node];
  const rows: JSONContent[][] = [[]];
  for (const child of node.content) {
    if (child.type !== "text" || !child.text?.includes("\n")) {
      rows[rows.length - 1].push(child);
      continue;
    }
    for (const [i, text] of child.text.split("\n").entries()) {
      if (i) rows.push([]);
      if (text) rows[rows.length - 1].push({ ...child, text });
    }
  }
  return rows.map((content) => ({ ...node, content }));
}

// Tiptap's ordered-list parser can return a childless listItem for "2. ".
// It paints a number but has no text position, and serializes without the
// marker. Match the paragraph created by Enter, including in nested lists.
function restoreEmptyListItems(node: JSONContent) {
  if (node.type === "listItem" && !node.content?.length) {
    node.content = [{ type: "paragraph", content: [] }];
    return;
  }
  // Bullet items use inline parsing, which leaves the empty paragraph
  // placeholder as literal text. Only unwrap it on the nested first row.
  if (node.type === "listItem") {
    for (const child of node.content ?? []) {
      if (child.type !== "bulletList") continue;
      const paragraph = child.content?.[0]?.content?.[0];
      const text = paragraph?.content?.[0];
      if (
        paragraph?.type === "paragraph" &&
        paragraph.content?.length === 1 &&
        text?.type === "text" &&
        text.text === "&nbsp;" &&
        !text.marks?.length
      )
        paragraph.content = [];
    }
  }
  node.content?.forEach(restoreEmptyListItems);
}

export class ManuscriptMarkdown extends MarkdownManager {
  constructor(extensions: AnyExtension[]) {
    // Tiptap types this option as the global marked function. An isolated
    // instance keeps the custom lexer and extension tokenizers editor-local.
    const parser = new Marked();
    parser.Lexer = ManuscriptLexer;
    super({ extensions, marked: parser as unknown as typeof marked });
  }

  override parse(source: string) {
    const doc = super.parse(source);
    restoreEmptyListItems(doc);
    doc.content = doc.content?.flatMap(proseRows);
    if (source.includes("[](#nomi-align/")) {
      const splitQuotes = (block: JSONContent) => {
        if (block.type !== "blockquote") return;
        block.content = block.content?.flatMap(proseRows);
        block.content?.forEach(splitQuotes);
      };
      doc.content?.forEach(splitQuotes);
      consumeAlignment(doc);
    }
    return doc;
  }

  override renderNodeToMarkdown(
    node: JSONContent,
    parent?: JSONContent,
    index = 0,
    level = 0,
    meta = {},
  ): string {
    const markdown = super.renderNodeToMarkdown(
      node,
      parent,
      index,
      level,
      meta,
    );
    if (
      (node.type === "paragraph" || node.type === "heading") &&
      (parent?.type === "doc" || parent?.type === "blockquote") &&
      (node.attrs?.textAlign === "center" || node.attrs?.textAlign === "right")
    ) {
      const prefix = marker(node.attrs.textAlign);
      return node.type === "heading"
        ? markdown.replace(/^(#{1,6} )/, "$1" + prefix)
        : prefix + (node.content?.length ? markdown : "");
    }
    // A bare "-" under text is a setext heading underline. An empty "1."
    // cannot start a nested list either. Use the shared blank placeholder
    // on the first child only, leaving ordinary list markers untouched.
    if (
      node.type === "listItem" &&
      level > 1 &&
      index === 0 &&
      node.content?.[0]?.type === "paragraph" &&
      !node.content[0].content?.length
    )
      return markdown.replace(
        /^(?:[-+*]|\d+[.)]) (?=\n|$)/,
        (marker) => marker + "&nbsp;",
      );
    return markdown;
  }

  override serialize(doc: JSONContent) {
    if (doc.type !== "doc") return super.serialize(doc);
    const rows = doc.content ?? [];
    // Bypass the default document join and empty-output trimming. A document
    // containing only newlines still has real, editable rows.
    let previous: JSONContent | undefined;
    return rows
      .map((row, i) => {
        // Blank lines alone let Markdown merge two lists on reopen. Use
        // the same explicit empty paragraph as Duo only between lists.
        if (
          row.type === "paragraph" &&
          !row.content?.length &&
          !row.attrs?.textAlign
        ) {
          const list = previous?.type;
          if (
            (list !== "orderedList" && list !== "bulletList") ||
            rows[i + 1]?.type !== list
          )
            return "";
          previous = row;
          return "\n&nbsp;";
        }
        // Add the Markdown syntax separator once, even with writable rows
        // between two structures. Leading and trailing returns stand alone.
        const structural =
          previous &&
          (previous.type !== "paragraph" || row.type !== "paragraph");
        previous = row;
        return (
          (structural ? "\n" : "") + this.renderNodeToMarkdown(row, doc, i)
        );
      })
      .join("\n");
  }
}

// Keep the stock Markdown commands. Initial content, setContent, paste,
// snapshots, and getMarkdown must use the same reader and writer.
export const WritingMarkdown = Markdown.extend({
  onBeforeCreate() {
    const { editor } = this;
    const manager = new ManuscriptMarkdown(
      editor.extensionManager.baseExtensions,
    );
    this.storage.manager = editor.markdown = manager;
    editor.getMarkdown = () => manager.serialize(editor.getJSON());
    const { content, contentType } = editor.options;
    if (contentType === "markdown" && typeof content === "string" && content)
      editor.options.content = manager.parse(content);
  },
});
