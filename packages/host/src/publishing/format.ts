import { marked, type Token } from "marked";
import { PublishingError, type Article } from "./article";

type Mark = { type: string; attrs?: { href: string } };
type Node = {
  type: string;
  content?: Node[];
  text?: string;
  marks?: Mark[];
  attrs?: Record<string, string | number>;
};
function text(value: string, marks: Mark[] = []): Node {
  return { type: "text", text: value, ...(marks.length ? { marks } : {}) };
}

function nodes(tokens: Token[], marks: Mark[] = [], block = true): Node[] {
  const out: Node[] = [];
  for (const t of tokens) {
    switch (t.type) {
      case "space":
      case "def":
        break;
      case "text":
      case "escape": {
        const inline =
          "tokens" in t && t.tokens
            ? nodes(t.tokens, marks, false)
            : [text(t.text, marks)];
        if (block) out.push({ type: "paragraph", content: inline });
        else out.push(...inline);
        break;
      }
      case "strong":
      case "em":
      case "del":
      case "link": {
        const mark: Mark = {
          type: t.type === "del" ? "strikethrough" : t.type,
        };
        if (t.type === "link") {
          if (!t.text && /^#nomi-align\/(center|right)$/.test(t.href)) break;
          if (!/^https?:\/\//i.test(t.href))
            throw new PublishingError(
              "Replace private or relative links with public URLs.",
            );
          mark.attrs = { href: t.href };
        }
        out.push(...nodes(t.tokens!, [...marks, mark], false));
        break;
      }
      case "br":
        out.push({ type: "hard_break" });
        break;
      case "codespan":
        out.push(text(t.text, [...marks, { type: "code" }]));
        break;
      case "hr":
        out.push({ type: "horizontal_rule" });
        break;
      case "code":
        out.push({
          type: "code_block",
          attrs: { language: t.lang ?? "" },
          content: t.text ? [text(t.text)] : [],
        });
        break;
      case "heading":
        out.push({
          type: "heading",
          attrs: { level: t.depth },
          content: nodes(t.tokens!, [], false),
        });
        break;
      case "paragraph":
        // Enter creates a new prose row in Nomi even with a single newline.
        let row: Node[] = [];
        for (const part of nodes(t.tokens!, [], false)) {
          if (!part.text?.includes("\n")) {
            row.push(part);
            continue;
          }
          for (const [index, line] of part.text.split("\n").entries()) {
            if (index) {
              out.push({ type: "paragraph", content: row });
              row = [];
            }
            if (line) row.push({ ...part, text: line });
          }
        }
        out.push({ type: "paragraph", content: row });
        break;
      case "blockquote":
        out.push({ type: "blockquote", content: nodes(t.tokens!) });
        break;
      case "list":
        out.push({
          type: t.ordered ? "ordered_list" : "bullet_list",
          content: nodes(t.items),
          ...(t.ordered ? { attrs: { order: t.start || 1 } } : {}),
        });
        break;
      case "list_item": {
        const children = nodes(
          t.tokens!.filter((child) => child.type !== "checkbox"),
        );
        if (children[0]?.type !== "paragraph")
          children.unshift({ type: "paragraph", content: [] });
        if (t.task) children[0].content!.unshift(text(t.checked ? "☑ " : "☐ "));
        out.push({ type: "list_item", content: children });
        break;
      }
      case "checkbox":
        out.push(text(t.checked ? "☑ " : "☐ "));
        break;
      case "table":
        out.push({ type: "code_block", content: [text(t.raw.trim())] });
        break;
      default:
        throw new PublishingError(
          "Remove embedded HTML or insert images as image blocks.",
        );
    }
  }
  return out;
}

// Only emit known nodes. Never forward source HTML or fetch URLs from Markdown.
export function richBody(article: Article, urls: Record<string, string> = {}) {
  const content: Node[] = [];
  for (const p of article.parts) {
    if ("markdown" in p) content.push(...nodes(marked.lexer(p.markdown)));
    else {
      if (urls[p.hash])
        content.push({
          type: "captionedImage",
          content: [
            { type: "image2", attrs: { src: urls[p.hash], alt: p.caption } },
          ],
        });
      if (p.caption)
        content.push({ type: "paragraph", content: [text(p.caption)] });
    }
  }
  return { type: "doc", content };
}

const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const tags: Record<string, string> = {
  paragraph: "p",
  ordered_list: "ol",
  bullet_list: "ul",
  list_item: "li",
  blockquote: "blockquote",
  code_block: "pre",
  captionedImage: "p",
  strong: "strong",
  em: "em",
  strikethrough: "del",
  code: "code",
};
export function html(n: Node): string {
  if (n.type === "text")
    return (n.marks ?? []).reduce(
      (body, m) =>
        m.attrs
          ? '<a href="' + escape(m.attrs.href) + '">' + body + "</a>"
          : "<" + tags[m.type] + ">" + body + "</" + tags[m.type] + ">",
      escape(n.text ?? ""),
    );
  if (n.type === "image2")
    return (
      '<img src="' +
      escape(String(n.attrs!.src)) +
      '" alt="' +
      escape(String(n.attrs!.alt)) +
      '"/>'
    );
  if (n.type === "horizontal_rule") return "<hr/>";
  if (n.type === "hard_break") return "<br/>";
  const inner = n.content?.map(html).join("") ?? "";
  if (n.type === "doc") return inner;
  const tag = n.type === "heading" ? "h" + n.attrs!.level : tags[n.type];
  return "<" + tag + ">" + inner + "</" + tag + ">";
}
