import { Marked } from "marked";
import { decodeHTML } from "entities";
import katex from "katex";
import {
  evaluateProgram,
  hydrateStudyState,
} from "../../../core/src/interactive/runtime";
import type { InteractiveProgram } from "../../../core/src/interactive/types";

export const xml = (s: string) =>
  s
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export const label = (s: string) =>
  s.replace(/[\r\n]+/g, " ").replace(/[\\[\]*_`<>|!#]/g, "\\$&");
export const href = (path: string) =>
  path
    .split("/")
    .map((s) =>
      encodeURIComponent(s).replaceAll("(", "%28").replaceAll(")", "%29"),
    )
    .join("/");

export function publicText(source: string) {
  return source
    .replace(/\[([^\]\r\n]*)\]\(#nomi-note\/[^)\s]+\)/g, "$1")
    .replace(/\[\]\(#nomi-align\/(?:right|center)\)/g, "");
}

export type Chapter = { id: string; title: string };
export function readingMarkup() {
  const chapters: Chapter[] = [];
  const parser = new Marked({
    gfm: true,
    extensions: [
      {
        name: "formula",
        level: "inline",
        start: (s) => s.indexOf("$"),
        tokenizer(src) {
          const part = /^(\${1,2})(?!\s)([^$\n]+?)\1(?!\d)/.exec(src);
          if (part)
            return {
              type: "formula",
              raw: part[0],
              text: part[2],
              block: part[1] === "$$",
            };
        },
        renderer(token) {
          try {
            return katex.renderToString(token.text, {
              output: "mathml",
              displayMode: token.block,
              trust: false,
              maxSize: 12,
              maxExpand: 500,
            });
          } catch {
            return xml(token.raw);
          }
        },
      },
    ],
    renderer: {
      // Only parser-produced elements may enter the standalone file or print window.
      html({ text }) {
        return /^<br\s*\/?>$/i.test(text) ? "<br/>" : xml(text);
      },
      text(token) {
        if ("tokens" in token && token.tokens)
          return this.parser.parseInline(token.tokens);
        return xml(decodeHTML(token.text)).replaceAll("\n", "<br/>");
      },
      image({ text, href }) {
        return xml(text || (/^https?:\/\//i.test(href) ? href : "Image"));
      },
      link({ tokens, href }) {
        const body = this.parser.parseInline(tokens);
        const url = decodeHTML(href);
        return /^(?:https?:\/\/|mailto:)/i.test(url)
          ? `<a href="${xml(url)}">${body}</a>`
          : body;
      },
      heading({ tokens, depth }) {
        const text = this.parser.parseInline(tokens);
        const id = "section-" + (chapters.length + 1);
        chapters.push({
          id,
          title: decodeHTML(text.replace(/<[^>]+>/g, "")) || "Section",
        });
        const tag = "h" + Math.min(6, depth + 1);
        return `<${tag} id="${id}">${text}</${tag}>`;
      },
      checkbox({ checked }) {
        return checked ? "☑ " : "☐ ";
      },
      br() {
        return "<br/>";
      },
      hr() {
        return "<hr/>";
      },
      tablecell(cell) {
        const tag = cell.header ? "th" : "td";
        return `<${tag}>${this.parser.parseInline(cell.tokens)}</${tag}>`;
      },
    },
  });
  return {
    chapters,
    render: (source: string) => parser.parse(source, { async: false }),
  };
}

// A portable reading copy contains the author's initial values only.
export function interactiveSummary(program: InteractiveProgram) {
  const state = hydrateStudyState(program);
  const view = evaluateProgram(program, state);
  const lines: string[] = [];
  for (const node of program.nodes) {
    if (node.component === "Button") continue;
    try {
      const p = view.props(node.id);
      const title = p.title ?? p.label;
      const value = node.bind ? state[node.bind.value] : (p.text ?? p.value);
      const line = [title, value]
        .filter((v) => typeof v === "string" || typeof v === "number")
        .map((v) => label(String(v)))
        .join(" · ");
      if (line) lines.push(line);
      if (node.component === "Math" && typeof p.source === "string")
        lines.push("$" + p.source + "$");
      if (node.component === "Table" && Array.isArray(p.rows))
        for (const row of p.rows)
          if (Array.isArray(row))
            lines.push(row.map((cell) => label(String(cell))).join(" · "));
    } catch {
      /* A failing expression must not expose its source or private state. */
    }
  }
  return ["> **交互块 · 静态摘要**", ...lines.map((s) => "> " + s)].join(
    "\n>\n",
  );
}
