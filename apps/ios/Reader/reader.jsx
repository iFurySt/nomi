// Map rendered text and formulas back to their original Markdown source ranges.
import React from "react";
import { headingFolds } from "./headingFolds";
import { showTools, releaseTools, checkTools } from "./blockTools";
import { readMathSource, writeMathSource } from "../../../packages/ui/src/writing/mathSource";
import { ChevronRight, FileText } from "../../../packages/ui/src/components/icons";
import "./attachment.css";
import { AttachmentSection } from "./attachmentSection";
import { CollectionSection, collectionData } from "./collectionSection";
import { PropertyRows } from "./propertyRows";
import { CodeSection, setCodeSettings } from "./codeSection";
import katex from "katex";
import { imageDrag, listItems, listImageEdit } from "./imageDrag";
import { ImageLine } from "./imageSection";
import { CanvasSection } from "./canvasSection";
import { InteractiveSection } from "./interactiveSection";
import {
  remarkTableLayout,
  toggleTableHeader,
  readTable,
  readTabSeparated,
  adjustTable,
  pasteCells,
  tableControls,
  decodeCell,
  encodeCell,
} from "./tableEditing";
import { createPortal, flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { normalizeMathMarkdown } from "../../../packages/ui/src/writing/mathDelimiters";
import { remarkAlignment } from "../../../packages/ui/src/writing/remarkAlignment";
import { remarkMathAlignment } from "../../../packages/ui/src/writing/mathSource";
import { delimitedTable } from "../../../packages/ui/src/writing/tableOutput";
import { remarkTableBreaks } from "../../../packages/ui/src/writing/tableMarkdown";

const english = document.documentElement.lang === "en";

// GFM's tokenizer already emits positioned links. Its optional second pass
// scans decoded text, relinking escaped URLs and losing their source offsets.
function positionedGfm() {
  remarkGfm.call(this);
  const extensions = this.data().fromMarkdownExtensions.at(-1);
  for (const extension of extensions) {
    if (extension.enter?.literalAutolink) extension.transforms = [];
  }
}

function NoteReference({ section }) {
  const { available, emoji, image } = section.reference;
  const [failed, setFailed] = React.useState(null);
  return (
    <aside className="manuscript-reference" data-block={section.key}>
      <button type="button" disabled={!available}
        onClick={() => notify("reference", null, section.key)}>
        <span className="reference-icon" aria-hidden="true">
          {emoji || (image && failed !== image
            ? <img src={image} alt="" onError={() => setFailed(image)} />
            : <FileText size={19} />)}
        </span>
        <span className="reference-title">{section.source}</span>
        {available ? <ChevronRight size={15} aria-hidden="true" />
          : <small>{english ? "Note unavailable" : "文稿不可用"}</small>}
      </button>
    </aside>
  );
}

function ManuscriptTable({
  node,
  "data-widths": metadata,
  "data-columns": columns,
  children,
  ...props
}) {
  const widths = metadata && JSON.parse(metadata);
  // The desktop's fixed minimum would force even a two-column table to
  // scroll on a phone. Reserve space per automatic column and both borders.
  const fixed = widths?.reduce((sum, width) => sum + (width ?? 0), 0) ?? 0;
  const flexible = widths?.filter((width) => width === null).length ?? columns;
  const width = flexible
    ? `max(100%, ${fixed + 2}px + ${flexible * 6.25}em)`
    : fixed ? fixed + 2 : "100%";
  return (
    <div className="table-scroll">
      <table data-headers="row" {...props} style={{ width }}>
        {widths && (
          <colgroup>
            {widths.map((width, i) => <col key={i} style={{ width }} />)}
          </colgroup>
        )}
        {children}
      </table>
    </div>
  );
}

// Underline is stored as a pair of literal HTML tags in Markdown. Only this
// exact pair becomes a node. Other raw HTML keeps the reader's usual policy.
function remarkUnderline() {
  function visit(parent) {
    if (!parent.children) return;
    const children = [];
    let opening = -1;
    for (const child of parent.children) {
      visit(child);
      if (child.type === "html" && child.value === "<u>")
        opening = children.length;
      if (child.type === "html" && child.value === "</u>" && opening >= 0) {
        const [tag, ...content] = children.splice(opening);
        children.push({
          type: "underline",
          data: { hName: "u" },
          children: content,
          position: { start: tag.position.start, end: child.position.end },
        });
        opening = -1;
      } else children.push(child);
    }
    parent.children = children;
  }
  return visit;
}

// Markdown discards empty lines between blocks. Give each source line a
// position in the reader, including the final insertion line after a newline.
function remarkBlankLines() {
  return (tree, file) => {
    const source = String(file.value);
    const starts = [0];
    for (const match of source.matchAll(/\r\n|[\r\n]/g))
      starts.push(match.index + match[0].length);
    function blanks(first, last, afterBlock) {
      const rows = [];
      for (let line = first; line < last; line++) {
        const text = source
          .slice(starts[line], starts[line + 1])
          .replace(/[\r\n]+$/, "");
        // A quoted blank may have one or more quote markers before the caret.
        if (!/^(?:[ \t]*>[ \t]?)*[ \t]*$/.test(text)) continue;
        const offset = starts[line] + text.length;
        rows.push({
          type: "paragraph",
          children: [],
          data: {
            hName: "div",
            hProperties: {
              "data-blank-line": "",
              ...(afterBlock && line === first && line + 1 < starts.length
                ? { "data-paragraph-separator": "" }
                : {}),
              "data-start": offset,
              "data-end": offset,
            },
          },
        });
      }
      return rows;
    }
    function isProse(node) {
      return node?.type === "paragraph" &&
        !(node.children.length === 1 && node.children[0].type === "inlineMath");
    }
    function visit(node) {
      // Markdown has already decoded character references here. Keep the
      // paragraph's source range so typing replaces the whole placeholder.
      if (
        node.type === "paragraph" &&
        node.children.length === 1 &&
        node.children[0].type === "text" &&
        /^\u00a0+$/.test(node.children[0].value)
      ) {
        node.data = { hName: "div", hProperties: { "data-blank-line": "" } };
        node.children = [];
        return;
      }
      if (!["root", "blockquote", "listItem", "list"].includes(node.type))
        return;
      const children = [];
      const root = node.type === "root";
      let next = root ? 0 : node.position.start.line - 1;
      for (const child of node.children) {
        visit(child);
        // A blank between ordinary prose rows is itself an editable line.
        // Keep compact Markdown separators around headings, lists and embeds.
        const previous = children.at(-1);
        const prose = root && isProse(previous) && isProse(child);
        const gap = blanks(next, child.position.start.line - 1, children.length > 0 && !prose);
        // Tag the separator before any extra editable lines. Headings,
        // formulas and quotes retain their own structural spacing.
        if (root && gap.length && (
          (child.type === "list" && (isProse(previous) || previous?.type === "list")) ||
          (previous?.type === "list" && isProse(child))
        )) {
          gap[0].data.hProperties["data-list-separator"] =
            isProse(previous) || isProse(child) ? "prose" : "list";
        }
        if (node.type === "list") previous?.children.push(...gap);
        else children.push(...gap);
        children.push(child);
        next = child.position.end.line;
      }
      if (root) {
        const last = children.at(-1);
        const tail = blanks(next, starts.length, !!last && !isProse(last));
        if (last?.type === "list" && tail.length > 1)
          tail[0].data.hProperties["data-list-separator"] = "prose";
        children.push(...tail);
      } else if (node.type === "blockquote" || node.type === "listItem")
        children.push(
          ...blanks(next, node.position.end.line, children.length > 0),
        );
      node.children = children;
    }
    visit(tree);
  };
}

// The Markdown renderer gives <pre> and <code> the fenced block's range.
// Its visible text has no positions and includes a synthetic final newline.
// Map each displayed line to its body text, leaving fences and quote/list
// prefixes outside the field that WebKit focuses when the keyboard opens.
function codeLineRuns(code, source) {
  const start = code.position.start.offset;
  const raw = source.slice(start, code.position.end.offset);
  const lines = raw.match(/[^\r\n]*(?:\r\n|[\r\n])|[^\r\n]+$/g) ?? [];
  const opening = /^ {0,3}(?:`{3,}|~{3,})/.test(lines[0]);
  const bodyStart = opening ? 1 : 0;
  let offset = start + (opening ? lines[0].length : 0);
  const text = code.children[0].value;
  const rendered = text.replace(/\n$/, "").split(/\r\n|[\r\n]/);
  const runs = [];
  for (const [i, value] of rendered.entries()) {
    const line = lines[bodyStart + i] ?? "";
    const content = line.replace(/[\r\n]+$/, "");
    if (!content.endsWith(value)) return code.children;
    let from = offset + content.length - value.length;
    const properties = { "data-code-line": "" };
    if (opening && !text) {
      // For adjacent fences, start inside the closing line's container
      // prefix and restore that prefix on its own line after the first edit.
      const closing = /(?:`{3,}|~{3,})[ \t]*$/.exec(content);
      if (closing) {
        from = offset + closing.index;
        properties["data-code-suffix"] = content.slice(0, closing.index);
      } else if (!/[\r\n]$/.test(lines[0])) {
        properties["data-code-needs-break"] = "";
      }
    }
    const prefix = content.slice(0, from - offset);
    if (prefix) properties["data-code-prefix"] = prefix;
    runs.push({
      type: "element",
      tagName: "span",
      properties: {
        ...properties,
        "data-start": from,
        "data-end": from + value.length,
      },
      children: value ? [{ type: "text", value }] : [],
    });
    if (text) runs.push({ type: "text", value: "\n" });
    offset += line.length;
  }
  return runs;
}

// Keep one Markdown range (and one editing host) across script boundaries.
// Only mixed runs need extra presentation spans.
const hanRun = /((?:\p{Script=Han}\p{Variation_Selector}?)+)/u;
function proseRun(from, to, value, track) {
  const properties = { "data-start": from, "data-end": to };
  const parts = track ? value.split(hanRun) : [value];
  let children = [{ type: "text", value }];
  if (parts[1] === value) properties.className = ["han"];
  else if (parts.length > 1) {
    children = parts.flatMap((text, i) => {
      if (!text) return [];
      const leaf = { type: "text", value: text };
      return i % 2
        ? { type: "element", tagName: "span", properties: { className: ["han"] }, children: [leaf] }
        : leaf;
    });
  }
  return { type: "element", tagName: "span", properties, children };
}

function sourcePositions({ readOnly }) {
  function formulaControl(code) {
    return readOnly
      ? {}
      : {
          role: "button",
          tabIndex: 0,
          "aria-label":
            (english ? "Edit equation " : "编辑公式 ") +
            code?.children?.[0]?.value,
        };
  }
  return (tree, file) => {
    function visit(node, inCell = false, prose = true, bodyRow = false) {
      prose = prose && !/^(h[1-6]|pre|code|table)$/.test(node.tagName);
      const start = node.position?.start.offset;
      if (node.type === "element" && start != null) {
        node.properties["data-start"] = start;
        node.properties["data-end"] = node.position.end.offset;
        // Empty headings and list items have no text leaf. A tap must edit
        // the position after the marker, never the container's Markdown.
        if (((node.tagName==="p" && node.properties.style) || /^(?:h[1-6]|li)$/.test(node.tagName)) && !node.children.length) {
          const end = node.position.end.offset;
          node.children.push(proseRun(end, end, "", false));
        }
        if (node.properties.className?.includes("nomi-math-block")) {
          Object.assign(node.properties, formulaControl(node.children[0]));
        }
      }
      if (!node.children) return;
      // Inline code's text has no source position. Editing the wrapper would
      // expose the backticks and shift the insertion point by their width.
      if (node.tagName === "code" && start != null && node.children.length === 1 &&
          node.children[0].type === "text" && !inCell) {
        const raw = file.value.slice(start, node.position.end.offset);
        const fence = /^`+/.exec(raw)?.[0];
        const text = node.children[0];
        if (fence && raw.endsWith(fence)) {
          const inner = raw.slice(fence.length, -fence.length);
          // CommonMark removes one padding space on each side in padded spans.
          const padding = inner === text.value ? 0 : 1;
          if (inner.slice(padding, inner.length - padding) === text.value) {
            const offset = start + fence.length + padding;
            text.position = { start: { offset }, end: { offset: offset + text.value.length } };
          }
        }
      }
      if (node.tagName === "pre") {
        const code = node.children[0];
        if (code?.tagName === "code" && code.position && code.children[0]?.type === "text" &&
            !code.properties.className?.includes("math-display")) {
          code.children = codeLineRuns(code, file.value);
          node.data = { raw: file.value.slice(start, node.position.end.offset) };
        }
      }
      const cellContent =
        inCell || node.tagName === "td" || node.tagName === "th";
      node.children = node.children.flatMap((child, index, siblings) => {
        // mdast emits both <br> and an unpositioned formatting newline for
        // one hard break. Only the break belongs to the clipboard cell.
        if (
          cellContent &&
          siblings[index - 1]?.tagName === "br" &&
          child.type === "text" &&
          !child.position &&
          child.value === "\n"
        )
          return [];
        if (
          child.type === "text" &&
          child.position &&
          (child.value.trim() || child.value.includes("\n"))
        ) {
          const start = child.position.start.offset;
          const end = child.position.end.offset;
          const span = (from, to, value) => proseRun(from, to, value, prose);
          // Preserve authored line breaks visually. Keep the newline and any
          // list/quote continuation prefix outside the editable text runs.
          const lines = child.value.split("\n");
          const source = file.value.slice(start, end);
          const raw = source.split(/\r\n|[\r\n]/);
          if (
            lines.length > 1 &&
            lines.length === raw.length &&
            !["pre", "code"].includes(node.tagName)
          ) {
            let offset = start;
            return lines.flatMap((line, index) => {
              const part = raw[index];
              const prefix = part.endsWith(line)
                ? part.length - line.length
                : 0;
              const run = span(offset + prefix, offset + part.length, line);
              offset +=
                part.length +
                (source.slice(offset - start + part.length).startsWith("\r\n")
                  ? 2
                  : 1);
              const nodes = index
                ? [
                    {
                      type: "element",
                      tagName: "br",
                      properties: {},
                      children: [],
                    },
                  ]
                : [];
              // Preserve the original br and source offsets. Markdown hard
              // breaks, list continuations and quotes skip this spacer.
              if (index && bodyRow) nodes.push({
                type: "element",
                tagName: "span",
                properties: { className: ["prose-gap"], ariaHidden: true },
                children: [],
              });
              // Keep an insertion point before Markdown starting the new line.
              if (line || (index && bodyRow)) nodes.push(run);
              return nodes;
            });
          }
          return span(start, end, child.value);
        }
        visit(child, cellContent, prose, bodyRow || (node.type === "root" && child.tagName === "p"));
        // KaTeX replaces its input node. Keep an outer element with the
        // original Markdown range, including inline delimiters.
        if (
          child.properties?.className?.includes("math-inline") &&
          child.position
        ) {
          return {
            type: "element",
            tagName: "span",
            properties: {
              ...formulaControl(child),
              "data-formula": "",
              "data-start": child.position.start.offset,
              "data-end": child.position.end.offset,
            },
            children: [child],
          };
        }
        return child;
      });
    }
    visit(tree);
  };
}

const root = createRoot(document.getElementById("page"));
let currentTitle = "";
let locked = false;
let active = null;
let activeEquation = null;
let equationID = 0;
let sections = [];
function sourceOffset(section, position) {
  let delta = 0;
  for (const { start, from, to } of section.replacements) {
    if (position < start + delta) break;
    if (position < start + delta + to)
      return start + Math.min(from, position - start - delta);
    delta += to - from;
  }
  return position - delta;
}

let noteFields = [];
let collectionSource = "";
// The native menu is anchored in the scroll view's content coordinates.
let codeMenuID = 0;
let codeMenu;
function openCodeOptions(button, settings, change) {
  const { x, y, width, height } = button.getBoundingClientRect();
  const id = ++codeMenuID;
  button.dataset.menuId = id;
  codeMenu = { id, button, settings, change };
  notify("codeMenu", { id, ...settings, x: x + scrollX, y: y + scrollY, width, height });
}

window.applyManuscriptCodeOption = (id, key) => {
  if (!codeMenu || codeMenu.id !== id || !codeMenu.button.isConnected ||
      (key !== "wrap" && key !== "lineNumbers")) return;
  const { change, settings } = codeMenu;
  codeMenu = null;
  change({ [key]: !settings[key] });
};

function ManuscriptCode({ node, ...props }) {
  if (node.data?.raw == null) return <pre {...props} />;
  return (
    <CodeSection {...props} raw={node.data.raw} locked={locked}
      openOptions={openCodeOptions}
      beforeCollapse={reserveFoldPosition}
      update={updateCodeSettings}
      beginCaption={() => {
        commitField();
        notify("edit", 0);
      }}
      copy={lines => notify("copyCode", lines.map(line => {
        if (line === active?.field) return liveText(active);
        if (line.matches("code")) return line.textContent.replace(/\n$/, "");
        return line.textContent;
      }).join("\n"))}
    />
  );
}

function updateCodeSettings(pre, changes) {
  if (locked) return;
  // Commit a live line before resolving the fence. Editing text above this
  // block may have shifted both ends of its source range.
  commitField();
  const article = pre.closest("article");
  if (!article?.isConnected) return;
  const section = sections[Number(article.dataset.section)];
  const [start, end] = rangeOf(pre, section);
  const raw = section.source.slice(start, end);
  const prefix = section.source.slice(0, start).split(/\r\n?|\n/).pop();
  const next = setCodeSettings(raw, changes, prefix);
  if (next === raw) return;
  section.source = section.source.slice(0, start) + next + section.source.slice(end);
  notify("codeSettings", section.source, section.key);
  window.showManuscript(currentTitle, sections, locked, noteFields, collectionSource);
}

// Project the existing image block into the list without making its controls
// part of the Markdown editing host. Missing targets keep their normal row.
function PlacedImage({ anchor, model, resolve, children }) {
  // Markdown re-parses on structural input. Keep the portal target and
  // decoded image alive even when the list item itself has to move.
  const [mount] = React.useState(() => document.createElement("div"));
  const [placed, setPlaced] = React.useState(false);
  React.useLayoutEffect(() => () => mount.remove(), [mount]);
  React.useLayoutEffect(() => {
    const index = model.findIndex(section => (section.blockID ?? section.key) === anchor.block);
    const article = page.querySelector(`article[data-section="${index}"]`);
    const rows = article && listItems(article);
    const item = rows && resolve ? resolve(rows) : anchor.item;
    const li = rows?.[item - 1];
    if (!li) {
      mount.remove();
    } else if (mount.parentNode !== li) {
      mount.className = "list-image-slot";
      li.insertBefore(mount, li.querySelector(":scope > :is(ul,ol)"));
    }
    setPlaced(!!li);
  }, [model, anchor.block, anchor.item, mount, resolve]);
  return placed ? createPortal(children, mount) : children;
}

function renderImage(section, index, readOnly, edits) {
  if (section.imageCount === 0) return null;
  const line = <ImageLine key={section.key} locked={readOnly} notify={notify} send={(key, action) => {
    commitField();
    notify("imageAction", action, key);
  }} items={sections.slice(index, index + (section.imageCount ?? 1))} />;
  const anchor = section.image.imageListItem;
  if (!anchor) return line;
  const edit = edits.get(anchor.block);
  const resolve = edit && (rows => {
    const item = edit.map(anchor.item, rows);
    if (item !== anchor.item) edit.changes.set(section, item);
    return item;
  });
  return <PlacedImage key={section.key} anchor={anchor} model={sections} resolve={resolve}>{line}</PlacedImage>;
}

window.showManuscript = (title, blocks, readOnly, fields = [], source = "", keyboardImage = null) => {
  if (readOnly) releaseTools();
  const resume = keyboardImage && !readOnly && active && {
    key: keyboardImage,
    index: sections.findIndex(s => s.key === keyboardImage),
    caret: activeTextRange(),
    selected: keyboardPhoto?.dataset.photo === keyboardImage,
  };
  codeMenu = null;
  window.imageDrag.clear();
  collectionSource = source;
  const data = collectionData(source, fields);
  const collection = (block) => (
    <CollectionSection key={block} block={block} data={data} fields={fields}
      locked={readOnly} send={(action) => notify("collection", action)} />
  );
  noteFields = fields;
  removeField();
  currentTitle = title;
  locked = readOnly;
  // Only local edits need translation. Fresh snapshots from Swift already
  // contain authoritative ordinals and may include an explicit image move.
  const owners = new Set();
  if (!readOnly && blocks === sections) {
    for (const block of blocks) {
      const anchor = block.image?.imageListItem;
      if (anchor) owners.add(anchor.block);
    }
  }
  const edits = new Map();
  sections = (data?.expanded ? [] : blocks).map((block) => {
    const replacements = [];
    const markdown = block.editable
      ? normalizeMathMarkdown(block.source, (start, original, normalized) => {
          replacements.push({
            start,
            from: original.length,
            to: normalized.length,
          });
        })
      : block.source;
    const id = block.blockID ?? block.key;
    if (owners.has(id) && block.editable && block.markdown !== markdown) {
      const article = articleFor(block);
      if (article) edits.set(id, {
        map: listImageEdit(article, block.markdown, markdown, block.listEdit),
        changes: new Map(), key: block.key, source: block.source,
      });
    }
    return { ...block, markdown, replacements, listEdit: undefined };
  });
  flushSync(() =>
    root.render(
      <>
        <h1 id="title">{title}</h1>
        <PropertyRows fields={noteFields} english={english} locked={locked}
          edit={(id, target) => notify("property", id, target)} />
        {sections.map((section, index) =>
          data && Object.hasOwn(data.settings, section.key) ? collection(section.key) : section.editable ? (
            <article key={section.key} data-section={index}>
              <Markdown
                remarkPlugins={[
                  positionedGfm,
                  remarkMath,
                  remarkMathAlignment,
                  remarkAlignment,
                  remarkTableLayout,
                  remarkTableBreaks,
                  remarkUnderline,
                  remarkBlankLines,
                ]}
                rehypePlugins={[
                  [sourcePositions, { readOnly }],
                  [
                    rehypeKatex,
                    {
                      output: "mathml",
                      trust: false,
                      maxExpand: 200,
                      maxSize: 10,
                      throwOnError: false,
                    },
                  ],
                ]}
                components={{
                  pre: ManuscriptCode,
                  table: ManuscriptTable,
                  th: ({ node, children, ...props }) => (
                    <th {...props}>
                      <span className="cell-content">{children}</span>
                    </th>
                  ),
                  td: ({ node, children, ...props }) => (
                    <td {...props}>
                      <span className="cell-content">{children}</span>
                    </td>
                  ),
                  img: ({ alt }) => (
                    <span>{alt || (english ? "Image" : "图片")}</span>
                  ),
                  input: ({ checked }) => (
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={readOnly}
                      readOnly
                      aria-label={english ? "Checklist item" : "待办事项"}
                    />
                  ),
                }}
              >
                {section.markdown}
              </Markdown>
            </article>
          ) : section.reference ? (
            <NoteReference key={section.key} section={section} />
          ) : section.attachment ? (
            <AttachmentSection key={JSON.stringify([section.fileScope,section.key,section.attachment.digest,section.attachment.name,section.attachment.mime])}
              section={section} notify={notify} />
          ) : section.image ? (
            renderImage(section, index, readOnly, edits)
          ) : section.canvasSource != null ? (
            <CanvasSection key={section.key} source={section.canvasSource} blockKey={section.key} files={section.canvasFiles} notify={notify} />
          ) : section.interactiveSource != null ? (
            <InteractiveSection
              key={section.key}
              source={section.interactiveSource}
            />
          ) : (
            <aside key={section.key}>{section.source}</aside>
          ),
        )}
        {data?.expanded && collection(data.expanded)}
      </>,
    ),
  );
  // Layout effects above resolve the anchors against the new DOM before
  // paint. Store the same positions in the editing model and Swift draft.
  for (const [block, { changes, key, source }] of edits) {
    if (!changes.size) continue;
    const listImages = Object.create(null);
    for (const [section, item] of changes) {
      section.image = { ...section.image, imageListItem: item ? { block, item } : null };
      listImages[section.key] = item;
    }
    notify("body", source, key, { listImages });
  }
  chapters.rebuild(sections);
  checkTools();
  if (resume && resume.index >= 0) resumePhotoEditing(resume);
};

function notify(type, value, key = "", extra) {
  window.webkit.messageHandlers.manuscript.postMessage({ type, value, key, ...extra });
}
new ResizeObserver(() =>
  notify("height", document.getElementById("page").offsetHeight),
).observe(document.getElementById("page"), { box: "border-box" });

// Keep the committed Markdown intact. Only the source range behind the tapped
// glyphs becomes editable, so neighbouring formulas and list markers stay put.
const page = document.getElementById("page");
const chapters = headingFolds(page, english, reserveFoldPosition, () => active?.composing);
page.addEventListener("click", event => chapters.show(event.target), true);
// Keep the current viewport reachable when the last block gets shorter.
// Embedded pages report their natural height to the outer SwiftUI scroll view.
function reserveFoldPosition(pre) {
  if (document.body.classList.contains("embedded")) {
    notify("codeFold", pre.offsetHeight);
    return;
  }
  if (scrollY > 0 && page.offsetHeight - pre.offsetHeight < scrollY + innerHeight)
    page.style.minHeight = Math.ceil(scrollY + innerHeight) + "px";
}

function releaseFoldSpace() {
  if (!page.style.minHeight) return;
  const bottom = Math.ceil(scrollY + innerHeight);
  if (bottom < parseFloat(page.style.minHeight))
    page.style.minHeight = scrollY > 0 ? bottom + "px" : "";
}
window.addEventListener("scroll", releaseFoldSpace, { passive: true });
window.addEventListener("resize", releaseFoldSpace);

window.imageDrag = imageDrag(page, () => sections, (key, index, beside, listItem) => {
  if (locked) return;
  commitField();
  notify("moveImage", { index, beside: beside ?? null, listItem: listItem ?? null }, key);
});
function removeField(keepFocus = false) {
  chapters.show(null);
  clearKeyboardPhoto();
  if (!active) return;
  const { host, field } = active;
  if (!keepFocus) active.root?.removeAttribute("contenteditable");
  active.events?.abort();
  active.articles?.forEach(article => delete article.dataset.bodyInput);
  if (active.titleInput) delete active.titleInput.dataset.titleInput;
  active.inlineBoundary?.remove();
  active.compositionBoundary?.remove();
  active.cleanup?.();
  if (active.tableCell) notify("tableCell", null);
  active = null;
  if (activeEquation) {
    activeEquation.preview?.remove();
    host.classList.remove("editing-equation");
    delete host.dataset.activeEquation;
    host.removeAttribute("aria-pressed");
    notify("closeEquation", activeEquation.id);
    activeEquation = null;
  } else {
    field.remove();
    if (host) host.hidden = false;
  }
}
// WebKit splits a block editing paragraph into sibling blocks on Return.
// Read those structural breaks without counting a trailing placeholder <br>.
function isParagraphRow(node) {
  return (
    node?.nodeType === Node.ELEMENT_NODE &&
    node.matches("div,h1,h2,h3,h4,h5,h6")
  );
}
// WebKit can split a mixed-script line inside its tracking span. That
// span is transparent to both the source and the caret's cloned prefix.
function* paragraphNodes(field) {
  for (const node of field.childNodes) {
    if (node.nodeType === Node.ELEMENT_NODE && node.matches(".han"))
      yield* paragraphNodes(node);
    else yield node;
  }
}
function paragraphText(field) {
  let previous;
  return Array.from(paragraphNodes(field), (row) => {
    if (row.hasAttribute?.("data-joined")) return "";
    // Return at the start of a run can leave plain text after the new div.
    const startsLine = previous && (isParagraphRow(row) || isParagraphRow(previous));
    previous = row;
    return (startsLine ? "\n" : "") + row.textContent;
  }).join("");
}
// Preserve the Markdown container on a newline typed inside a code line.
function codeSourceText(a, text) {
  if (!text.includes("\n")) return text;
  const newline = a.base.match(/\r\n|[\r\n]/)?.[0] ?? "\n";
  return text.replace(/\n/g, () => newline + (a.host.dataset.codePrefix ?? ""));
}
function valueOf(a) {
  if (activeEquation) return activeEquation.latex;
  if (!a.dirty)
    return a.host?.hasAttribute("data-blank-line") ? "" : a.base.slice(a.start, a.end);
  // In a plaintext-only field WebKit stores typed returns as text. Its final
  // <br> gives the empty insertion line height and has no source character.
  const value = liveText(a);
  if (a.host?.hasAttribute("data-code-line")) return codeSourceText(a, value);
  return a.tableCell ? encodeCell(value) : value;
}
function liveText(a) {
  let value = a.paragraphField ? paragraphText(a.field) : a.field.textContent;
  if (
    a.trailingFiller &&
    a.field.lastChild === a.trailingFiller &&
    value.endsWith("\n")
  )
    value = value.slice(0, -1);
  return value;
}
function sourceOf(a) {
  let value = valueOf(a);
  // Focusing or undoing the first input must leave the original entity intact.
  if (!value && a.host?.hasAttribute("data-blank-line")) return a.base;
  if (value && a.host?.hasAttribute("data-code-line")) {
    const newline = a.base.match(/\r\n|[\r\n]/)?.[0] ?? "\n";
    if (a.host.hasAttribute("data-code-needs-break")) value = newline + value;
    if (a.host.hasAttribute("data-code-suffix")) value += newline + a.host.dataset.codeSuffix;
  }
  return a.base.slice(0, a.start) + value + a.base.slice(a.end);
}
function commitField(keepFocus = false) {
  if (!active) return;
  const { section } = active;
  const source = sourceOf(active);
  removeField(keepFocus);
  if (section) section.source = source;
  else currentTitle = source;
  window.showManuscript(currentTitle, sections, locked, noteFields, collectionSource);
}
function rangeOf(el, section) {
  // In-place marker and table edits shift later Markdown ranges.
  const shift = active?.section === section && active.sourceShift;
  const offset = (position) => {
    const original = sourceOffset(section, +position);
    return shift && original > shift.start ? original + shift.delta : original;
  };
  return [offset(el.dataset.start), offset(el.dataset.end)];
}
function textPoint(run, offset) {
  const walker = document.createTreeWalker(run, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  if (!node) return [run, 0];
  while (offset > node.length) {
    const next = walker.nextNode();
    if (!next) return [node, node.length];
    offset -= node.length;
    node = next;
  }
  return [node, Math.max(0, offset)];
}
function textOffset(run, node, offset) {
  if (node === run.firstChild && node.nodeType === Node.TEXT_NODE) return offset;
  const range = document.createRange();
  range.selectNodeContents(run);
  range.setEnd(node, offset);
  return range.toString().length;
}
function isTextRun(run) {
  return run.firstChild?.nodeType === Node.TEXT_NODE || run.firstElementChild?.matches(".han");
}
function selectText(field, from, to = from) {
  if (!field.firstChild) field.append(document.createElement("br"));
  const range = document.createRange();
  if (isTextRun(field)) {
    range.setStart(...textPoint(field, from));
    range.setEnd(...textPoint(field, to));
  } else {
    range.setStart(field, 0);
    range.collapse(true);
  }
  const selection = getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}
const graphemes = new Intl.Segmenter();
const inlineMarkup = "strong,em,del,u,a,code";

function enclosingMarkup(leaf, section) {
  let range;
  for (
    let node = leaf;
    node?.parentElement?.matches(inlineMarkup);
    node = node.parentElement
  ) {
    const wrapper = node.parentElement;
    if (
      wrapper.closest("pre") ||
      [...wrapper.childNodes].some(
        (child) => child !== node && child !== active.field && child !== active.inlineBoundary,
      )
    )
      break;
    if (wrapper.hasAttribute("data-start")) range = rangeOf(wrapper, section);
  }
  return range;
}

function rangeBeforeField(section, start, source) {
  if (!start) return;
  const before = source.slice(0, start);
  const lineStart =
    Math.max(before.lastIndexOf("\n"), before.lastIndexOf("\r")) + 1;
  if (lineStart === start && start > 0) {
    const lastBreak = start - (before.endsWith("\r\n") ? 2 : 1);
    if (start < source.length) {
      const blank = leafAt(section, lastBreak);
      const boundary = /(?:\r\n|[\r\n])[ \t]*$/.exec(
        source.slice(0, lastBreak),
      );
      if (blank?.hasAttribute("data-paragraph-separator") && boundary)
        return [boundary.index, start];
    }
    return [lastBreak, start];
  }
  const prefix = before.slice(lineStart);
  if (
    prefix &&
    /^[ \t]*(?:(?:#{1,6}|>|[-+*](?: \[[ xX]\])?|\d+[.)])[ \t]+)?$/.test(prefix)
  )
    return [lineStart, start];

  // A space between two formatted elements can be a bare DOM text node.
  if (/[ \t]$/.test(prefix)) return [start - 1, start];

  // The character before this field can be inside a link or styled run.
  // Resolve it in the rendered line so a backspace cannot cut a link URL.
  const leaves = articleFor(section).querySelectorAll(
    "span[data-start],.nomi-math-block,img[data-start],hr[data-start]",
  );
  for (const leaf of Array.from(leaves).reverse()) {
    let [a, b] = rangeOf(leaf, section);
    if (a >= b || b > start || b <= lineStart || leaf.closest("table"))
      continue;
    if (leaf.matches("[data-formula],.nomi-math-block,img,hr")) return [a, b];
    if (!isTextRun(leaf)) continue;
    const code = leaf.closest("code");
    if (code && !code.closest("pre")) {
      const offset = source.slice(a, b).indexOf(leaf.textContent);
      if (offset >= 0) {
        a += offset;
        b = a + leaf.textContent.length;
      }
    }
    const last = graphemes.segment(source.slice(a, b)).containing(b - a - 1);
    if (!last) continue;
    const wrapper = last.index === 0 ? enclosingMarkup(leaf, section) : null;
    return wrapper ?? [a + last.index, b];
  }
}

// Merge the wrappers when deletion joins two identically marked words.
// Check both rendered wrappers so literal or escaped stars remain text.
function matchingEmphasisJoin(section, from, to) {
  const source = active.base;
  const closing = /([*_~]+)$/.exec(source.slice(0, from))?.[1];
  if (!closing || !source.startsWith(closing, to)) return;
  const wrappers = articleFor(section).querySelectorAll(
    "strong[data-start],em[data-start],del[data-start]",
  );
  let left, right;
  for (const node of wrappers) {
    const [a, b] = rangeOf(node, section);
    if (b === from && source.startsWith(closing, a)) left = node;
    if (
      a === to &&
      source.slice(a).match(/^[*_~]+/)?.[0] === closing &&
      source.slice(0, b).endsWith(closing)
    )
      right = node;
  }
  if (left && right && left.tagName === right.tagName)
    return [from - closing.length, to + closing.length];
}

// A Backspace selection belongs to the live editing field. Moving DOM focus
// to the image would dismiss the software keyboard and start the tap toolbar.
let keyboardPhoto = null;
function clearKeyboardPhoto() {
  if (!keyboardPhoto) return;
  releaseTools(keyboardPhoto);
  keyboardPhoto.setAttribute("aria-pressed", "false");
  keyboardPhoto = null;
  active?.field.classList.remove("photo-anchor");
}
document.addEventListener("click", clearKeyboardPhoto, true);

function selectPreviousPhoto(previous) {
  const photo = [...page.querySelectorAll(".manuscript-image img")].find(
    (img) => img.dataset.photo === previous.key,
  );
  if (!photo || !active || locked) return false;
  keyboardPhoto = photo;
  showTools(photo, {kind:"photo",keyboard:true,align:previous.image.allowsLayout ? previous.image.imageAlign ?? "center" : null,
    crop:previous.image.allowsLayout ? false : null, cropped:!!previous.image.imageCrop, caption:previous.image.allowsCaption},
    action=>{
      if (keyboardPhoto!==photo) return;
      if(action==="done") return clearKeyboardPhoto();
      if(action==="delete" || ["left","center","right"].includes(action)) {
        notify("imageAction",{action,keyboard:true},previous.key);
      } else if(action==="preview") {
        if (photo.naturalWidth) notify("imageAction",{action,width:photo.naturalWidth,height:photo.naturalHeight,crop:previous.image.imageCrop??null},previous.key);
      } else if(action==="crop" || action==="restore") {
        flushSync(()=>photo.click());
        window.runPhotoTool?.(action);
      } else {
        clearKeyboardPhoto();
        notify("imageAction",{action},previous.key);
      }
    });
  photo.setAttribute("aria-pressed", "true");
  active.field.classList.add("photo-anchor");
  return true;
}

// Swift removes a standalone blank paragraph or the image itself. Restore
// the insertion point in the same render, before WebKit drops keyboard focus.
function resumePhotoEditing({ key, index, caret, selected }) {
  const original = sections.find(s => s.editable && s.key === caret?.key);
  const next = sections[index]?.editable ? sections[index] : sections[index + 1];
  const prior = sections[index - 1];
  if (original) window.focusManuscriptAt(original.key, caret.location);
  else if (next?.editable) window.focusManuscriptAt(next.key, 0);
  else if (prior?.editable) window.focusManuscriptAt(prior.key, prior.source.length);
  else window.focusManuscriptEnd();
  if (selected && sections[index]?.key === key) selectPreviousPhoto(sections[index]);
}

function handlePhotoKey(event) {
  if (!keyboardPhoto || active?.input !== event.currentTarget) return false;
  const deletion = event.key === "Backspace" || event.key === "Delete" ||
    event.inputType === "deleteContentBackward" || event.inputType === "deleteContentForward";
  if (deletion && event.cancelable && !event.isComposing && !active.composing) {
    event.preventDefault();
    if (!event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const key = keyboardPhoto.dataset.photo;
      clearKeyboardPhoto();
      notify("imageAction", { action: "delete", keyboard: true }, key);
    }
    return true;
  }
  clearKeyboardPhoto();
  return false;
}

const listPrefix = /^( *)(?:([-+*])|([0-9]{1,9})([.)]))(?:[ \t]+|$)/;

function completedBlockMarker(caret) {
  if (!caret || caret.length) return false;
  const { source, location } = caret;
  const line = source.slice(source.lastIndexOf("\n", location - 1) + 1, location);
  if (/^#{1,6} $/.test(line)) return true;
  const match = listPrefix.exec(line);
  return match && match[1].length <= 3 && match[0] === line;
}

// Find the source boundary before the first visible glyph, including
// opening delimiters of nested marks such as **_text_**.
function beforeInlineMarkup({ host, section, start }) {
  let boundary = start;
  for (let node = host?.parentElement; node?.matches(inlineMarkup); node = node.parentElement) {
    if (node.querySelector("span[data-start]") !== host || !node.hasAttribute("data-start")) break;
    boundary = rangeOf(node, section)[0];
  }
  return boundary;
}

// A separator consumed by the list becomes an editable blank when the
// two sides are prose. Only remove that row, never extra authored lines.
function listProseBoundary(list, source, before) {
  let row = before ? list.previousElementSibling : list.nextElementSibling;
  if (before) {
    while (row?.matches("[data-blank-line]:not([data-paragraph-separator])"))
      row = row.previousElementSibling;
  }
  if (row?.dataset.listSeparator !== "prose") return null;
  // Uncommitted text in the current field shifts the following separator.
  const [saved] = rangeOf(row, active.section);
  const offset = before ? saved : saved + source.length - active.base.length;
  const start = source.lastIndexOf("\n", offset - 1) + 1;
  const end = source.indexOf("\n", offset);
  if (end < 0 || !/^[ \t]*\r?$/.test(source.slice(start, end))) return null;
  return [start, end + 1];
}

// Only rewrite consecutive siblings, leaving other lists and restarts alone.
function shiftOrderedSiblings(item, marker, tail, delta) {
  if (!marker[3] || !item.nextElementSibling || (delta < 0 && !item.previousElementSibling)) return tail;
  // Markdown also permits "1." on every item. Use the displayed ordinal
  // for the first sibling after the break when the writer used that form.
  const list = item.parentElement;
  const ordinal = list.start + Array.from(list.children).indexOf(item);
  let expected = Number(marker[3]) + 1;
  let cursor = 0, result = "";
  for (let row = item.nextElementSibling; row; row = row.nextElementSibling) {
    const end = tail.indexOf("\n", cursor);
    const line = tail.slice(cursor, end < 0 ? undefined : end + 1);
    const next = listPrefix.exec(line.trimEnd());
    if (!next || next[1] !== marker[1] || next[4] !== marker[4]) break;
    const repeated = marker[3] === "1" && next[3] === "1";
    if (!repeated && Number(next[3]) !== expected) break;
    if ((repeated && delta > 0) || expected + delta > 999999999) break;
    const number = repeated ? ordinal : expected + delta;
    result += next[1] + number + line.slice(next[1].length + next[3].length);
    cursor += line.length;
    if (repeated) break;
    expected++;
  }
  return result + tail.slice(cursor);
}

function handleListKey(event) {
  if (!event.cancelable || event.defaultPrevented || event.isComposing ||
      active?.input !== event.currentTarget || active.composing || !active.paragraphField)
    return false;
  const item = active.field.closest("li[data-start]");
  if (!item || item.classList.contains("task-list-item")) return false;
  const { source, location, length, key } = window.manuscriptSelection();
  const start = source.lastIndexOf("\n", location - 1) + 1;
  const end = source.indexOf("\n", location);
  const line = source.slice(start, end < 0 ? undefined : end).replace(/\r$/, "");
  const match = listPrefix.exec(line);
  if (!match || location < start + match[0].length || length ||
      rangeOf(item, active.section)[0] !== start + match[1].length)
    return false;

  const empty = !line.slice(match[0].length).trim();
  const backspace = event.key === "Backspace" || event.inputType === "deleteContentBackward";
  const newline = source.match(/\r?\n/)?.[0] ?? "\n";
  function replaceList(next, offset) {
    // At the very start Return inserts a blank *before* the current item.
    const after = !empty && !backspace && location > start + match[0].length;
    active.section.listEdit = { row: item, after };
    window.applyManuscriptFormat(source, next, offset, offset, key);
  }
  if (backspace && !empty) {
    const content = start + match[0].length;
    if (!item.parentElement.matches("article > :is(ol,ul)") ||
        location !== active.start || beforeInlineMarkup(active) !== content) return false;
    // A single newline would make the text a continuation of the previous
    // item. A following numbered item also needs a paragraph boundary.
    const list = item.parentElement;
    const left = !item.previousElementSibling && listProseBoundary(list, source, true);
    const right = !item.nextElementSibling && listProseBoundary(list, source, false);
    let before = source.slice(0, start);
    if (left) before = source.slice(0, left[0]) + source.slice(left[1], start);
    if (item.previousElementSibling && !/\n[ \t]*\r?\n$/.test(before)) before += newline;
    let rest = source.slice(content);
    if (right && right[0] === end + 1) {
      rest = source.slice(content, right[0]) + source.slice(right[1]);
    } else if (item.nextElementSibling && end >= 0 && listPrefix.test(source.slice(end + 1))) {
      rest = source.slice(content, end + 1) + newline + shiftOrderedSiblings(item, match, source.slice(end + 1), -1);
    }
    const offset = before.length + (location - content);
    event.preventDefault();
    replaceList(before + rest, offset);
    return true;
  }
  event.preventDefault();
  if (empty) {
    // Markdown joins sibling items even across several blank lines. A
    // standalone empty paragraph keeps the caret and subsequent text outside
    // both lists, including when the next ordered marker is greater than 1.
    if (item.previousElementSibling && item.nextElementSibling &&
        item.parentElement.matches("article > :is(ol,ul)") && end >= 0 &&
        listPrefix.test(source.slice(end + 1).split(/\r?\n/, 1)[0])) {
      const before = source.slice(0, start);
      const head = /\n[ \t]*\r?\n$/.test(before) ? before : before + newline;
      const next = head + "&nbsp;" + newline + newline + shiftOrderedSiblings(item, match, source.slice(end + 1), -1);
      replaceList(next, head.length);
      return true;
    }
    // Preserve a writable row before existing content. At the end of the
    // document removing the marker already leaves the caret on that row.
    const followsItem = end >= 0 && item.previousElementSibling;
    const separator = followsItem && !source.startsWith(newline, end + 1) ? newline : "";
    const offset = start + (followsItem ? newline.length : 0);
    replaceList(source.slice(0, start) + separator +
      source.slice(start + line.length), offset);
    return true;
  }
  // Markdown permits repeated "1." markers. Count rendered siblings at
  // this depth so that the saved number follows the one the writer sees.
  const list = item.parentElement;
  const marker = match[2] ?? (list.start + Array.from(list.children).indexOf(item) + 1) + match[4];
  const insert = newline + match[1] + marker + " ";
  const tail = line.slice(location - start);
  const split = /^(?:[*_~\x60]+|<\/u>|\]\([^\n]*\))+$/.test(tail)
    ? start + line.length : location;
  const offset = split + insert.length;
  const rest = end < 0 ? source.slice(split) : source.slice(split, end + 1) +
    shiftOrderedSiblings(item, match, source.slice(end + 1), 1);
  const next = source.slice(0, split) + insert + rest;
  replaceList(next, offset);
  return true;
}

// WebKit handles edits within a run. Its editing host ends at a formatted
// run or line boundary, even when the document continues on the other side.
function backspaceAcrossRuns(event) {
  if (
    !event.cancelable ||
    event.defaultPrevented ||
    event.isComposing ||
    active?.composing ||
    active?.input !== event.currentTarget ||
    !active.section ||
    active.tableCell
  )
    return;
  const selection = getSelection();
  if (!selection.isCollapsed || !active.field.contains(selection.focusNode))
    return;
  const { section, start } = active;
  const caret = activeTextRange();
  // A space typed after a bare marker can still be inside the editing field.
  if (handleListKey(event)) return;
  let deletion;
  let caretAfterDeletion;
  const previous = sections[sections.indexOf(section) - 1];
  if ((previous?.image || previous?.attachment) && !active.host?.closest("pre,table")) {
    const source = sourceOf(active);
    const blank = /^(?:[ \t\u00a0]|&nbsp;)*(\r\n|[\r\n]|$)/i.exec(source);
    if (blank && caret.location <= blank[0].length - blank[1].length) {
      if (!blank[1]) {
        // This row is a separate Markdown block. Only Swift can change block order.
        event.preventDefault();
        const keyboard = !!previous.image && selectPreviousPhoto(previous);
        notify("imageAction", { action: "removeParagraph", paragraph: section.key, keyboard }, previous.key);
        return;
      }
      if (previous.image) {
        event.preventDefault();
        section.source = source.slice(blank[0].length);
        notify("body", section.source, section.key);
        window.showManuscript(currentTitle, sections, locked, noteFields, collectionSource);
        window.focusManuscriptAt(section.key, 0);
        selectPreviousPhoto(previous);
        return;
      }
      deletion = [0, blank[0].length];
    }
  }
  if (!deletion && caret.location === start) {
    if (active.host?.hasAttribute("data-code-line")) {
      const previous = active.host.previousElementSibling;
      if (!previous) return;
      const end = rangeOf(previous, section)[1];
      deletion = [end, start];
    }
    const boundary = beforeInlineMarkup(active);
    // At the first visible glyph, including a marked run, keep the entire paragraph.
    if (boundary === 0 && previous?.image && active.paragraphField &&
        !locked && selectPreviousPhoto(previous)) {
      event.preventDefault();
      return;
    }
    deletion ??= rangeBeforeField(section, boundary, active.base);
    if (deletion && active.host?.hasAttribute("data-blank-line") && !valueOf(active)) {
      const separator = active.host.previousElementSibling;
      const newline = /^(?:\r\n|[\r\n])/.exec(active.base.slice(active.end));
      if (newline && separator?.matches("p + [data-list-separator]")) {
        // The first empty line belongs to Markdown. Backspace on the
        // first writable line returns to prose, leaving that separator.
        deletion[1] = rangeOf(separator, section)[0];
      } else if (newline && separator?.matches(":is(ol,ul) + [data-paragraph-separator]")) {
        // Removing the list delimiter would turn the next paragraph into
        // a lazy continuation of the last item. Delete only the writable row.
        caretAfterDeletion = deletion[0];
        // Deleting the sole empty paragraph between two lists rejoins
        // their items with just the existing final line ending.
        const following = active.field.nextElementSibling;
        const betweenLists = following?.matches("[data-list-separator]") &&
          following.nextElementSibling?.matches("ol,ul");
        deletion = [betweenLists ? caretAfterDeletion : start, active.end + newline[0].length];
      } else {
        // A placeholder has no visible characters to carry into the joined row.
        deletion[1] = active.end;
      }
    }
    if (deletion)
      deletion = matchingEmphasisJoin(section, ...deletion) ?? deletion;
  } else if (active.host?.parentElement?.matches(inlineMarkup)) {
    const value = valueOf(active);
    if (
      caret.location === start + value.length &&
      graphemes.segment(value).containing(0)?.segment === value
    ) {
      deletion = enclosingMarkup(active.host, section);
      if (deletion) deletion[1] += value.length - (active.end - start);
    }
  }
  if (!deletion) return;
  const [from, to] = deletion;
  event.preventDefault();
  const source = sourceOf(active);
  const removed = source.slice(from, to);
  section.source = source.slice(0, from) + source.slice(to);
  window.showManuscript(currentTitle, sections, locked, noteFields, collectionSource);
  const position = caretAfterDeletion ?? from;
  window.focusManuscriptAt(section.key, position);
  // Give the new editing host the actual deleted selection. WebKit then
  // owns this edit and its native undo, even when it joined two paragraphs.
  const { field, start: fieldStart } = active;
  const offset = position - fieldStart;
  const text = valueOf(active);
  const deleted = document.createElement("span");
  deleted.contentEditable = "false";
  deleted.textContent = removed;
  // Deleting the only child of a shared blank row lets WebKit prune the
  // field and adjacent Markdown nodes. Keep its <br> and a text sibling.
  // Clear the sibling before serialization, retaining the node for Undo.
  const guard = active.root && field.matches(".blank-field") && !text
    ? document.createTextNode("\u200b") : null;
  if (guard) {
    field.firstElementChild.prepend(deleted, guard);
    active.undoGuard = guard;
  } else {
    (active.headingLine ?? field).replaceChildren(
      document.createTextNode(text.slice(0, offset)),
      deleted,
      document.createTextNode(text.slice(offset)),
    );
  }
  const range = document.createRange();
  range.selectNode(deleted);
  selection.removeAllRanges();
  selection.addRange(range);
  const success = document.execCommand("delete");
  if (guard) {
    guard.data = "";
    delete active.undoGuard;
    selectText(field.firstElementChild ?? field, 0);
  }
  if (!success || field.contains(deleted)) {
    // Some input methods disallow a nested editing command during beforeinput.
    deleted.remove();
    active.dirty = true;
    notify("body", sourceOf(active), section.key);
  }
  if (active.root) return;
  // iOS can send the next Backspace to the new field without performing
  // its default deletion while the keyboard switches editing hosts.
  field.addEventListener(
    "keydown",
    (next) => {
      if (
        next.key === "Backspace" &&
        !next.defaultPrevented &&
        !next.isComposing &&
        !next.metaKey &&
        !next.ctrlKey &&
        !next.altKey &&
        document.execCommand("delete")
      )
        next.preventDefault();
    },
    { once: true },
  );
}
// Structural Markdown whitespace has no independent insertion point.
function focusBesideSeparator(section, spacer, preferPrevious, x) {
  const positions = [
    ...articleFor(section).querySelectorAll(
      "span[data-start], [data-blank-line], .nomi-math-block",
    ),
  ].filter(
    (node) =>
      !node.hasAttribute("data-paragraph-separator") &&
      !node.parentElement.closest("[data-formula],.nomi-math-block"),
  );
  const before = positions.findLast(
    (node) =>
      node.compareDocumentPosition(spacer) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
  const after = positions.find(
    (node) =>
      node.compareDocumentPosition(spacer) & Node.DOCUMENT_POSITION_PRECEDING,
  );
  const target = preferPrevious ? (before ?? after) : (after ?? before);
  if (!target) return;
  let leaf = target;
  let [from, to] = rangeOf(leaf, section);
  let offset = target === before ? to : from;
  if (Number.isFinite(x)) {
    const boxes = target.getClientRects();
    const box = target === before ? boxes[boxes.length - 1] : boxes[0];
    if (box) {
      const caret = document.caretRangeFromPoint(x, (box.top + box.bottom) / 2);
      const hit =
        caret && renderedPoint(caret.startContainer, caret.startOffset);
      if (hit?.section === section) {
        leaf = caret.startContainer.parentElement.closest("span[data-start]");
        [from, to] = rangeOf(leaf, section);
        offset = Math.min(to, hit.position);
      }
    }
  }
  const cell = leaf.closest("td,th");
  if (cell && openCell(cell, section, offset)) return;
  openField(
    leaf,
    section,
    from,
    to,
    offset,
    offset,
    leaf.matches("[data-formula],.nomi-math-block"),
  );
}
function updateHeadingHint() {
  if (!active?.headingLine) return;
  const { field, headingLine, composing } = active;
  const selection = getSelection();
  const empty =
    document.activeElement === field &&
    !composing &&
    !field.classList.contains("heading-fragment") &&
    selection.isCollapsed &&
    (headingLine.contains(selection.focusNode) ||
      (selection.focusNode === field && selection.focusOffset === 0)) &&
    !headingLine.textContent;
  if (empty) field.dataset.headingHint = headingLine.tagName;
  else delete field.dataset.headingHint;
}

// A note may have several consecutive Markdown blocks with different IDs.
// The document title can join only the first contiguous group of text blocks.
// Keep properties, attachments and controls outside the editable range.
function bodyInputRoot(field) {
  const editingTitle = !active.section;
  const article = editingTitle ? field.nextElementSibling : field.closest("article");
  if (!article?.matches("article") || field.closest("blockquote,.task-list-item")) return null;
  let first = article;
  while (first.previousElementSibling?.matches("article")) first = first.previousElementSibling;
  const articles = [];
  for (let node = first; node?.matches("article"); node = node.nextElementSibling)
    articles.push(node);
  if (!articles.some(node => node.querySelector("li:not(.task-list-item)"))) return null;
  active.articles = articles;
  articles.forEach(node => node.dataset.bodyInput = "");
  const title = editingTitle ? field : first.previousElementSibling;
  if (editingTitle || title?.id === "title") {
    active.titleInput = title;
    title.dataset.titleInput = "";
    return page;
  }
  return articles.length === 1 ? article : page;
}

function openField(
  host,
  section,
  start,
  end,
  cursor,
  selectionEnd = cursor,
  formula = false,
) {
  // Only the title may edit without an owning body block. The hit-tested
  // glyph and its source range must always belong to the same document node.
  if (locked || (!section && host?.id !== "title")) return;
  if (host?.hasAttribute("data-paragraph-separator") && section) {
    focusBesideSeparator(section, host, false);
    return;
  }
  const base = section ? section.source : currentTitle;
  if (formula) {
    const raw = base.slice(start, end);
    const delimiters =
      /^(\$\$|\$|\\\(|\\\[)([\s\S]*?)(\$\$|\$|\\\)|\\\])$/.exec(raw);
    if (!delimiters || !section || !host) return;
    start += delimiters[1].length;
    end -= delimiters[3].length;
    // Preserve the surrounding line breaks of a display equation in Markdown.
    if (host.matches(".nomi-math-block")) {
      const body = base.slice(start, end);
      start += /^\r?\n/.exec(body)?.[0].length ?? 0;
      end -= /\r?\n$/.exec(base.slice(start, end))?.[0].length ?? 0;
    }
    const latex = base.slice(start, end);
    active = { host, field: host, section, start, end, base };
    activeEquation = { id: ++equationID, latex };
    host.dataset.activeEquation = "";
    host.setAttribute("aria-pressed", "true");
    notify("edit", start, section.key);
    notify("undo", false);
    notify(
      "equation",
      {
        ...activeEquation,
        mathML: host.querySelector("math")?.outerHTML ?? "",
        before: base.slice(0, start),
        after: base.slice(end),
      },
      section.key,
    );
    return;
  }
  // After a closing Markdown delimiter the insertion point can have no leaf.
  const line =
    !host && section && start === end
      ? leafAt(section, start)?.closest("p,h1,h2,h3,h4,h5,h6,li")
      : null;
  const continuation =
    line && rangeOf(line, section)[1] === start ? line : null;
  const heading =
    section && (host ?? continuation)?.closest("h1,h2,h3,h4,h5,h6");
  chapters.reveal(host ?? continuation);
  const paragraphField = section && !host?.closest("pre,table");
  const field = document.createElement(paragraphField ? "section" : "span");
  field.className = "source-field";
  field.contentEditable = "plaintext-only";
  field.setAttribute("role", "textbox");
  field.setAttribute(
    "aria-label",
    section ? (english ? "Body" : "正文") : english ? "Title" : "标题",
  );
  const blankLine = host?.hasAttribute("data-blank-line") ?? false;
  const afterList = blankLine && start === base.length && host.previousElementSibling?.matches("ul,ol");
  field.textContent = blankLine ? "" : base.slice(start, end);
  const prose = paragraphField && !heading && !host?.closest("code");
  if (prose && host?.querySelector(":scope > .han") && host.textContent === field.textContent) {
    field.replaceChildren(...Array.from(host.childNodes, (node) => node.cloneNode(true)));
  }
  if (prose && host?.matches(".han")) field.classList.add("han");
  if (paragraphField) field.classList.add("paragraph-field");
  // Nest the field inside an identical heading/paragraph style when the
  // entire element (such as the title) is the editing target.
  if (host) {
    const css = getComputedStyle(host);
    for (const prop of [
      "font-family",
      "font-size",
      "font-weight",
      "font-style",
      "line-height",
      "display",
      "margin",
      "padding",
    ]) {
      // A Han-only field can become mixed while typing. Let its class
      // choose the font instead of freezing PingFang for future Latin text.
      if (prop === "font-family" && prose) continue;
      field.style.setProperty(prop, css.getPropertyValue(prop));
    }
    host.after(field);
    host.hidden = true;
  } else {
    const article = articleFor(section);
    if (line?.matches("article>p") && rangeOf(line, section)[0] === start) {
      // The opening delimiter has no text node at the start of a paragraph.
      field.style.display = "inline";
      line.prepend(field);
    } else if (continuation) {
      field.style.display = "inline";
      // A closing link, emphasis or code delimiter has no editable glyph.
      // Type after its styling, inside the same paragraph or list item.
      continuation.append(field);
    } else {
      const next = Array.from(article.children).find(
        (el) =>
          el.hasAttribute("data-start") && rangeOf(el, section)[0] >= start,
      );
      article.insertBefore(field, next ?? null);
    }
  }
  const headingLine = heading ? document.createElement(heading.tagName) : null;
  const initialRow =
    headingLine ?? (blankLine ? document.createElement("div") : null);
  if (initialRow) {
    initialRow.append(...field.childNodes);
    if (!initialRow.firstChild) initialRow.append(document.createElement("br"));
    field.append(initialRow);
  }
  if (headingLine) {
    field.classList.add("heading-field");
    field.addEventListener("focus", updateHeadingHint);
    field.addEventListener("blur", () => delete field.dataset.headingHint);
    if (!host) field.classList.add("after-mark");
    if (!host || heading.querySelectorAll("span[data-start]").length > 1)
      field.classList.add("heading-fragment");
  }
  if (blankLine) {
    field.classList.add("blank-field");
    field.style.removeProperty("padding");
    field.style.removeProperty("line-height");
  }
  const bodyFragment = prose && field.parentElement.matches("article>p");
  const joinsMarkup = bodyFragment && !!field.nextElementSibling?.matches(":not(br)");
  const inline = getComputedStyle(field).display === "inline";
  if (!field.firstChild) {
    field.append(document.createElement("br"));
    if (inline) field.classList.add("empty-inline");
  }
  active = {
    host,
    section,
    field,
    start,
    end,
    base,
    headingLine,
    paragraphField,
    dirty: false,
  };
  // An inline editing host can receive a second newline from WebKit solely
  // to paint its trailing empty line. Remember that node so the saved text
  // omits the filler without disturbing WebKit selection or native undo.
  const beforeField = base.slice(0, start);
  const linePrefix = beforeField.slice(
    Math.max(beforeField.lastIndexOf("\n"), beforeField.lastIndexOf("\r")) + 1,
  );
  const precedingLineHasText = /\S[^\S\r\n]*(?:\r\n|[\r\n])[ \t]*$/.test(
    beforeField,
  );
  const structural = !!heading || !!(host ?? continuation)?.closest("blockquote,li");
  // Markdown also accepts an empty "4." without a trailing space. Only
  // supply its separator when text is entered, never on focus or blur.
  const bareItem = start === end && host?.parentElement?.matches("li") &&
    listPrefix.exec(linePrefix)?.[0] === linePrefix && !/[ \t]$/.test(linePrefix);
  const terminatedBlank = blankLine && /[\r\n]/.test(base.charAt(end));
  let previousLength = end - start;
  let replacedLength = 0;
  // WebKit confines the keyboard's floating caret to the focused editing
  // host. Share that host across list items and prose, but keep one source
  // field for serialization, IME and the existing structural commands.
  const root = prose || !section ? bodyInputRoot(field) : null;
  if (root) {
    active.root = root;
    root.contentEditable = "plaintext-only";
    active.events = new AbortController();
  }
  // At the first character of a new style WebKit can insert into the
  // preceding span, even with a collapsed range inside the live field.
  // Give the two positions a DOM boundary without adding a source glyph.
  const listItem = root && inline && !blankLine && field.closest("li");
  const styleBoundary = root && inline && linePrefix && !blankLine &&
    !(listItem && listItem.querySelector("span[data-start]") === host) &&
    ((host ?? field).previousElementSibling?.matches(inlineMarkup) || field.closest(inlineMarkup));
  // An empty item needs the boundary before WebKit starts the next IME
  // transaction. On a populated item the same box shifts native word selection.
  function syncStartBoundary(empty = field.classList.contains("empty-inline")) {
    const needed = styleBoundary || (listItem && (active.composing || empty));
    if (!needed) {
      active.inlineBoundary?.remove();
      active.inlineBoundary = null;
      return;
    }
    if (active.inlineBoundary) return;
    const boundary = document.createElement("span");
    boundary.contentEditable = "false";
    boundary.style.display = "inline-block";
    field.before(boundary);
    active.inlineBoundary = boundary;
  }
  syncStartBoundary();
  const input = root ?? field;
  active.input = input;
  const on = (name, listener) => input.addEventListener(name, listener, {
    signal: active.events?.signal,
  });
  function splitTitle(event) {
    if (section || event.isComposing || active.composing || !event.cancelable) return;
    event.preventDefault();
    const body = sections.find((item) => item.editable);
    if (!body) return;
    const text = valueOf(active);
    const { location, length } = fieldTextRange();
    const suffix = text.slice(location + length);
    currentTitle = text.slice(0, location);
    notify("title", currentTitle);
    if (suffix) {
      body.source = suffix + (body.source ? "\n\n" : "") + body.source;
      notify("body", body.source, body.key);
    }
    window.showManuscript(currentTitle, sections, locked, noteFields, collectionSource);
    window.focusManuscriptAt(body.key, 0);
  }
  on("beforeinput", (event) => {
    if (event.defaultPrevented || handlePhotoKey(event)) return;
    if (!section && (event.inputType === "insertParagraph" || event.inputType === "insertLineBreak"))
      return splitTitle(event);
    // A block editing host lets WebKit split a paragraph into styleable rows.
    // Keep inline neighbours in place outside the native Return operation.
    if (
      paragraphField &&
      !event.isComposing &&
      (event.inputType === "insertParagraph" ||
        event.inputType === "insertLineBreak")
    ) {
      if (heading) chapters.startParagraph();
      if (handleListKey(event)) return;
      if (event.cancelable && !active.composing && event.inputType==="insertParagraph" &&
          field.closest("p,h1,h2,h3,h4,h5,h6")?.style.textAlign) {
        const {source,location,length,key}=window.manuscriptSelection();
        const prefix=source.slice(source.lastIndexOf("\n",location-1)+1,location).match(/^(?:> ?)*\[\]\(#nomi-align\/(?:center|right)\)/)?.[0]??"";
        const split=heading?"\n\n":"\n"+prefix;
        const offset=location+split.length;
        event.preventDefault();
        window.applyManuscriptFormat(source,source.slice(0,location)+split+source.slice(location+length),offset,offset,key);
        return;
      }
      if (root && event.cancelable && !active.composing) {
        // A native split in a shared host clones the field into a sibling
        // outside its source range. Split the source at the caret instead.
        const { source, location, length, key } = window.manuscriptSelection();
        const newline = source.match(/\r?\n/)?.[0] ?? "\n";
        const split = afterList && !previousLength ? newline + newline : newline;
        const next = source.slice(0, location) + split + source.slice(location + length);
        const offset = location + split.length;
        event.preventDefault();
        window.applyManuscriptFormat(source, next, offset, offset, key);
        return;
      }
      field.classList.add("splitting");
      // The iOS keyboard sends insertLineBreak to plaintext-only hosts.
      // Use WebKit's undoable paragraph split so caret filler newlines
      // cannot occupy a second visual row.
      if (event.inputType === "insertLineBreak" && event.cancelable &&
          active?.field === field && !active.composing &&
          (bodyFragment || (blankLine && !structural)) &&
          document.execCommand("insertParagraph")) {
        event.preventDefault();
        return;
      }
    }
    if (event.inputType === "deleteContentBackward") backspaceAcrossRuns(event);
    if (event.defaultPrevented || active?.field !== field) return;
    replacedLength = getSelection().toString().length;
    // WebKit prunes the entire inline wrapper and its hidden source when
    // deleting the final character in an editable list item or paragraph.
    // Keep the live run in place for the next Backspace or IME session.
    if (root && event.cancelable && !event.isComposing && !active.composing &&
        event.inputType.startsWith("delete") && !field.querySelector('[contenteditable="false"]')) {
      const value = valueOf(active);
      const { location, length } = fieldTextRange();
      if (!section && !length && ((event.inputType.endsWith("Backward") && !location) ||
          (event.inputType.endsWith("Forward") && location === value.length))) {
        event.preventDefault();
        return;
      }
      const last = event.inputType === "deleteContentBackward" ? location === active.start + value.length :
        event.inputType === "deleteContentForward" && location === active.start;
      if (value && ((location === active.start && length === value.length) ||
          (!length && last && graphemes.segment(value).containing(0)?.segment === value))) {
        event.preventDefault();
        if (bodyFragment && !linePrefix && !joinsMarkup) {
          const source = sourceOf(active);
          const next = source.slice(0, active.start) + source.slice(active.start + value.length);
          window.applyManuscriptFormat(source, next, active.start, active.start, section.key);
          return;
        }
        if (listItem) syncStartBoundary(true);
        field.replaceChildren(document.createElement("br"));
        selectText(field, 0);
        recordInput(event);
      }
    }
  });
  on("compositionstart", () => {
    clearKeyboardPhoto();
    if (active?.field === field) {
      active.composing = true;
      // Replacing a whole marked run can prune the editing field and its
      // hidden Markdown host. Bound both ends for the duration of the IME
      // transaction, then restore the ordinary caret stops.
      if (listItem && !active.compositionBoundary) {
        syncStartBoundary();
        active.compositionBoundary = active.inlineBoundary.cloneNode();
        field.after(active.compositionBoundary);
      }
      updateHeadingHint();
    }
  });
  on("compositionend", () => {
    if (active?.field === field) {
      active.composing = false;
      if (active.compositionBoundary) {
        active.compositionBoundary.remove();
        active.compositionBoundary = null;
        syncStartBoundary();
        // Each composition can leave a caret-only break. The next candidate
        // would push it onto a visible second line. Never remove marked text.
        if (field.textContent) {
          while (field.lastChild?.nodeName === "BR") field.lastChild.remove();
          if (!field.firstElementChild)
            field.classList.toggle("han", hanRun.exec(field.textContent)?.[0] === field.textContent);
        }
      }
      updateHeadingHint();
    }
  });
  on("input", recordInput);
  function recordInput(event) {
    if (active?.field !== field) return;
    if (active.undoGuard) active.undoGuard.data = "";
    field.classList.remove("splitting");
    updateHeadingHint();
    const last = field.lastChild;
    if (
      (event.inputType === "insertParagraph" ||
        event.inputType === "insertLineBreak") &&
      last?.nodeType === Node.TEXT_NODE &&
      last.data === "\n" &&
      field.textContent.length === previousLength - replacedLength + 2
    )
      active.trailingFiller = last;
    active.dirty = true;
    if (prose && !field.firstElementChild && !event.isComposing) {
      const text = field.textContent;
      field.classList.toggle("han", hanRun.exec(text)?.[0] === text);
    }
    // Deleting the last glyph can leave two caret placeholders in an
    // inline field. A single placeholder keeps the next Return on its row.
    if (bodyFragment && !event.isComposing && field.childNodes.length === 2 &&
        field.firstChild.nodeName === "BR" && last.nodeName === "BR")
      last.remove();
    if (paragraphField && field.firstElementChild) {
      // Style WebKit's native paragraph splits without replacing its editing
      // nodes, selection or undo history.
      let lineText = linePrefix;
      let previousHasText = precedingLineHasText;
      let previousRow = null;
      for (const row of paragraphNodes(field)) {
        if (row.nodeType === Node.TEXT_NODE) {
          // At the beginning of a run WebKit may put unwrapped text
          // after the newly inserted block, with no div to style above it.
          if (!structural) previousRow?.setAttribute("data-before-text", "");
          previousRow = null;
          lineText = isParagraphRow(row.previousSibling)
            ? row.textContent
            : lineText + row.textContent;
        } else if (isParagraphRow(row)) {
          // Backspace can leave an empty div before the joined text. A
          // real empty line still contains a placeholder br. Keep the
          // node for undo and mark it for the selection range clones too.
          if (bodyFragment) {
            const joined = !row.firstChild && !!row.nextSibling;
            row.toggleAttribute("data-joined", joined);
            if (joined) continue;
          }
          if (row !== field.firstChild) {
            previousHasText = !!lineText.trim();
            lineText = "";
          }
          lineText += row.textContent;
          row.removeAttribute("data-before-text");
          row.toggleAttribute("data-prose-row", !structural && row !== field.firstChild);
          previousRow = row;
          row.toggleAttribute(
            "data-paragraph-separator",
            structural && previousHasText &&
              !lineText.trim() &&
              (!!row.nextSibling || terminatedBlank),
          );
        }
      }
    }
    const value = valueOf(active);
    if (bodyFragment) {
      // A block already ends the line. Keep the following saved gap.
      field.toggleAttribute("data-ends-block", isParagraphRow(last));
      field.toggleAttribute("data-inline-head", !!linePrefix.trim() && value.startsWith("\n"));
    }
    // Keep the empty row free of extra breaks, including after undo. A
    // nonempty paragraph needs a separator to escape Markdown list parsing.
    if (afterList && !!previousLength !== !!value) {
      active.base = value ? base + (base.match(/\r?\n$/)?.[0] ?? "\n") : base;
      active.start = active.end = active.base.length;
    }
    if (bareItem) {
      const needsSpace = /^[^ \t]/.test(value);
      if (needsSpace !== (active.start > start)) {
        active.base = needsSpace ? beforeField + " " + base.slice(start) : base;
        active.start = active.end = start + (needsSpace ? 1 : 0);
        active.sourceShift = needsSpace ? { start, delta: 1 } : null;
      }
    }
    previousLength = value.length;
    if (inline) field.classList.toggle("empty-inline", previousLength === 0);
    if (listItem) syncStartBoundary();
    replacedLength = 0;
    notify(section ? "body" : "title", sourceOf(active), section?.key ?? "");
    notify("undo", document.queryCommandEnabled("undo"));
    const lineBreak =
      event.inputType === "insertParagraph" ||
      event.inputType === "insertLineBreak";
    if (
      section &&
      !active.tableCell &&
      !host?.closest("pre") &&
      !active.composing &&
      !event.isComposing &&
      (lineBreak || /^\s$/.test(event.data ?? "")) &&
      // Splitting before inline Markdown needs a new run in the same line
      // as its formatted suffix.
      ((lineBreak && joinsMarkup) ||
        /(?:\$[^$\n]+\$|\\[()[\]])/.test(value) ||
        (event.data === " " && !field.closest("code,li") &&
          completedBlockMarker(window.manuscriptSelection())))
    ) {
      const caret = window.manuscriptSelection();
      commitField();
      window.focusManuscriptAt(caret.key, caret.location);
    }
  }
  on("keydown", (event) => {
    if (handlePhotoKey(event)) return;
    if (event.key === "Enter" && !event.shiftKey && !event.altKey &&
        !event.metaKey && !event.ctrlKey && handleListKey(event)) return;
    if (
      event.key === "Backspace" &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey
    )
      backspaceAcrossRuns(event);
    if (!section && event.key === "Enter") splitTitle(event);
  });
  input.focus({ preventScroll: true });
  selectText(initialRow ?? field, cursor - start, selectionEnd - start);
  field.closest(".code-section")?.dispatchEvent(new Event("select-tools"));
  chapters.show(heading);
  updateHeadingHint();
  notify("edit", { pointSize: parseFloat(getComputedStyle(field).fontSize) }, section?.key ?? "");
  notify("undo", document.queryCommandEnabled("undo"));
}
window.updateManuscriptEquation = (id, latex) => {
  if (id !== activeEquation?.id) return;
  activeEquation.latex = latex;

  // While an expression is incomplete, keep its last typeset preview.
  try {
    const html = katex.renderToString(latex, {
      displayMode: active.host.matches(".nomi-math-block"),
      output: "mathml",
      throwOnError: true,
      trust: false,
      maxExpand: 200,
      maxSize: 10,
    });
    if (!activeEquation.preview) {
      activeEquation.preview = document.createElement("span");
      activeEquation.preview.className = "equation-preview";
      active.host.append(activeEquation.preview);
      active.host.classList.add("editing-equation");
    }
    activeEquation.preview.innerHTML = html;
    return activeEquation.preview.querySelector("math")?.outerHTML;
  } catch {
    /* Continue editing incomplete LaTeX. */
  }
};
function articleFor(section) {
  return page.querySelector(
    `article[data-section="${sections.indexOf(section)}"]`,
  );
}
function leafAt(section, from, to = from) {
  const article = articleFor(section);
  const nodes = Array.from(article.querySelectorAll("[data-start][data-end]"));
  return nodes.reverse().find((node) => {
    const [a, b] = rangeOf(node, section);
    return a <= from && b >= to;
  });
}
function cellModel(cell, section) {
  const table = cell.closest("table");
  if (!table.parentElement.parentElement.matches("article")) return null;
  const [start, end] = rangeOf(table, section);
  return readTable(section.source, start, end);
}

function openCell(cell, section, position, selectionEnd = position) {
  const model = cellModel(cell, section);
  if (!model) return false;
  const row = cell.parentElement.rowIndex;
  const column = cell.cellIndex;
  const value = model.rows[row]?.[column];
  // GFM may synthesize empty trailing cells. Materialize their delimiters
  // before editing so typing cannot spill into the following row.
  if (!value) {
    const cells = model.rows[row];
    if (!cells) return false;
    const prefix = section.source.slice(model.start, model.gridStart);
    const lines = section.source
      .slice(model.gridStart, model.end)
      .split(model.newline);
    const index = row === 0 ? 0 : row + 1;
    lines[index] =
      "| " +
      model.divider.map((_, i) => cells[i]?.value ?? "").join(" | ") +
      " |";
    replaceTable(section, model, {
      text: prefix + lines.join(model.newline),
      row,
      column,
    });
    return true;
  }
  openField(
    cell.querySelector(".cell-content"),
    section,
    value.from,
    value.to,
    position ?? value.to,
    selectionEnd ?? value.to,
  );
  if (decodeCell(value.value) !== value.value) {
    active.field.textContent = decodeCell(value.value);
    const toFieldOffset = (offset) =>
      decodeCell(
        value.value.slice(0, Math.max(0, (offset ?? value.to) - value.from)),
      ).length;
    selectText(
      active.field,
      toFieldOffset(position),
      toFieldOffset(selectionEnd),
    );
  }
  active.tableCell = true;
  active.field.style.fontWeight = "inherit";
  active.field.enterKeyHint = "next";
  notify("tableCell", model.headers);
  const table = cell.closest("table");
  function currentModel() {
    const latest = sourceOf(active);
    return readTable(
      latest,
      model.start,
      model.end + latest.length - active.base.length,
    );
  }
  function changeTable(updated, change) {
    if (!change) return;
    section.source = sourceOf(active);
    replaceTable(section, updated, change);
  }
  const actions = {
    edit(axis, operation, destination) {
      const updated = currentModel();
      if (!updated) return;
      const count =
        axis === "row" ? updated.rows.length : updated.divider.length;
      if (count === 1 && operation === "delete") return actions.whole("delete");
      changeTable(
        updated,
        adjustTable(updated, row, column, axis, operation, destination),
      );
    },
    advance(backward, exitEmptyRow) {
      const updated = currentModel();
      if (!updated) return;
      const cols = updated.divider.length;
      const lastRow = updated.rows.length - 1;
      if (
        exitEmptyRow &&
        row === lastRow &&
        lastRow > 0 &&
        updated.rows[row].every((c) => !c.value)
      ) {
        const change = adjustTable(updated, row, column, "row", "delete");
        changeTable(updated, { text: change.text, exit: true });
        return;
      }
      const index = row * cols + column + (backward ? -1 : 1);
      if (index < 0) return;
      if (index >= updated.rows.length * cols) {
        changeTable(updated, {
          ...adjustTable(updated, row, column, "row", "after"),
          column: 0,
        });
      } else {
        changeTable(updated, {
          text: sourceOf(active).slice(updated.start, updated.end),
          row: Math.floor(index / cols),
          column: index % cols,
        });
      }
    },
    whole(operation) {
      const updated = currentModel();
      if (!updated || locked) return;
      if (operation === "headerRow" || operation === "headerColumn") {
        const axis = operation === "headerRow" ? "row" : "column";
        const { headers, prefix } = toggleTableHeader(updated, axis);
        const delta = prefix.length - updated.headerPrefix.length;
        // Keep the keyboard, marked text, native selection and menu alive.
        active.base = active.base.slice(0, model.start) +
          prefix + active.base.slice(model.start + updated.headerPrefix.length);
        section.source = active.base;
        active.start += delta;
        active.end += delta;
        model.end += delta;
        active.sourceShift ??= { start: model.start, delta: 0 };
        active.sourceShift.delta += delta;
        table.dataset.headers = headers;
        notify("body", sourceOf(active), section.key);
        notify("tableCell", headers);
        return;
      }
      if (operation === "delete") {
        changeTable(updated, { text: "", exit: true });
        return;
      }
      // Copy only the rendered cell contents. Handles, editing hosts and
      // source offsets belong to this editor, not the receiving application.
      const clone = table.cloneNode(true);
      for (const control of clone.querySelectorAll(
        ".table-handle,.source-field",
      ))
        control.remove();
      const edited =
        clone.rows[row].cells[column].querySelector(".cell-content");
      edited.hidden = false;
      if (active.dirty) {
        edited.replaceChildren();
        active.field.innerText.split("\n").forEach((line, index) => {
          if (index) edited.append(document.createElement("br"));
          edited.append(line);
        });
      }
      for (const element of [clone, ...clone.querySelectorAll("*")]) {
        for (const attr of [...element.attributes])
          element.removeAttribute(attr.name);
      }
      const plain = clone.cloneNode(true);
      // MathML contains both the rendered glyphs and their LaTeX source.
      for (const math of plain.querySelectorAll("math"))
        math.replaceWith(
          math.querySelector("annotation")?.textContent ?? math.textContent,
        );
      for (const br of plain.querySelectorAll("br")) br.replaceWith("\n");
      const rows = Array.from(plain.rows, (tr) =>
        Array.from(tr.cells, (td) => td.textContent),
      );
      if (operation === "convert") {
        const text = rows.map((row) => row.join("\t")).join(updated.newline);
        changeTable(updated, { text, exit: true });
      } else if (operation === "copy" || operation === "share") {
        notify("tableTransfer", {
          operation,
          html: clone.outerHTML,
          text: delimitedTable(rows, "\t"),
          markdown: sourceOf(active).slice(updated.start, updated.end),
        });
      }
    },
  };
  active.tableActions = actions;
  active.cleanup = tableControls(
    cell,
    english,
    (axis, button) => {
      const rect = button.getBoundingClientRect();
      active.tableMenu = ++tableMenuID;
      button.dataset.menuId = active.tableMenu;
      notify("tableMenu", {
        id: active.tableMenu,
        axis,
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
      });
    },
    (axis, to) => actions.edit(axis, "move", to),
    (phase) => notify("tableDragFeedback", phase),
  );
  active.field.addEventListener("paste", (event) => {
    const data = event.clipboardData;
    if (!data) return;
    const html = data.getData("text/html");
    const pasted =
      html &&
      new DOMParser().parseFromString(html, "text/html").querySelector("table");
    let values;
    if (pasted) {
      for (const br of pasted.querySelectorAll("br")) br.replaceWith("\n");
      values = Array.from(pasted.rows, (tr) =>
        Array.from(tr.cells, (td) => td.textContent),
      );
    } else {
      const tsv = data.getData("text/tab-separated-values");
      const text = tsv || data.getData("text/plain");
      if (tsv || text.includes("\t")) values = readTabSeparated(text);
    }
    const updated = values?.length && currentModel();
    if (updated) {
      event.preventDefault();
      changeTable(updated, pasteCells(updated, row, column, values));
    }
  });
  active.field.addEventListener("keydown", (event) => {
    if (
      event.isComposing ||
      active?.composing ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
    )
      return;
    if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) {
      event.preventDefault();
      actions.advance(
        event.key === "Tab" && event.shiftKey,
        event.key === "Enter",
      );
    }
  });
  active.field.addEventListener("beforeinput", (event) => {
    if (
      event.inputType === "insertParagraph" &&
      !event.isComposing &&
      !active?.composing &&
      event.cancelable
    ) {
      event.preventDefault();
      actions.advance(false, true);
    }
  });
  return true;
}

let tableMenuID = 0;
window.applyManuscriptTableAction = (id, axis, operation) => {
  if (!locked && active?.tableActions && active.tableMenu === id)
    active.tableActions.edit(axis, operation);
};
window.manuscriptTableAction = (operation) => {
  if (locked || active?.composing) return;
  const [axis, edit] = operation.split(":");
  if (edit) active?.tableActions?.edit(axis,edit);
  else active?.tableActions?.whole(operation);
};

function replaceTable(section, model, change) {
  const strip = active?.field.closest(".table-scroll");
  const scrollLeft = strip?.scrollLeft ?? 0;
  const tail = section.source.slice(model.end);
  const newline =
    change.exit && change.text && !/^\r?\n/.test(tail) ? model.newline : "";
  section.source =
    section.source.slice(0, model.start) + change.text + newline + tail;
  notify("body", section.source, section.key);
  window.showManuscript(currentTitle, sections, locked, noteFields, collectionSource);
  section = sections.find((s) => s.key === section.key);
  if (change.exit) {
    const offset =
      model.start +
      change.text.length +
      (newline || /^\r?\n/.exec(tail)?.[0] || "").length;
    window.focusManuscriptAt(section.key, offset);
    return;
  }
  const table = Array.from(articleFor(section).querySelectorAll("table")).find(
    (el) => rangeOf(el, section)[0] === model.start,
  );
  const cell = table?.rows[change.row]?.cells[change.column];
  if (cell) {
    const strip = table.closest(".table-scroll");
    strip.scrollLeft = scrollLeft;
    openCell(cell, section);
    const target = cell.getBoundingClientRect();
    const viewport = strip.getBoundingClientRect();
    if (target.right > viewport.right)
      strip.scrollLeft += target.right - viewport.right;
    else if (target.left < viewport.left)
      strip.scrollLeft += target.left - viewport.left;
  }
}

// Empty GFM items have no rendered text node. Keep the caret after the
// marker inside the item so typing immediately fills the new list entry.
function focusEmptyItem(section, position) {
  const lineStart = section.source.lastIndexOf("\n", position - 1) + 1;
  const marker = section.source.slice(lineStart, position);
  if (
    !/^ *(?:[-+*](?: \[[ xX]\])?|\d+[.)])[ \t]*$/.test(marker) ||
    !["", "\n", "\r"].includes(section.source.charAt(position))
  )
    return false;
  const item = Array.from(
    articleFor(section).querySelectorAll("li[data-start]"),
  ).find((el) => {
    const [start] = rangeOf(el, section);
    return start >= lineStart && start < position;
  });
  if (!item) {
    // An empty marker cannot interrupt prose ("-" even underlines it as
    // a heading). Give the new list a Markdown boundary before focusing.
    if (!/^ {0,3}(?:[-+*]|[0-9]{1,9}[.)]) $/.test(marker) ||
        !/\S[^\S\r\n]*\r?\n$/.test(section.source.slice(0, lineStart)) ||
        leafAt(section, lineStart)?.closest("pre,table,blockquote")) return false;
    const newline = section.source.charAt(lineStart - 2) === "\r" ? "\r\n" : "\n";
    section.source = section.source.slice(0, lineStart) + newline + section.source.slice(lineStart);
    window.showManuscript(currentTitle, sections, locked, noteFields, collectionSource);
    notify("body", section.source, section.key);
    window.focusManuscriptAt(section.key, position + newline.length);
    return true;
  }
  const host = document.createElement("span");
  while (item.firstChild) host.append(item.firstChild);
  item.append(host);
  let box;
  const hadTaskStyle = item.classList.contains("task-list-item");
  if (/\[[ xX]\]/.test(marker)) {
    item.classList.add("task-list-item");
    box = document.createElement("input");
    box.type = "checkbox";
    box.checked = /\[[xX]\]/.test(marker);
    box.setAttribute("aria-label", english ? "Checklist item" : "待办事项");
    item.prepend(box);
  }
  openField(host, section, position, position, position);
  active.cleanup = () => {
    box?.remove();
    if (!hadTaskStyle) item.classList.remove("task-list-item");
    host.replaceWith(...host.childNodes);
  };
  return true;
}

function focusTableCell(section, from, to = from) {
  const cell = leafAt(section, from, to)?.closest("th,td");
  return cell && openCell(cell, section, from, to);
}
window.focusManuscriptAt = (key, offset) => {
  if (active || locked) return;
  const section = sections.find((s) => s.key === key && s.editable);
  if (!section) return;
  const position = Math.min(Math.max(0, offset), section.source.length);
  if (focusTableCell(section, position) || focusEmptyItem(section, position))
    return;
  const texts = Array.from(
    articleFor(section).querySelectorAll("span[data-start], [data-blank-line]"),
  );
  const leaf = texts.find((node) => {
    const [from, to] = rangeOf(node, section);
    // The Markdown renderer can give inline code's text the range of the
    // whole code span. Its closing backtick belongs before a trailing caret.
    const code = node.closest("code");
    if (code && !code.closest("pre") && rangeOf(code, section)[1] === position)
      return false;
    return (
      from <= position &&
      position <= to &&
      !node.closest("[data-formula],.nomi-math-block")
    );
  });
  const [start, end] = leaf ? rangeOf(leaf, section) : [position, position];
  openField(leaf, section, start, end, position);
};
window.focusManuscriptRange = (key, offset, end) => {
  const section = sections.find(s=>s.key===key);
  const run = section && leafAt(section,offset,end);
  if(!run || !isTextRun(run)) return window.focusManuscriptAt(key,offset);
  const [start,stop]=rangeOf(run,section);
  openField(run,section,start,stop,offset,end);
};
// Reuse the panel's rendered selection when hiding the software keyboard.
let parkedSelection = false;
window.hideManuscriptKeyboard = () => {
  if (active?.composing) return;
  if (active?.section && !active.tableCell && !keyboardPhoto &&
      !active.field.closest(".code-section")) {
    window.setManuscriptFormatPanel(true);
    parkedSelection = true;
  } else document.activeElement?.blur();
};
document.addEventListener("pointerdown", (event) => {
  if (!parkedSelection || event.target.closest(".heading-fold")) return;
  parkedSelection = formatPanelOpen = false;
  panelSelection = null;
  getSelection().removeAllRanges();
  highlightPanelSelection();
}, true);
window.focusManuscriptEnd = () => {
  if (active || locked || document.activeElement?.matches(".code-caption")) return;
  const section = sections.findLast((block) => block.editable);
  if (section) window.focusManuscriptAt(section.key, section.source.length);
  else
    openField(
      page.querySelector("#title"),
      null,
      0,
      currentTitle.length,
      currentTitle.length,
    );
};
function activeTextRange() {
  return active?.section ? fieldTextRange() : null;
}
function fieldTextRange(range) {
  const { section, field, start } = active;
  const selection = getSelection();
  const value = valueOf(active);
  let from = value.length,
    to = from;
  if (!range && selection.rangeCount && fieldSelection(field, selection))
    range = selection.getRangeAt(0);
  if (range) {
    const before = range.cloneRange();
    before.selectNodeContents(field);
    before.setEnd(range.startContainer, range.startOffset);
    if (active.paragraphField) {
      from = paragraphText(before.cloneContents()).length;
      before.setEnd(range.endContainer, range.endOffset);
      to = paragraphText(before.cloneContents()).length;
    } else {
      from = before.toString().length;
      to = from + range.toString().length;
      if (active.tableCell) {
        from = encodeCell(before.toString()).length;
        to = from + encodeCell(range.toString()).length;
      } else if (active.host?.hasAttribute("data-code-line")) {
        from = codeSourceText(active, before.toString()).length;
        to = from + codeSourceText(active, range.toString()).length;
        if (value && active.host.hasAttribute("data-code-needs-break")) {
          const width = active.base.match(/\r\n|[\r\n]/)?.[0].length ?? 1;
          from += width;
          to += width;
        }
      }
    }
  }
  return {
    key: section?.key,
    location: start + from,
    length: to - from,
  };
}
window.manuscriptSelection = () => {
  const target = activeTextRange();
  return target && { ...target, source: sourceOf(active) };
};
// With the panel open, the rendered article owns the selection. It can span
// multiple runs without opening a keyboard or exposing their Markdown.
let formatPanelOpen = false;
let panelSelection = null;

function renderedPoint(node, offset) {
  if (node?.nodeType !== Node.TEXT_NODE) return null;
  const run = node.parentElement.closest("span[data-start]");
  const article = run?.closest("article");
  if (!article || run.closest("table, math, [data-formula], .nomi-math-block"))
    return null;
  const section = sections[Number(article.dataset.section)];
  return { section, position: rangeOf(run, section)[0] + textOffset(run, node, offset) };
}

function readPanelSelection() {
  const selection = getSelection();
  if (!selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  const from = renderedPoint(range.startContainer, range.startOffset);
  const to = renderedPoint(range.endContainer, range.endOffset);
  if (!from || !to || from.section !== to.section) return null;
  return {
    key: from.section.key,
    location: from.position,
    length: to.position - from.position,
  };
}

function highlightPanelSelection() {
  if (!CSS.highlights) return;
  const selection = getSelection();
  if (formatPanelOpen && selection.rangeCount && !selection.isCollapsed)
    CSS.highlights.set(
      "format-selection",
      new Highlight(selection.getRangeAt(0)),
    );
  else CSS.highlights.delete("format-selection");
}

function displayPanelSelection(target) {
  if (!target) return;
  const section = sections.find((block) => block.key === target.key);
  if (!section) return;
  const runs = [
    ...articleFor(section).querySelectorAll("span[data-start]"),
  ].filter(isTextRun);
  const point = (position, preferEnd) => {
    const candidates = preferEnd ? runs : [...runs].reverse();
    for (const run of candidates) {
      const [a, b] = rangeOf(run, section);
      if (position >= a && position <= b)
        return textPoint(run, position - a);
    }
  };
  const from = point(target.location, false);
  const to = point(target.location + target.length, true);
  if (from && to) getSelection().setBaseAndExtent(...from, ...to);
  highlightPanelSelection();
}

window.setManuscriptFormatPanel = (open) => {
  parkedSelection = false;
  if (formatPanelOpen === open) return;
  formatPanelOpen = open;
  if (!open) highlightPanelSelection();
  if (open) {
    panelSelection = keyboardFormatRange();
    document.activeElement?.blur();
    commitField();
    displayPanelSelection(panelSelection);
  } else if (panelSelection) {
    const { key, location, length } = panelSelection;
    panelSelection = null;
    const section = sections.find((block) => block.key === key);
    if (!section) return;
    const run = leafAt(section, location, location + length);
    if (run?.matches("span") && isTextRun(run)) {
      const [start, end] = rangeOf(run, section);
      openField(run, section, start, end, location, location + length);
    } else window.focusManuscriptAt(key, location + length);
  }
};

// A selection handle at the first or last character can belong to the
// surrounding li/p in WebKit. Resolve the visible text within a single run,
// excluding its hidden Markdown twin. Never truncate a real cross-run range.
function keyboardFormatRange() {
  const selection = getSelection();
  if (!active || active.composing || !selection.rangeCount) return null;
  if (fieldSelection(active.field, selection)) return activeTextRange();
  if (!active.root || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0).cloneRange();
  const runAt = node => (node.nodeType === Node.TEXT_NODE ? node.parentElement : node)
    ?.closest(".source-field,span[data-start]");
  const run = runAt(range.startContainer) ?? runAt(range.endContainer);
  if (!run || !active.root.contains(run) || run.closest("[hidden],table,pre,[data-formula],.nomi-math-block")) return null;
  const row = run.closest("li,p,h1,h2,h3,h4,h5,h6");
  if (!row?.contains(range.commonAncestorContainer)) return null;
  if (!run.contains(range.startContainer)) range.setStart(run, 0);
  if (!run.contains(range.endContainer)) range.setEnd(run, run.childNodes.length);
  const text = selection.toString();
  if (!text || range.toString() !== text) return null;

  const section = sections[Number(run.closest("article[data-section]")?.dataset.section)];
  if (!section?.editable) return null;
  const live = section === active.section;
  const source = live ? sourceOf(active) : section.source;
  let location;
  if (run === active.field) {
    location = fieldTextRange(range).location;
  } else {
    const [start] = rangeOf(run, section);
    const delta = live && start >= active.end ? source.length - active.base.length : 0;
    location = start + delta + textOffset(run, range.startContainer, range.startOffset);
  }
  if (source.slice(location, location + text.length) !== text) return null;
  return { key: section.key, location, length: text.length };
}

window.manuscriptBodySelection = (format) => {
  if (active?.composing || locked) return null;
  if (formatPanelOpen) {
    const target =
      readPanelSelection() ??
      (getSelection().isCollapsed ? panelSelection : null);
    const section = sections.find((block) => block.key === target?.key);
    return section ? { ...target, source: section.source } : null;
  }
  if (active?.tableCell) return null;
  // The keyboard's inline style buttons require selected text. Only the
  // format panel can intentionally set up a style at an empty caret.
  const target = keyboardFormatRange();
  if (!target?.length && ["bold", "italic", "underline", "strike"].includes(format)) return null;
  if (!target) {
    if (active?.section || !getSelection().isCollapsed) return null;
    commitField();
    window.focusManuscriptEnd();
    return window.manuscriptSelection();
  }
  if (target.key === active.section?.key) return { ...target, source: sourceOf(active) };
  // A selection in another editable block can bypass the intermediate tap.
  commitField(true);
  window.focusManuscriptRange(target.key, target.location, target.location + target.length);
  const current = window.manuscriptSelection();
  return current?.key === target.key && current.location === target.location &&
    current.length === target.length ? current : null;
};
window.applyManuscriptLink = (key, base, source, offset) => {
  if (locked || active?.composing) return false;
  const block = sections.find((s) => s.key === key && s.editable);
  if (!block || (active?.section === block ? sourceOf(active) : block.source) !== base)
    return false;
  if (formatPanelOpen) {
    window.applyManuscriptFormat(base, source, offset, offset, key);
    return true;
  }
  // The tapped link may be in a different block from the keyboard selection.
  commitField();
  sections.find((s) => s.key === key).source = source;
  window.showManuscript(currentTitle, sections, locked, noteFields, collectionSource);
  notify("body", source, key);
  window.focusManuscriptAt(key, offset);
  return true;
};
window.applyManuscriptFormat = (base, source, from, to, keyAtRequest, requested) => {
  // Swift computes the Markdown change asynchronously. Selection handles can
  // move in the interim without changing a single character of the source.
  if (requested?.length && !formatPanelOpen) {
    const current = keyboardFormatRange();
    if (!current || current.key !== keyAtRequest || current.location !== requested.location ||
        current.length !== requested.length) return;
  }
  if (formatPanelOpen && !locked) {
    const section = sections.find((block) => block.key === keyAtRequest);
    if (!section || section.source !== base) return;
    section.source = source;
    window.showManuscript(currentTitle, sections, locked, noteFields, collectionSource);
    panelSelection = { key: section.key, location: from, length: to - from };
    displayPanelSelection(panelSelection);
    notify("body", source, section.key);
    reportFormatSelection(panelSelection);
    return;
  }
  if (
    locked ||
    !active?.section ||
    sourceOf(active) !== base ||
    (keyAtRequest !== undefined && keyAtRequest !== active.section.key)
  )
    return;
  const key = active.section.key;
  active.section.source = source;
  // A structural edit needs fresh Markdown ranges, but iOS queues input
  // against the shared page. Keep that host focused while replacing the run.
  removeField(!!active.root && !!active.field.closest("li"));
  window.showManuscript(currentTitle, sections, locked, noteFields, collectionSource);
  const section = sections.find((s) => s.key === key);
  if (
    focusTableCell(section, from, to) ||
    (from === to && focusEmptyItem(section, from))
  ) {
    notify("body", section.source, key);
    return;
  }
  const node = leafAt(section, from, to);
  const [start, end] = node ? rangeOf(node, section) : [from, to];
  openField(
    node,
    section,
    start,
    end,
    from,
    to,
    Boolean(node?.closest("[data-formula],.nomi-math-block")),
  );
  notify("body", source, key);
};
function fieldSelection(field, selection) {
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
  if (field.contains(anchorNode) && field.contains(focusNode)) {
    return [anchorNode, anchorOffset, focusNode, focusOffset];
  }
}
window.restoreManuscriptInput = () => {
  if (!active || activeEquation || formatPanelOpen || active.composing) return;
  const field = active.field;
  const selection = getSelection();
  const endpoints = fieldSelection(field, selection) ?? active.selection;
  // WebKit can retain DOM focus after UIKit has torn down its keyboard session.
  const input = active.input;
  if (input === document.activeElement) input.blur();
  input.focus({ preventScroll: true });
  if (
    endpoints &&
    field.contains(endpoints[0]) &&
    field.contains(endpoints[2])
  ) {
    selection.setBaseAndExtent(...endpoints);
  }
};
// Report the insertion point, including its wrapped line within a long run.
window.manuscriptInputBounds = () => {
  if (document.activeElement?.matches(".code-caption")) {
    const rect = document.activeElement.getBoundingClientRect();
    return [rect.top, rect.bottom];
  }
  if (!active || formatPanelOpen) return null;
  let rect;
  if (activeEquation) {
    rect = active.host.getBoundingClientRect();
  } else {
    const selection = getSelection();
    if (
      document.activeElement !== active.input ||
      !active.field.contains(selection.focusNode)
    )
      return null;
    const caret = document.createRange();
    caret.setStart(selection.focusNode, selection.focusOffset);
    caret.collapse(true);
    rect = caret.getBoundingClientRect();
    // An empty row has no text range. Its placeholder has the caret's
    // line metrics even when the editing host covers several lines.
    if (!rect.height && selection.focusNode.nodeType === Node.ELEMENT_NODE) {
      const node = selection.focusNode.childNodes[selection.focusOffset];
      if (node?.nodeName === "BR") rect = node.getBoundingClientRect();
    }
    if (!rect.height) rect = active.field.getBoundingClientRect();
  }
  return [rect.top, rect.bottom];
};
// Measure after WebKit has split the paragraph, including Returns handled
// by our Markdown commands. Selection changes and manual scrolling alone
// must never pull the reader back to the insertion point.
let pendingInputFrame;
function followInputLine() {
  if (pendingInputFrame || !active || formatPanelOpen) return;
  pendingInputFrame = requestAnimationFrame(() => {
    pendingInputFrame = null;
    if (!getSelection().isCollapsed) return;
    const bounds = window.manuscriptInputBounds();
    if (!bounds || !active) return;
    const midY = (bounds[0] + bounds[1]) / 2 + scrollY;
    notify("inputLine", [midY, parseFloat(getComputedStyle(active.field).fontSize)]);
  });
}
document.addEventListener("beforeinput", followInputLine, true);
document.addEventListener("keydown", event => {
  if (event.key === "Enter") followInputLine();
}, true);

// Measure in document coordinates. A run may wrap across visual lines, or
// the next line may be in a different list item, paragraph or code span.
window.manuscriptKeyboardLines = () => {
  const caret = window.manuscriptInputBounds();
  if (!caret) return null;
  const [top, bottom] = caret;
  const range = document.createRange();
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  walker.currentNode = active?.field ?? document.activeElement;
  const result = (next) => [top + scrollY, bottom + scrollY, next + scrollY];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.length || !node.textContent.trim()) continue;
      range.selectNodeContents(node);
    } else if (node.matches("[data-blank-line]:not([data-paragraph-separator]),[data-code-line]:empty,br,.nomi-math-block")) {
      range.selectNode(node);
    } else continue;
    for (const rect of range.getClientRects()) {
      // A font's glyph box can be taller than the line pitch. Adjacent
      // lines can overlap at the edges even when their centers are distinct.
      if (rect.height && rect.top + rect.height / 2 > bottom) return result(rect.bottom);
    }
  }
  return result(bottom);
};
let lastFormatSelection = "";
function reportFormatSelection(target) {
  const value = target ? [target.location, target.length] : [0, 0];
  const key = target?.key ?? "";
  const signature = JSON.stringify([key, ...value, !!active && !active.section]);
  if (signature === lastFormatSelection) return;
  lastFormatSelection = signature;
  window.webkit.messageHandlers.manuscript.postMessage({type:"formatSelection",value,key,inTitle:!!active && !active.section});
}
// A floating caret can land in a sibling without any touch or click in
// the document. Switch only the source range. Keep the shared host focused so
// dragging can continue in either direction without restarting the keyboard.
function moveToBodyRun(selection) {
  const { root, section, end, base } = active;
  const node = selection.focusNode;
  if (!root.contains(node) || document.activeElement !== root) return;
  const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  const title = element.closest("#title[data-title-input]");
  if (title) {
    const offset = textOffset(title, node, selection.focusOffset);
    if (active.dirty || active.sourceShift) commitField(true);
    else removeField(true);
    openField(page.querySelector("#title"), null, 0, currentTitle.length, offset);
    if (active?.root !== root) root.removeAttribute("contenteditable");
    return;
  }
  const article = element.closest("article[data-body-input]");
  if (!article || element.closest("[hidden], [data-paragraph-separator], [data-formula], .nomi-math-block, pre, table, blockquote, .task-list-item")) return;
  const target = sections[Number(article.dataset.section)];
  const run = element.closest("span[data-start], [data-blank-line]") ??
    (element.matches("li") && element.querySelector(":scope > span[data-start]:empty"));
  if (!run || !target?.editable) return;
  const [start, stop] = rangeOf(run, target);
  const emptyItem = start === stop && run.parentElement.matches("li");
  const offset = emptyItem ? stop : Math.min(stop, start + textOffset(run, node, selection.focusOffset));
  if (active.dirty || active.sourceShift) {
    // Existing rendered runs still have their pre-edit offsets. Reparse
    // once when leaving an edited run, never for each step of a drag.
    const delta = target === section && offset >= end ? sourceOf(active).length - base.length : 0;
    commitField(true);
    window.focusManuscriptAt(target.key, offset + delta);
  } else {
    removeField(true);
    if (emptyItem) window.focusManuscriptAt(target.key, offset);
    else openField(run, target, start, stop, offset);
  }
  if (active?.root !== root) root.removeAttribute("contenteditable");
}

// The first keystroke after a drag can precede the queued selectionchange.
// Resolve it before the editing host handles input. A selection spanning
// independent Markdown runs must not let WebKit remove their source nodes.
document.addEventListener("beforeinput", (event) => {
  if (!active?.root || event.target !== active.root || active.composing || event.isComposing) return;
  const selection = getSelection();
  if (selection.isCollapsed && !active.field.contains(selection.focusNode))
    moveToBodyRun(selection);
  if (!active || !fieldSelection(active.field, selection)) event.preventDefault();
}, true);

document.addEventListener("selectionchange", () => {
  updateHeadingHint();
  if (formatPanelOpen) {
    const target = readPanelSelection();
    if (target) {
      panelSelection = target;
      reportFormatSelection(target);
      highlightPanelSelection();
    } else if (!getSelection().isCollapsed) {
      panelSelection = null;
      CSS.highlights?.delete("format-selection");
      reportFormatSelection(null);
    }
    return;
  }
  const selection = getSelection();
  if (!active || activeEquation || !selection.rangeCount) return;
  if (active.root && !active.composing && selection.isCollapsed &&
      !active.field.contains(selection.focusNode)) {
    moveToBodyRun(selection);
    return;
  }
  // Arrow keys can enter a compact row created by Return before it is committed.
  // Move onto the adjacent native editing row without rebuilding the field.
  if (selection.isCollapsed && !active.composing) {
    const node = selection.focusNode;
    const row = (
      node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement
    )?.closest("[data-paragraph-separator]");
    if (row && row.parentNode === active.field) {
      const previous = active.selection?.[0];
      const backwards =
        previous &&
        row.compareDocumentPosition(previous) &
          Node.DOCUMENT_POSITION_FOLLOWING;
      const sibling = backwards ? row.previousSibling : row.nextSibling;
      if (sibling) {
        const range = document.createRange();
        range.selectNodeContents(sibling);
        range.collapse(!backwards);
        selection.removeAllRanges();
        selection.addRange(range);
      }
    }
  }
  const endpoints = fieldSelection(active.field, selection);
  if (endpoints) {
    active.selection = endpoints;
    reportFormatSelection(activeTextRange());
  } else if (active.root && !selection.isCollapsed && !active.composing) {
    reportFormatSelection(keyboardFormatRange());
  }
});
function rangeContainsPoint(range, x, y) {
  return [...range.getClientRects()].some(
    (r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom,
  );
}

// CSS margins belong to the container. WebKit otherwise projects both halves
// onto one paragraph, often at its first character regardless of the tap's x.
function caretInLineGap(container, x, y) {
  if (container.matches(".prose-gap")) {
    const { top, bottom } = container.getBoundingClientRect();
    const half = parseFloat(getComputedStyle(container).lineHeight) / 2;
    const center = y < (top + bottom) / 2 ? top - half : bottom + half;
    const caret = document.caretRangeFromPoint(x, center);
    return caret && container.closest("p")?.contains(caret.startContainer) ? caret : null;
  }
  if (!container.matches("#page, article, blockquote, ul, ol, li")) return null;
  let above;
  for (const child of container.children) {
    const box = child.getBoundingClientRect();
    if (!box.height || child.matches("article[data-body-input] > [data-paragraph-separator]")) continue;
    if (box.bottom <= y) {
      above = box;
      continue;
    }
    if (!above || box.top < y) return null;
    const up = y < (above.bottom + box.top) / 2;
    const edge = up ? above.bottom : box.top;
    const row = document.elementFromPoint(x, edge + (up ? -1 : 1))
      ?.closest("#title, p, h1, h2, h3, h4, h5, h6, li, [data-blank-line], .source-field");
    if (!row || !container.contains(row) || row.closest("aside, pre, table"))
      return null;
    const halfLine = parseFloat(getComputedStyle(row).lineHeight) / 2;
    const center = up ? edge - halfLine : edge + halfLine;
    const caret = document.caretRangeFromPoint(x, center);
    return caret && row.contains(caret.startContainer) ? caret : null;
  }
  return null;
}

// On iOS the native focus animation can scroll even after focus({preventScroll:true}).
// Capture the reading viewport before WebKit installs its selection or keyboard.
page.addEventListener("pointerdown", () => {
  notify("readingPosition", window.scrollY);
}, { passive: true });

// A long press can select a word without generating a click on iOS. WebKit
// can still expose an earlier selection when a tap between lines ends.
page.addEventListener("touchend", (event) => {
  const selection = getSelection();
  if (
    formatPanelOpen ||
    locked ||
    selection.isCollapsed ||
    !selection.rangeCount ||
    event.changedTouches.length !== 1
  )
    return;
  const range = selection.getRangeAt(0);
  const run = event.target.closest?.("span[data-start], #title");
  if (
    !run ||
    !run.contains(range.commonAncestorContainer) ||
    active?.field.contains(range.commonAncestorContainer) ||
    run.closest("a,[data-formula],.nomi-math-block")
  )
    return;
  const { clientX, clientY } = event.changedTouches[0];
  if (rangeContainsPoint(range, clientX, clientY))
    run.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
      }),
    );
});
window.endManuscriptEditing = () => {
  parkedSelection = false;
  formatPanelOpen = false;
  highlightPanelSelection();
  panelSelection = null;
  if (active?.root) getSelection().removeAllRanges();
  commitField();
};
document.addEventListener("keydown", (event) => {
  if (
    event.target.matches('[role="button"][data-start]') &&
    ["Enter", " "].includes(event.key)
  ) {
    event.preventDefault();
    event.target.click();
  }
});
document.addEventListener("click", (event) => {
  if (event.target.closest(".code-tools, .manuscript-interactive, .manuscript-canvas, .image-line, .manuscript-attachment, .manuscript-reference, .note-fields, .note-collection, .property-choices"))
    return;
  const link = event.target.closest("article a[data-start]");
  if (link) {
    event.preventDefault();
    if (active?.composing) return;
    const section = sections[Number(link.closest("article").dataset.section)];
    let [from, to] = rangeOf(link, section);
    const source = active?.section === section ? sourceOf(active) : section.source;
    // The live field has not been committed to the rendered Markdown offsets yet.
    if (active?.section === section) {
      const delta = source.length - section.source.length;
      if (active.end <= from) from += delta;
      if (active.start < to) to += delta;
    }
    notify("link", { href: link.getAttribute("href"), label: link.innerText,
      source, from, length: to - from }, section.key);
    return;
  }
  if (formatPanelOpen) {
    event.preventDefault();
    const selected = readPanelSelection();
    if (
      selected?.length &&
      rangeContainsPoint(
        getSelection().getRangeAt(0),
        event.clientX,
        event.clientY,
      )
    )
      return;
    const caret = document.caretRangeFromPoint(event.clientX, event.clientY);
    const hit = caret && renderedPoint(caret.startContainer, caret.startOffset);
    if (hit) {
      // In the keyboard-free panel, a tap picks a word for the next command.
      // Long presses and dragged selection handles keep WebKit's native range.
      const text = caret.startContainer.textContent;
      const word = new Intl.Segmenter(
        document.documentElement.lang || undefined,
        {
          granularity: "word",
        },
      )
        .segment(text)
        .containing(Math.max(0, Math.min(caret.startOffset, text.length - 1)));
      panelSelection = {
        key: hit.section.key,
        location: word?.isWordLike
          ? hit.position - caret.startOffset + word.index
          : hit.position,
        length: word?.isWordLike ? word.segment.length : 0,
      };
      displayPanelSelection(panelSelection);
      reportFormatSelection(panelSelection);
    }
    return;
  }
  const spacer = event.target.closest("[data-paragraph-separator]");
  if (spacer && !locked) {
    const section = sections[Number(spacer.closest("article").dataset.section)];
    const key = section.key;
    const bounds = spacer.getBoundingClientRect();
    // A heading can add a margin beyond the Markdown separator itself.
    const below = spacer.nextElementSibling?.getBoundingClientRect().top;
    const above = event.clientY < (bounds.top + Math.max(bounds.bottom, below ?? 0)) / 2;
    let offset;
    if (active?.field.contains(spacer)) {
      const prefix = document.createRange();
      prefix.selectNodeContents(active.field);
      prefix.setEnd(spacer, 0);
      offset = active.start + paragraphText(prefix.cloneContents()).length;
    } else {
      [offset] = rangeOf(spacer, section);
      if (active?.section === section && active.end <= offset)
        offset += sourceOf(active).length - active.base.length;
    }
    if (active) commitField();
    const current = sections.find((s) => s.key === key);
    const row = leafAt(current, offset);
    if (row?.hasAttribute("data-paragraph-separator"))
      focusBesideSeparator(current, row, above, event.clientX);
    else window.focusManuscriptAt(key, offset);
    return;
  }
  if (active?.field.contains(event.target)) {
    if (activeEquation) notify("focusEquation", activeEquation.id);
    return;
  }
  const item = event.target.closest("li[data-start]");
  const checkbox = event.target.matches("input[type=checkbox]");
  if (locked || event.target.closest("aside")) return;
  // WebKit projects a tap in the page padding onto the nearest glyph.
  // Resolve end-of-document intent before interpreting that projected range.
  if (
    !event.target.closest("article, #title") &&
    page.lastElementChild &&
    event.clientY >= page.lastElementChild.getBoundingClientRect().bottom
  ) {
    commitField();
    const last = sections.at(-1);
    if (last?.image || last?.attachment) notify("imageAction", { action: "insert" }, last.key);
    else window.focusManuscriptEnd();
    return;
  }
  // A tap on a marker targets the list, and WebKit can project the caret
  // onto the preceding item. Resolve the actual row before the text run.
  const gutter = event.target.matches("ul,ol") && [...event.target.children].find(row => {
    const box = row.getBoundingClientRect();
    return event.clientX <= box.left && event.clientY >= box.top && event.clientY < box.bottom;
  });
  const gap = caretInLineGap(event.target, event.clientX, event.clientY);
  const range = gutter ? null : gap ?? document.caretRangeFromPoint(event.clientX, event.clientY);
  // A tap past the last glyph targets the surrounding li/p, even though
  // WebKit already placed its caret in the live field. Reopening the hidden
  // Markdown run would reset the offset and discard the current editing DOM.
  if (range && active?.field.contains(range.startContainer) &&
      (gap || (!checkbox && event.target.contains(active.field)))) {
    if (!active.composing && !activeEquation && getSelection().isCollapsed) {
      active.input.focus({ preventScroll: true });
      getSelection().collapse(range.startContainer, range.startOffset);
    }
    return;
  }
  const hit = gap?.startContainer.nodeType === Node.ELEMENT_NODE
    ? gap.startContainer
    : range?.startContainer.parentElement;
  const nearest = gutter || (hit && (gap || event.target.contains(hit)) ? hit : event.target);
  const article = nearest.closest("article");
  let section = article ? sections[Number(article.dataset.section)] : null;
  const sectionKey = section?.key;
  const selected = getSelection();
  const selectedRange =
    selected.rangeCount && !selected.isCollapsed
      ? selected.getRangeAt(0)
      : null;
  const cell = event.target.closest("th,td");
  if (
    cell &&
    section &&
    !event.target.closest("[data-formula],.nomi-math-block") &&
    cellModel(cell, section)
  ) {
    const row = cell.parentElement.rowIndex,
      column = cell.cellIndex;
    const tables = Array.from(article.querySelectorAll("table"));
    const index = tables.indexOf(cell.closest("table"));
    const leaf = hit?.closest("span[data-start]");
    const cursor =
      leaf && cell.contains(leaf)
        ? rangeOf(leaf, section)[0] + range.startOffset
        : undefined;
    const delta =
      active?.section === section && cursor >= active.end
        ? sourceOf(active).length - active.base.length
        : 0;
    commitField();
    section = sections.find((s) => s.key === sectionKey);
    const next =
      articleFor(section).querySelectorAll("table")[index]?.rows[row]?.cells[
        column
      ];
    if (
      next &&
      openCell(next, section, cursor == null ? undefined : cursor + delta)
    )
      return;
  }
  const title = nearest.closest("#title");
  const math = nearest.closest("[data-formula],.nomi-math-block");
  let host = title ?? math ?? nearest.closest("[data-start][data-end]");
  // A tap in the marker gutter must never open the list container as source.
  if (host?.matches("li") && active?.field.parentElement === host &&
      (active.field.classList.contains("empty-inline") || (gutter && active.host === host.firstElementChild))) {
    if (active.composing) return;
    active.input.focus({ preventScroll: true });
    selectText(active.field, 0);
    return;
  }
  const pre = event.target.closest("pre");
  if (pre && !math && !host?.hasAttribute("data-code-line")) {
    const lines = [...pre.querySelectorAll("[data-code-line]:not([hidden])")];
    // Padding to the right of a short line can project to a longer line
    // elsewhere. Choose by vertical position before resolving the column.
    const dy = (line) => {
      const box = line.getBoundingClientRect();
      return Math.max(box.top - event.clientY, 0, event.clientY - box.bottom);
    };
    host = lines.reduce((best, line) => !best || dy(line) < dy(best) ? line : best, null) ?? host;
  }
  // A tap on paragraph padding can resolve to the paragraph itself. Pick an
  // editable text run without exposing the surrounding list or formula source.
  if (
    !math &&
    !checkbox &&
    !title &&
    host?.querySelector("math,input,span[data-start]")
  ) {
    const runs = [...host.querySelectorAll("span[data-start]")].filter(
      (node) => !node.closest("[data-formula],.nomi-math-block"),
    );
    const distance = (node) => {
      const r = node.getBoundingClientRect();
      return Math.hypot(
        Math.max(r.left - event.clientX, 0, event.clientX - r.right),
        Math.max(r.top - event.clientY, 0, event.clientY - r.bottom),
      );
    };
    host = runs.sort((a, b) => distance(a) - distance(b))[0] ?? null;
  }
  let [start, end] = title
    ? [0, currentTitle.length]
    : section && host
      ? rangeOf(host, section)
      : [0, 0];
  let itemStart = checkbox && item ? rangeOf(item, section)[0] : 0;
  const within =
    selectedRange && host?.contains(selectedRange.commonAncestorContainer);
  if (selectedRange && !within && !active) return;
  const local = within
    ? textOffset(host, selectedRange.startContainer, selectedRange.startOffset)
    : range && host?.contains(range.startContainer)
      ? textOffset(host, range.startContainer, range.startOffset)
      : host?.hasAttribute("data-code-line") && event.clientX >= host.getBoundingClientRect().right
        ? end - start
        : 0;
  const length = within ? selectedRange.toString().length : 0;
  let target = host;
  if (active) {
    const key = active.section?.key;
    // An untouched blank paragraph still owns its source placeholder.
    // Only the committed length change shifts a later tap target.
    const delta = sourceOf(active).length - active.base.length;
    if (key === sectionKey && start >= active.end) {
      start += delta;
      end += delta;
    }
    if (key === sectionKey && itemStart >= active.end) itemStart += delta;
    commitField();
    section = sections.find((s) => s.key === sectionKey);
    target = title
      ? page.querySelector("#title")
      : section && host
        ? leafAt(section, start, end)
        : null;
  }
  if (checkbox) {
    event.preventDefault();
    if (section && item) notify("task", itemStart, section.key);
  } else if (target) {
    if (math && window.nativeBlockTools) {
      selectFormula(target,section,start,end);
      return;
    }
    openField(
      target,
      section,
      start,
      end,
      Math.min(end, start + local),
      Math.min(end, start + local + length),
      Boolean(math),
    );
  }
});

// Keep search highlights separate from the live editing selection and Undo.
window.revealSearchMatch = (block, line, terms, scrolls) => {
  const section = page.querySelector('article[data-section="' + block + '"]');
  if (!section) return null;
  const candidates = [...section.querySelectorAll("p,h1,h2,h3,h4,h5,h6,td,th,pre,li")];
  const row = candidates.find(el => el.textContent.toLowerCase().includes(line.toLowerCase())) ??
    candidates.find(el => terms.some(term => el.textContent.toLowerCase().includes(term))) ?? section;
  chapters.reveal(row);
  if (row.matches(".code-section pre[hidden]")) {
    flushSync(() => row.dispatchEvent(new Event("reveal-code")));
  }
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  const ranges = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    for (const term of terms) {
      const at = node.data.toLowerCase().indexOf(term);
      if (at < 0 || at + term.length > node.length) continue;
      const range = new Range();
      range.setStart(node, at);
      range.setEnd(node, at + term.length);
      ranges.push(range);
    }
  }
  if (ranges.length && CSS.highlights) {
    const hit = new Highlight(...ranges);
    CSS.highlights.set("nomi-search", hit);
    setTimeout(() => {
      if (CSS.highlights.get("nomi-search") === hit) CSS.highlights.delete("nomi-search");
    }, 2200);
  }
  const y = (ranges[0] ?? row).getBoundingClientRect().top + window.scrollY;
  if (scrolls) window.scrollTo(0, y - window.innerHeight * 0.38);
  return y;
};

function selectFormula(host, section, start, end) {
  const base = section.source;
  host = host.closest(".nomi-math-block,[data-formula]") ?? host;
  const block = host.matches(".nomi-math-block");
  const raw = base.slice(start, end);
  const match = /^(\$\$|\$|\\\(|\\\[)([\s\S]*?)(\$\$|\$|\\\)|\\\])$/.exec(raw);
  if (!match) return;
  const latex = match[2].replace(/^\r?\n|\r?\n$/g, "");
  const current = readMathSource(latex);
  showTools(host, {kind:"formula", align:block ? current.alignment : null}, action => {
    if (locked || !sections.includes(section) || section.source !== base) return;
    if (action==="copy") return notify("copyCode",current.latex);
    releaseTools(host);
    if (action==="edit") return openField(host,section,start,end,start,end,true);
    if (!block || !["left","center","right"].includes(action)) return;
    const formula = match[1]+"\n"+writeMathSource(latex,action)+"\n"+match[3];
    section.source=base.slice(0,start)+formula+base.slice(end);
    notify("codeSettings",section.source,section.key);
    window.showManuscript(currentTitle,sections,locked,noteFields,collectionSource);
    const next=sections.find(s=>s.key===section.key);
    const node=leafAt(next,start,start+formula.length);
    if (node) selectFormula(node,next,start,start+formula.length);
  });
}

function selectObject(element) {
  if (locked || !element?.isConnected || active?.composing) return;
  if (active) commitField();
  if (!element.isConnected) return;
  const key=element.dataset.block;
  if (element.matches(".note-collection")) {
    showTools(element,{kind:"collection",available:key!=="children"}, action=>{
      if(action==="done") return;
      releaseTools(element);
      notify("collection",{action,block:key,view:element.dataset.viewId});
    });
  } else if (element.matches("hr")) {
    const section=sections[Number(element.closest("article").dataset.section)];
    const [from,to]=rangeOf(element,section);
    const base=section.source;
    const blocks=Array.from(element.parentNode.children).filter(el=>el.dataset.start!==undefined && !el.hasAttribute("data-blank-line"));
    const index=blocks.indexOf(element);
    showTools(element,{kind:"divider"},action=>{
      if (locked || !sections.includes(section) || section.source!==base) return;
      if (action==="insert") {
        releaseTools(element);
        openField(null,section,to,to,to);
        window.applyManuscriptFormat(base,base.slice(0,to)+"\n\n"+base.slice(to),to+2,to+2,section.key);
        return;
      }
      if (action==="delete") section.source=base.slice(0,from)+base.slice(to);
      else if (action==="up" || action==="down") {
        const neighbor=blocks[index+(action==="up"?-1:1)];
        if(!neighbor) return;
        const [a,b]=rangeOf(neighbor,section);
        const [l,m,n,r]=a<from?[a,b,from,to]:[from,to,a,b];
        section.source=base.slice(0,l)+base.slice(n,r)+base.slice(m,n)+base.slice(l,m)+base.slice(r);
      } else return;
      releaseTools(element);
      notify("codeSettings",section.source,section.key);
      window.showManuscript(currentTitle,sections,locked,noteFields,collectionSource);
    });
  } else {
    if (element.matches(".manuscript-attachment")) {
      element.dispatchEvent(new Event("select-tools"));
      return;
    }
    const kind="reference";
    showTools(element,{kind,available:!element.querySelector("button").disabled},action=>{
      releaseTools(element);
      if(action==="open") notify(kind,null,key);
      if(action==="insert") notify("imageAction",{action},key);
      if(action==="delete") notify("removeEmbed",kind,key);
    });
  }
}

if (window.nativeBlockTools) {
  document.documentElement.classList.add("native-tools");
  let hold, held;
  document.addEventListener("pointerdown", e=>{
    clearTimeout(hold);
    held=null;
    const el=e.target.closest(".manuscript-attachment,.manuscript-reference,article>hr");
    if (!el || el.matches("[data-full],[data-canvas-file]") || e.target.closest("summary,.pv-nav,.code-toolbar,audio,video,.file-error > button:not(.file-card)")) return;
    if (locked && !el.matches(".manuscript-attachment:not([data-full])")) return;
    hold=setTimeout(()=>{
      if (!el.isConnected) return;
      held=el;
      if (locked) notify("attachment",null,el.dataset.block);
      else selectObject(el);
    },480);
  });
  for(const type of ["pointerup","pointercancel","pointermove","scroll"])
    document.addEventListener(type,()=>clearTimeout(hold),true);
  document.addEventListener("click", e=>{
    if (held?.contains(e.target)) {e.preventDefault();e.stopImmediatePropagation();held=null;return}
    if (locked) return;
    const collection=e.target.closest(".collection-bar");
    if(collection && !collection.closest("[data-records]")) selectObject(collection.closest(".note-collection"));
    const code=e.target.closest(".code-tools");
    if (code && !code.closest(".code-section").hasAttribute("data-tool-target")) {
      e.preventDefault();
      e.stopImmediatePropagation();
      code.parentElement.dispatchEvent(new Event("select-tools"));
    }
  },true);
}
