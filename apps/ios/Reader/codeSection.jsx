import { showTools, releaseTools } from "./blockTools";
import React, { useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, Copy, Ellipsis } from "lucide-react";
import { codeLanguages } from "../../../packages/ui/src/writing/codeLanguages";
import {
  codeInfo,
  parseCodeInfo,
} from "../../../packages/ui/src/writing/codeMetadata";
import { codeHighlight } from "../../../packages/ui/src/writing/highlight";
import "./codeSection.css";

const en = document.documentElement.lang === "en";
const label = (cn, english) => (en ? english : cn);
function languageLabel(item) {
  if (!item.value) return label("自动", "Auto");
  if (item.value === "plaintext") return label("纯文本", "Plain text");
  return item.label;
}
const fence = /^( {0,3}(?:`{3,}|~{3,}))[^\r\n]*/;

function readCodeSettings(raw) {
  const opening = raw.match(fence);
  return parseCodeInfo(
    opening ? opening[0].slice(opening[1].length).trim() : "",
  );
}

export function setCodeSettings(raw, changes, prefix) {
  const info = codeInfo({ ...readCodeSettings(raw), ...changes }).replaceAll(
    "`",
    "\\u0060",
  );
  const opening = raw.match(fence);
  if (opening) return opening[1] + info + raw.slice(opening[0].length);

  // An indented block has no info string. Promote it only on a settings edit.
  const newline = raw.match(/\r\n?|\n/)?.[0] ?? "\n";
  const ticks = "`".repeat(
    Math.max(3, ...Array.from(raw.matchAll(/`+/g), (m) => m[0].length + 1)),
  );
  const body = raw
    .split(/(\r\n?|\n)/)
    .map((line, i) => {
      if (i % 2) return line;
      const text = line.startsWith(prefix) ? line.slice(prefix.length) : line;
      return prefix + text.replace(/^(?: {4}| {0,3}\t)/, "");
    })
    .join("");
  return ticks + info + newline + body + newline + prefix + ticks;
}

const groups = {
  comment: "comment",
  quote: "comment",
  keyword: "keyword",
  "selector-tag": "keyword",
  literal: "keyword",
  type: "keyword",
  string: "string",
  regexp: "string",
  addition: "string",
  number: "number",
  symbol: "number",
  attr: "number",
  title: "name",
  built_in: "name",
  name: "name",
};

// Keep the original text nodes intact. Splitting them into syntax spans
// would make WebKit's tap offsets relative to a token instead of the line.
function paint(pre, language) {
  if (!CSS.highlights || pre.hidden) return;
  const lines = visibleLines(pre);
  const source = lines.map((line) => line.textContent).join("\n");
  if (!source || source.length > 50000) return;
  const tree = language
    ? codeHighlight.highlight(language, source)
    : codeHighlight.highlightAuto(source);
  const runs = [];
  let offset = 0;
  for (const line of lines) {
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      runs.push({ node, start: offset, end: offset + node.length });
      offset += node.length;
    }
    offset++;
  }
  const painted = [];
  let index = 0;
  offset = 0;
  function visit(token, inherited) {
    if (token.type !== "text") {
      const name = token.properties?.className?.find((c) =>
        c.startsWith("hljs-"),
      );
      const group = groups[name?.slice(5)] ?? inherited;
      for (const child of token.children) visit(child, group);
      return;
    }
    const end = offset + token.value.length;
    if (inherited) {
      while (index < runs.length && runs[index].end <= offset) index++;
      for (let i = index; i < runs.length && runs[i].start < end; i++) {
        const run = runs[i];
        const range = new Range();
        range.setStart(run.node, Math.max(offset - run.start, 0));
        range.setEnd(run.node, Math.min(run.node.length, end - run.start));
        const key = "code-" + inherited;
        if (!CSS.highlights.has(key)) CSS.highlights.set(key, new Highlight());
        const highlight = CSS.highlights.get(key);
        highlight.add(range);
        painted.push([highlight, range]);
      }
    }
    offset = end;
  }
  visit(tree);
  return () => {
    for (const [h, r] of painted) h.delete(r);
  };
}

function visibleLines(pre) {
  const lines = [
    ...pre.querySelectorAll("[data-code-line]:not([hidden]), .source-field"),
  ];
  // CommonMark can expand an indentation tab into spaces. If exact source
  // ranges were unavailable we still have a rendered <code> text node.
  return lines.length ? lines : [pre.querySelector("code")];
}

export function CodeSection({
  children,
  raw,
  locked,
  update,
  beginCaption,
  beforeCollapse,
  openOptions,
  copy,
  ...props
}) {
  const pre = useRef(null);
  const initial = readCodeSettings(raw);
  const [temporary, setTemporary] = useState(null);
  const [editingCaption, setEditingCaption] = useState(false);
  const [copied, setCopied] = useState(false);
  const { caption, language, wrap, lineNumbers, collapsed } = {
    ...initial,
    ...temporary,
  };
  useLayoutEffect(() => {
    setTemporary(null);
    const block = pre.current;
    // Revealing a search result must not write a change to the note.
    const reveal = () => setTemporary((old) => ({ ...old, collapsed: false }));
    block.addEventListener("reveal-code", reveal);
    return () => block.removeEventListener("reveal-code", reveal);
  }, [locked, raw]);
  const { value, options } = codeLanguages(language);
  const change = (patch) => {
    if (locked) setTemporary((old) => ({ ...old, ...patch }));
    else {
      if ("collapsed" in patch) setTemporary(null);
      update(pre.current, patch);
    }
  };
  useLayoutEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  useLayoutEffect(() => {
    const block = pre.current;
    const count = block.querySelectorAll("[data-code-line]").length;
    block.style.setProperty(
      "--line-digits",
      Math.max(2, String(count).length) + "ch",
    );
    let clear = paint(block, language);
    let timer;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        clear?.();
        clear = paint(block, language);
      }, 85);
    };
    // The tapped line is temporarily replaced by a plaintext input.
    const observer = new MutationObserver(refresh);
    observer.observe(block, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    return () => {
      observer.disconnect();
      clearTimeout(timer);
      clear?.();
    };
  }, [raw, language, collapsed]);

  useLayoutEffect(() => {
    if (!window.nativeBlockTools || locked) return;
    const block = pre.current.parentElement;
    function select() {
      showTools(block, {
        kind:"code", folded:collapsed, wrap, numbers:lineNumbers, language:value,
        languages:options.map(item => ({value:item.value,title:languageLabel(item)})),
      }, action => {
        if (action === "copy") block.querySelector(".code-tools > button:last-child").click();
        if (action === "name") block.querySelector(".code-caption").focus();
        if (action === "fold") block.querySelector(".code-fold").click();
        if (action === "wrap") change({wrap:!wrap});
        if (action === "numbers") change({lineNumbers:!lineNumbers});
        if (action.startsWith("language:")) change({language:action.slice(9)||null});
      });
    }
    block.addEventListener("click",select);
    block.addEventListener("select-tools",select);
    if (block.dataset.toolTarget) select();
    return () => {
      block.removeEventListener("click",select);
      block.removeEventListener("select-tools",select);
      if (!block.isConnected) releaseTools(block);
    };
  }, [raw, locked, collapsed, wrap, lineNumbers, value]);
  return (
    <div
      className="code-section"
      data-wrap={wrap || undefined}
      data-line-numbers={lineNumbers}
    >
      <div className="code-tools" onClick={(event) => event.stopPropagation()}>
        <button
          aria-label={
            collapsed
              ? label("展开代码", "Expand code")
              : label("折叠代码", "Collapse code")
          }
          className="code-fold"
          aria-expanded={!collapsed}
          onClick={() => {
            if (!collapsed) beforeCollapse(pre.current);
            change({ collapsed: !collapsed });
          }}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M1 2.5h8L5 7.5Z" fill="currentColor" stroke="currentColor" strokeLinejoin="round" />
          </svg>
        </button>
        <input
          className="code-caption"
          data-editing={editingCaption && !locked || undefined}
          aria-label={label("代码块名称", "Code block name")}
          value={caption}
          readOnly={locked}
          placeholder={
            editingCaption && !locked
              ? label("请输入代码块名称", "Please enter the code block name")
              : label("代码块", "Code block")
          }
          onFocus={() => {
            if (locked) return;
            setEditingCaption(true);
            beginCaption();
          }}
          onBlur={() => setEditingCaption(false)}
          onChange={(event) => change({ caption: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing)
              event.target.blur();
          }}
          enterKeyHint="done"
          autoCorrect="off"
        />
        <label className="code-language">
          <span aria-hidden="true">
            {languageLabel(options.find((item) => item.value === value))}
          </span>
          <ChevronDown aria-hidden="true" />
          <select
            aria-label={label("代码语言", "Code language")}
            value={value}
            onChange={(event) =>
              change({ language: event.target.value || null })
            }
          >
            {options.map((item) => (
              <option key={item.value} value={item.value}>
                {languageLabel(item)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          aria-label={label("代码块选项", "Code block options")}
          aria-haspopup="menu"
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) =>
            openOptions(event.currentTarget, { wrap, lineNumbers }, change)
          }
        >
          <Ellipsis />
        </button>
        <button
          aria-label={
            copied ? label("已复制", "Copied") : label("复制代码", "Copy code")
          }
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            copy(visibleLines(pre.current));
            setCopied(true);
          }}
        >
          {copied ? <Check /> : <Copy />}
        </button>
      </div>
      <pre {...props} ref={pre} hidden={collapsed}>
        {children}
      </pre>
    </div>
  );
}
