import {
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
} from "react";
import type { Editor, JSONContent } from "@tiptap/core";
import type { Level } from "@tiptap/extension-heading";
import { EditorContent } from "@tiptap/react";
import { Selection, TextSelection } from "@tiptap/pm/state";
import type { TextFormat, TextRange } from "./SelectionToolbar";
import { BlockActions, type InsertKind } from "./BlockActions";
import { followBlock } from "./blockMotion";
import { isList, isListItem, textUnit, insertText } from "./textStructure";
import { alignmentFor, alignParagraphs } from "./paragraphAlignment";
import { readMathSource, writeMathSource } from "./mathSource";
import { useLanguage } from "../i18n/language";
import { hasSection, toggleHeading } from "./headingFolds";
import { FoldButton, reserveFoldSpace } from "./FoldButton";
import { hasSublist, toggleWritingFold } from "./writingFolds";
import { startTextDrag } from "./textDrag";
import { textSelectionInset } from "./blockSelection";
import { TableHeaderItems } from "./TableHeaderItems";
import { tableRows, delimitedTable, downloadTable } from "./tableOutput";

export function insertionNode(kind: InsertKind): JSONContent {
  const paragraph = { type: "paragraph" };
  if (kind.startsWith("heading"))
    return { type: "heading", attrs: { level: Number(kind.at(-1)) } };
  if (kind === "bulletList" || kind === "orderedList")
    return {
      type: kind,
      content: [{ type: "listItem", content: [paragraph] }],
    };
  if (kind === "taskList")
    return {
      type: kind,
      content: [
        { type: "taskItem", attrs: { checked: false }, content: [paragraph] },
      ],
    };
  if (kind === "table")
    return {
      type: "table",
      content: Array.from({ length: 3 }, (_, row) => ({
        type: "tableRow",
        content: Array.from({ length: 2 }, () => ({
          type: row === 0 ? "tableHeader" : "tableCell",
          content: [{ type: "paragraph" }],
        })),
      })),
    };
  if (kind === "blockquote") return { type: kind, content: [paragraph] };
  return { type: kind };
}
export function nodePositions(editor: Editor) {
  const nodes: { pos: number; end: number; element: HTMLElement }[] = [];
  if (editor.isDestroyed) return nodes;
  const visit = (node: typeof editor.state.doc, pos: number) => {
    if (isList(node)) {
      const list = editor.view.nodeDOM(pos);
      if (
        list instanceof HTMLElement &&
        list.classList.contains("section-hidden")
      )
        return;
      node.forEach((child, offset) => visit(child, pos + 1 + offset));
      return;
    }
    const element = editor.view.nodeDOM(pos);
    if (
      !(element instanceof HTMLElement) ||
      element.classList.contains("section-hidden")
    )
      return;
    nodes.push({ pos, end: pos + node.nodeSize, element });
    if (isListItem(node) && !element.classList.contains("list-folded"))
      node.forEach((child, offset) => {
        if (isList(child)) visit(child, pos + 1 + offset);
      });
  };
  editor.state.doc.forEach(visit);
  return nodes;
}
function ownRect(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  const nested = element.matches("li:not(.list-folded)")
    ? element.querySelector(":scope > :is(ul,ol), :scope > div > :is(ul,ol)")
    : null;
  return {
    top: rect.top,
    bottom: nested?.getBoundingClientRect().top ?? rect.bottom,
  };
}
// A rich editor shares one gutter across its semantic blocks. Wrapped text
// and nested list items use the first line as the alignment box.
function gutterAnchor(element: HTMLElement, frame: HTMLElement) {
  const rect = element.getBoundingClientRect();
  const bounds = frame.getBoundingClientRect();
  const line = element.matches("p, h1, h2, h3, h4, h5, h6, li, blockquote")
    ? parseFloat(getComputedStyle(element).lineHeight)
    : 0;
  return {
    top: rect.top - bounds.top,
    left:
      (element.matches("li")
        ? element.parentElement!.getBoundingClientRect().left
        : rect.left) - bounds.left,
    height: line || rect.height,
  };
}
export function dropPosition(editor: Editor, y: number) {
  const nodes = nodePositions(editor);
  // The item above this very boundary owns the indented image drop.
  // A wrapped item's lower half can be several lines above its bottom.
  let precedingItem: { pos: number; element: HTMLElement; bottom: number } | undefined;
  for (const node of nodes) {
    const rect = ownRect(node.element);
    if (y < (rect.top + rect.bottom) / 2)
      return {
        pos: node.pos,
        top: rect.top,
        // Include the gap and the small tolerance at the next line's top.
        precedingItem: precedingItem && y <= Math.max(rect.top, precedingItem.bottom + 18)
          ? precedingItem
          : undefined,
      };
    precedingItem = node.element.matches("li")
      ? { pos: node.pos, element: node.element, bottom: rect.bottom }
      : undefined;
  }
  const last = nodes.at(-1);
  return {
    pos: last?.end ?? editor.state.doc.content.size,
    top: last?.element.getBoundingClientRect().bottom ?? y,
    precedingItem: precedingItem && y <= precedingItem.bottom + 18 ? precedingItem : undefined,
  };
}
export function RichBlockFrame({
  editor,
  hideBlockTools,
  onInsert,
  onDrag,
  onDragEnd,
  onMove,
  onFormat,
  onCanvas,
  onFormula,
}: {
  editor: Editor;
  hideBlockTools: boolean;
  onInsert: (kind: InsertKind, pos: number, replaceTo?: number) => void;
  onFormat: (format: TextFormat, range: TextRange) => void;
  onFormula: (range: TextRange) => void;
  onCanvas: () => void;
  onDrag: (
    event: DragEvent<HTMLButtonElement>,
    pos: number,
    end: number,
  ) => void;
  onDragEnd: () => void;
  onMove: (pos: number, end: number, direction: -1 | 1) => void;
}) {
  const { t } = useLanguage();
  const wrapper = useRef<HTMLDivElement>(null);
  // Headings follow the gutter's active row, including its leading gap.
  // Only list folds require the pointer to be inside the item itself.
  const [pointer, setPointer] = useState<"frame" | HTMLElement>();
  const [hover, setHover] = useState(0),
    [version, update] = useState(0);
  const menuOpen = useRef(false);
  useLayoutEffect(() => {
    if (hideBlockTools) menuOpen.current = false;
  }, [hideBlockTools]);
  const selectFromWhitespace = (event: MouseEvent<HTMLDivElement>) => {
    if (
      event.button !== 0 ||
      event.defaultPrevented ||
      !event.currentTarget.contains(event.target as Node) ||
      editor.isDestroyed ||
      editor.view.composing ||
      (event.target as HTMLElement).closest("button,[draggable],.tableWrapper")
    )
      return;
    const dom = editor.view.dom;
    const target = event.target as HTMLElement;
    if (dom.contains(target)) {
      // The margin between items belongs to the list; the one above
      // a nested list belongs to the parent item. Text keeps native clicks.
      if (target !== dom && !target.matches("ol,ul,li")) return;
    } else {
      const rect = dom.getBoundingClientRect();
      if (
        event.clientX < rect.left - textSelectionInset ||
        event.clientX >= rect.left ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      )
        return;
    }
    startTextDrag(editor, event);
  };
  useLayoutEffect(() => {
    if (editor.isDestroyed || hideBlockTools) return;
    const refresh = () => update((v) => v + 1);
    editor.on("transaction", refresh);
    const followSelection = () => {
      if (menuOpen.current) return;
      const index = nodePositions(editor)
        .map(
          (node) =>
            editor.state.selection.from >= node.pos &&
            editor.state.selection.from < node.end,
        )
        .lastIndexOf(true);
      if (index >= 0) setHover(index);
    };
    editor.on("selectionUpdate", followSelection);
    const resize = new ResizeObserver(refresh);
    resize.observe(editor.view.dom);
    refresh();
    return () => {
      editor.off("transaction", refresh);
      editor.off("selectionUpdate", followSelection);
      resize.disconnect();
    };
  }, [editor, hideBlockTools]);
  void version;
  // Typing hides the gutter; do not walk every ProseMirror DOM node just to
  // position an invisible control (nodeDOM lookup is linear in sibling count).
  const nodes = hideBlockTools ? [] : nodePositions(editor);
  const current = nodes[Math.min(hover, nodes.length - 1)];
  const hoveredRow = pointer && current?.element;
  useLayoutEffect(() => {
    if (hoveredRow && wrapper.current && !menuOpen.current)
      followBlock(wrapper.current);
  }, [hoveredRow]);
  const table = current?.element.matches(".tableWrapper")
    ? current.element
    : undefined;
  useLayoutEffect(() => {
    // The pane can resize a wide table without resizing the prose column.
    if (!table) return;
    const observer = new ResizeObserver(() => update((v) => v + 1));
    observer.observe(table);
    return () => observer.disconnect();
  }, [table]);
  const anchor =
    current && wrapper.current
      ? gutterAnchor(current.element, wrapper.current)
      : undefined;
  const insert = (kind: InsertKind) => {
    if (!current || editor.isDestroyed) return;
    const node = editor.state.doc.nodeAt(current.pos);
    const empty = node?.type.name === "paragraph" && node.content.size === 0;
    const range = empty
      ? { from: current.pos, to: current.end }
      : { from: current.end, to: current.end };
    if (
      kind === "asset" ||
      kind === "collection" ||
      kind === "canvas" ||
      kind === "experiment" ||
      kind === "note-reference"
    ) {
      onInsert(kind, range.from, empty ? range.to : undefined);
      return;
    }
    if (kind === "formula") {
      onFormula(range);
      return;
    }
    if (node && isListItem(node)) {
      const added = editor.schema.nodeFromJSON(insertionNode(kind));
      const next = insertText(
        editor.state.doc,
        range.from,
        added.type.schema.nodes.doc.create(null, added).content,
      );
      editor.commands.setContent(next.toJSON());
    } else editor.commands.insertContentAt(range, insertionNode(kind));
    const pos = Math.min(range.from + 1, editor.state.doc.content.size);
    editor.view.dispatch(
      editor.state.tr.setSelection(
        Selection.near(editor.state.doc.resolve(pos)),
      ),
    );
    editor.commands.focus();
  };
  const node = current ? editor.state.doc.nodeAt(current.pos) : undefined;
  const isHeading = node?.type.name === "heading";
  const folded = current?.element.matches(".list-folded,.heading-folded");
  const foldLabel = folded ? t("Expand") : t("Collapse");
  const kind =
    node && isListItem(node) && current
      ? editor.state.doc.resolve(current.pos).parent.type.name
      : node?.type.name === "heading"
        ? `heading${node.attrs.level}`
        : node?.type.name;
  const convert = (kind: InsertKind) => {
    if (!current) return;
    const chain = editor
      .chain()
      .focus()
      .setTextSelection({ from: current.pos + 1, to: current.end - 1 })
      .clearNodes();
    if (kind.startsWith("heading"))
      chain.setHeading({ level: Number(kind.at(-1)) as Level }).run();
    else if (kind === "paragraph") chain.setParagraph().run();
    else if (kind === "bulletList") chain.toggleBulletList().run();
    else if (kind === "orderedList") chain.toggleOrderedList().run();
    else if (kind === "taskList") chain.toggleTaskList().run();
    else if (kind === "blockquote") chain.toggleBlockquote().run();
    else if (kind === "codeBlock") chain.setCodeBlock().run();
  };
  const tableCommand = (
    command: "addRowAfter" | "addColumnAfter" | "deleteRow" | "deleteTable",
  ) => {
    if (!current || editor.isDestroyed) return;
    const within =
      editor.state.selection.from > current.pos &&
      editor.state.selection.to < current.end;
    const chain = editor.chain().focus();
    if (!within) chain.setTextSelection(current.pos + 3);
    chain[command]().run();
  };
  return (
    <div
      className="writing-rich-frame"
      ref={wrapper}
      onMouseDownCapture={selectFromWhitespace}
      onPointerEnter={() => setPointer("frame")}
      onPointerLeave={() => setPointer(undefined)}
      onPointerMove={(event) => {
        if (
          menuOpen.current ||
          event.buttons ||
          !event.currentTarget.contains(event.target as Node) ||
          (event.target as HTMLElement).closest(
            ".writing-block-gutter,.writing-fold",
          )
        )
          return;
        // The first pointer move reveals the gutter in the parent. Resolve its
        // actual row now; the hidden render deliberately has no node list.
        const pointerNodes = hideBlockTools ? nodePositions(editor) : nodes;
        const index = pointerNodes.findIndex(
          (node) => event.clientY < ownRect(node.element).bottom,
        );
        const row = pointerNodes[index]?.element;
        setPointer(
          row?.matches("li") && event.clientY >= row.getBoundingClientRect().top
            ? row
            : "frame",
        );
        setHover(index < 0 ? Math.max(0, pointerNodes.length - 1) : index);
      }}
      onFocusCapture={(event) => {
        // React portal focus still reaches this frame. Only caret focus inside
        // the editor may change the row; menu focus must keep its original anchor.
        if (menuOpen.current || !editor.view.dom.contains(event.target as Node))
          return;
        const index = nodes
          .map(
            (node) =>
              editor.state.selection.from >= node.pos &&
              editor.state.selection.from < node.end,
          )
          .lastIndexOf(true);
        if (index >= 0) setHover(index);
      }}
    >
      <EditorContent editor={editor} />
      {anchor &&
        current &&
        pointer &&
        node &&
        (isHeading
          ? hasSection(current.element)
          : pointer === current.element && hasSublist(node)) && (
          <FoldButton
            key={current.pos}
            className={
              isHeading
                ? "writing-fold writing-heading-fold"
                : "writing-fold writing-list-fold"
            }
            style={{
              top: anchor.top + anchor.height / 2,
              left: anchor.left,
            }}
            aria-label={foldLabel}
            title={foldLabel}
            aria-expanded={!folded}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (isHeading)
                return toggleHeading(editor, current.pos, current.element);
              if (!folded) reserveFoldSpace(current.element);
              toggleWritingFold(editor, current.pos);
            }}
          />
        )}
      {current && !hideBlockTools && (
        <BlockActions
          anchor={anchor}
          kind={kind}
          empty={node?.type.name === "paragraph" && node.content.size === 0}
          onCanvas={onCanvas}
          paragraphAlignment={(() => {
            if (
              !node ||
              !["heading", "paragraph", "blockquote"].includes(node.type.name)
            )
              return;
            const range = { from: current.pos + 1, to: current.end - 1 };
            const target = alignmentFor(editor.state.doc, range);
            return (
              target && {
                value: target.value,
                change: (value) => {
                  if (
                    !editor.isDestroyed &&
                    editor.state.doc.nodeAt(current.pos) === node
                  )
                    alignParagraphs(editor, range, value);
                },
              }
            );
          })()}
          mathAlignment={
            node?.type.name === "blockMath"
              ? {
                  value: readMathSource(node.attrs.latex).alignment,
                  change: (alignment) => {
                    if (!current || editor.isDestroyed) return;
                    editor.view.dispatch(
                      editor.state.tr.setNodeMarkup(current.pos, undefined, {
                        ...node.attrs,
                        latex: writeMathSource(node.attrs.latex, alignment),
                      }),
                    );
                  },
                }
              : undefined
          }
          tableHeaders={
            kind === "table" && (
              <TableHeaderItems editor={editor} pos={current.pos} />
            )
          }
          tableOutput={
            node?.type.name === "table"
              ? {
                  copy: () =>
                    navigator.clipboard.writeText(
                      delimitedTable(tableRows(node), "\t"),
                    ),
                  download: () => downloadTable(node),
                }
              : undefined
          }
          onFormat={
            (node &&
              [
                "paragraph",
                "heading",
                "bulletList",
                "orderedList",
                "taskList",
                "blockquote",
              ].includes(node.type.name)) ||
            (node && isListItem(node))
              ? (format) => {
                  if (!current || editor.isDestroyed) return;
                  const selection = TextSelection.between(
                    editor.state.doc.resolve(current.pos + 1),
                    editor.state.doc.resolve(current.end - 1),
                  );
                  onFormat(format, { from: selection.from, to: selection.to });
                }
              : undefined
          }
          tableActions={
            node?.type.name === "table"
              ? [
                  { label: "加一行", run: () => tableCommand("addRowAfter") },
                  {
                    label: "加一列",
                    run: () => tableCommand("addColumnAfter"),
                  },
                  { label: "删除行", run: () => tableCommand("deleteRow") },
                  { label: "删除表格", run: () => tableCommand("deleteTable") },
                ]
              : undefined
          }
          onConvert={
            (node &&
              [
                "paragraph",
                "heading",
                "bulletList",
                "orderedList",
                "taskList",
                "blockquote",
                "codeBlock",
              ].includes(node.type.name)) ||
            (node && isListItem(node))
              ? convert
              : undefined
          }
          onRemove={() => {
            if (current) {
              const unit = textUnit(editor.state.doc, current.pos, current.end);
              editor
                .chain()
                .focus()
                .deleteRange({ from: unit.from, to: unit.to })
                .run();
            }
          }}
          onOpenChange={(open) => {
            menuOpen.current = open;
          }}
          onInsert={insert}
          onDragStart={(event) => onDrag(event, current.pos, current.end)}
          onDragEnd={onDragEnd}
          onMove={(direction) => onMove(current.pos, current.end, direction)}
        />
      )}
    </div>
  );
}
