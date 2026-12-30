import { useLanguage } from "../i18n/language";
import { formulaText, mathClipboardText } from "./mathClipboard";
import { normalizeMathMarkdown } from "./mathDelimiters";
import type { NoteAIRange } from "./noteAI";
import {
  memo,
  useMemo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
} from "react";
import { useEditor } from "@tiptap/react";
import type { Editor } from "@tiptap/core";
import { Fragment, Slice, type ResolvedPos } from "@tiptap/pm/model";
import { Selection, TextSelection, NodeSelection } from "@tiptap/pm/state";
import {
  normalizeClipboardHTML,
  plainTextSlice,
  recognizePastedMath,
} from "./clipboard";
import { notionClipboardData, restoreNotionBlanks } from "./notionClipboard";
import { WritingHeading } from "./WritingHeading";
import { SlashMenu } from "./SlashMenu";
import { RichBlockFrame } from "./RichBlockFrame";
import type { InsertKind } from "./BlockActions";
import { handleListNumbering } from "./listNumbering";
import { WritingStarterKit } from "./WritingStarterKit";
import { ParagraphAlignment } from "./paragraphAlignment";
import { WritingMarkdown } from "./manuscriptMarkdown";
import { AddressEscape, escapeLiteralAddresses } from "./literalAddresses";
import { InlineMath } from "@tiptap/extension-mathematics";
import { FormulaToolbar } from "./FormulaToolbar";
import {
  WritingInlineNote,
  ReferenceContext,
  type InlineReferenceContext,
} from "./InlineNoteView";
import { WritingBlockMath } from "./WritingMath";
import { FormulaPopover, type FormulaSession } from "./FormulaPopover";
import { readWritingTableLayout } from "@nomi/core";
import { withoutTableBreaks } from "./tableMarkdown";
import { WritingCodeBlock } from "./CodeBlock";
import {
  atTextStart,
  atVerticalEdge,
  verticalDirection,
  type BoundaryDirection,
} from "./verticalNavigation";
import { SectionVisibility } from "./headingFolds";
import { WritingFolds } from "./writingFolds";
import { WritingComposition } from "./WritingComposition";
import { WritingTable, WritingTableView } from "./WritingTable";
import { TableControls } from "./TableControls";
import { TableKit } from "@tiptap/extension-table";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import { LinkPopover, linkSession, type LinkSession } from "./LinkPopover";
import {
  SelectionToolbar,
  formatText,
  type TextFormat,
  type TextRange,
} from "./SelectionToolbar";
import "katex/dist/katex.min.css";
import "./math.css";

// A pasted zero-width space can leave a visually empty line. Only accept
// plain text here: inline math and other atoms can also have no textContent.
function isBlankBoundary($from: ResolvedPos, direction: "previous" | "next") {
  const line = $from.parent;
  if (!line.content.size) return true;
  const child = line.firstChild;
  if (
    direction !== "previous" ||
    line.childCount !== 1 ||
    !child?.isText ||
    child.marks.length
  )
    return false;
  // Backspace after real spaces must still erase just one character.
  return $from.parentOffset === 0
    ? /^[\s\u200b]+$/.test(child.textContent)
    : /^\u200b+$/.test(child.textContent);
}

// Keep unrepresented syntax in source mode. Opening a document must never rewrite it.
export function needsSourceEditor(source: string) {
  const prose = source
    .replace(
      /^(?:<!-- nomi-table-(?:types|headers|widths): .* -->\r?\n){1,3}(?=\|[^\n]+\n\|[ :|-]+\|)/gm,
      (lines) => (readWritingTableLayout(lines)?.prefix === lines ? "" : lines),
    )
    .replace(/^(```|~~~)[\s\S]*?^\1.*$/gm, "")
    .replace(/`[^`\n]*`/g, "")
    .replace(/\$\$[\s\S]*?\$\$/g, "")
    .replace(/\$[^$\n]+\$/g, "");
  return (
    /^---\s*$/m.test(prose.split("\n").slice(0, 1).join("")) ||
    /<\/?[A-Za-z!]|\{%|\{\{|!\[|\[\^[^\]]+\]|^\[[^\]]+\]:/m.test(
      withoutTableBreaks(prose),
    )
  );
}
type WritingEditorProps = Parameters<typeof RichMarkdownEditorContent>[0];
const MemoWritingEditor = memo(RichMarkdownEditorContent);
export function RichMarkdownEditor(
  props: WritingEditorProps & {
    references: InlineReferenceContext;
    deferDraft?: boolean;
  },
) {
  const { t } = useLanguage();
  const [activated, setActivated] = useState(!props.deferDraft);
  const focusOnMount = useRef(false);
  const latest = useRef(props);
  latest.current = props;
  const callbacks = useMemo(
    () => ({
      onChange: (...args: Parameters<WritingEditorProps["onChange"]>) =>
        latest.current.onChange(...args),
      onBlur: () => latest.current.onBlur(),
      onActivate: () => latest.current.onActivate(),
      onBoundary: (...args: Parameters<WritingEditorProps["onBoundary"]>) =>
        latest.current.onBoundary(...args),
      onBackspaceAtStart: (paragraph: boolean) =>
        latest.current.onBackspaceAtStart(paragraph),
      onDeleteBoundary: (direction: "previous" | "next") =>
        latest.current.onDeleteBoundary?.(direction),
      onDeleteEmpty: (direction: "previous" | "next") =>
        latest.current.onDeleteEmpty?.(direction) ?? false,
      onCanvas: () => latest.current.onCanvas(),
      onAI: (range: NoteAIRange) => latest.current.onAI?.(range),
      onEditor: (editor: Editor | null) => {
        latest.current.onEditor(editor);
        if (editor && focusOnMount.current) {
          focusOnMount.current = false;
          editor.view.focus();
        }
      },
      onInsert: (...args: Parameters<WritingEditorProps["onInsert"]>) =>
        latest.current.onInsert(...args),
      onBlockDrag: (...args: Parameters<WritingEditorProps["onBlockDrag"]>) =>
        latest.current.onBlockDrag(...args),
      onBlockDragEnd: () => latest.current.onBlockDragEnd(),
      onBlockMove: (...args: Parameters<WritingEditorProps["onBlockMove"]>) =>
        latest.current.onBlockMove(...args),
    }),
    [],
  );
  // Empty insertion points between embeds can outnumber the paragraphs.
  // Preserve their exact line box and tab order without a ProseMirror instance.
  if (props.deferDraft && !activated) {
    const focus = () => {
      focusOnMount.current = true;
      setActivated(true);
    };
    return (
      <div
        className="rich-writing"
        onPointerMove={(event) => {
          if (!event.buttons && event.pointerType === "mouse")
            setActivated(true);
        }}
      >
        <div className="writing-rich-frame">
          <div
            className="tiptap"
            role="textbox"
            aria-multiline="true"
            aria-label={t("Note body")}
            tabIndex={0}
            data-draft-placeholder=""
            onFocus={focus}
            onMouseDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              focus();
            }}
          >
            <p>
              <br className="ProseMirror-trailingBreak" />
            </p>
          </div>
        </div>
      </div>
    );
  }
  return (
    <ReferenceContext.Provider value={props.references}>
      <MemoWritingEditor
        key={props.foldKey}
        {...callbacks}
        onAI={props.onAI ? callbacks.onAI : undefined}
        foldKey={props.foldKey}
        isTail={props.isTail}
        source={props.source}
        placeholder={props.placeholder}
        hideBlockTools={props.hideBlockTools}
      />
    </ReferenceContext.Provider>
  );
}
function RichMarkdownEditorContent({
  isTail,
  foldKey,
  source,
  onChange,
  onBlur,
  onActivate,
  onBoundary,
  onBackspaceAtStart,
  onDeleteEmpty,
  onDeleteBoundary,
  onCanvas,
  onEditor,
  onInsert,
  onAI,
  onBlockDrag,
  onBlockDragEnd,
  onBlockMove,
  placeholder = "",
  hideBlockTools = false,
}: {
  foldKey: string;
  isTail: boolean;
  source: string;
  onAI?: (range: NoteAIRange) => void;
  onChange: (source: string, isolated?: boolean) => void;
  onBlur: () => void;
  onActivate: () => void;
  onBackspaceAtStart: (paragraph: boolean) => boolean;
  onBoundary: (direction: BoundaryDirection) => boolean;
  onDeleteBoundary?: (direction: "previous" | "next") => void;
  onDeleteEmpty?: (direction: "previous" | "next") => boolean;
  onCanvas: () => void;
  onEditor: (editor: Editor | null) => void;
  onInsert: (
    kind: InsertKind,
    pos: number,
    replaceTo?: number,
    replaceText?: string,
  ) => void;
  onBlockDrag: (
    event: DragEvent<HTMLButtonElement>,
    pos: number,
    end: number,
  ) => void;
  onBlockDragEnd: () => void;
  onBlockMove: (pos: number, end: number, direction: -1 | 1) => void;
  placeholder?: string;
  hideBlockTools?: boolean;
}) {
  const { t } = useLanguage();
  const callbacks = useRef({
    onChange,
    onBlur,
    onActivate,
    onBoundary,
    onBackspaceAtStart,
    onDeleteEmpty,
    onDeleteBoundary,
  });
  callbacks.current = {
    onChange,
    onBlur,
    onActivate,
    onBoundary,
    onBackspaceAtStart,
    onDeleteEmpty,
    onDeleteBoundary,
  };
  const tail = useRef(isTail);
  tail.current = isTail;
  const emitted = useRef(source);
  // The document history is shared with attachments and Canvas. Retain the
  // local caret for each source snapshot when that history restores text.
  const selections = useRef(new Map<string, ReturnType<Selection["toJSON"]>>());
  const lastSelection = useRef<ReturnType<Selection["toJSON"]> | undefined>(
    undefined,
  );
  const receivingSource = useRef(false);
  const marked = useRef<Editor["state"]["doc"] | null>(null);
  const rememberSelection = (
    source: string,
    selection: ReturnType<Selection["toJSON"]>,
  ) => {
    selections.current.set(source, selection);
    if (selections.current.size > 40)
      selections.current.delete(selections.current.keys().next().value!);
  };
  const [math, setMath] = useState<FormulaSession>();
  const [link, setLink] = useState<LinkSession>();
  const closeLink = useCallback(() => setLink(undefined), []);
  const hoverTimer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  const liveEditor = useRef<Editor | null>(null);
  function publish(editor: Editor, isolated = false) {
    const next = editor.markdown!.serialize(
      escapeLiteralAddresses(editor.getJSON()),
    );
    rememberSelection(next, editor.state.selection.toJSON());
    if (next === emitted.current) return;
    emitted.current = next;
    callbacks.current.onChange(next, isolated);
  }
  function commitComposition(editor: Editor) {
    const before = marked.current;
    marked.current = null;
    if (before && !editor.isDestroyed && !before.eq(editor.state.doc))
      publish(editor);
  }
  function toggleFormula(pos: number, latex: string, block: boolean) {
    const editor = liveEditor.current;
    if (!editor || editor.isDestroyed) return;
    // Focus can synchronously dismiss the popover. Check the live target
    // before that happens, even if its position changed during preview.
    const target = editor.view.nodeDOM(pos);
    const editing =
      target instanceof HTMLElement && target.hasAttribute("data-math-editing");
    editor.view.focus();
    if (editing) {
      setMath(undefined);
      return;
    }
    editor.commands.setNodeSelection(pos);
    setMath({ latex, block, pos });
  }
  const editor = useEditor({
    extensions: [
      WritingComposition.configure({ isTail: () => tail.current }),
      SectionVisibility,
      WritingFolds.configure({ storageKey: foldKey }),
      WritingHeading,
      WritingStarterKit.configure({
        heading: false,
        codeBlock: false,
        dropcursor: { class: "writing-native-dropcursor" },
        underline: false,
        trailingNode: {
          notAfter: [
            "heading",
            "codeBlock",
            "blockquote",
            "bulletList",
            "orderedList",
            "taskList",
          ],
        },
        link: { openOnClick: false, defaultProtocol: "https" },
      }),
      WritingMarkdown,
      ParagraphAlignment,
      AddressEscape,
      WritingInlineNote,
      WritingCodeBlock,
      TableKit.configure({ table: false }),
      WritingTable.configure({
        View: WritingTableView,
        renderWrapper: true,
        resizable: true,
        cellMinWidth: 72,
        lastColumnResizable: true,
      }),
      TaskList,
      TaskItem.configure({
        nested: true,
        HTMLAttributes: { "data-type": "taskItem" },
      }),
      InlineMath.configure({
        katexOptions: { throwOnError: false, trust: false },
        onClick: (node, pos) => toggleFormula(pos, node.attrs.latex, false),
      }),
      WritingBlockMath.configure({
        katexOptions: { throwOnError: false, trust: false, displayMode: true },
        onClick: (node, pos) => toggleFormula(pos, node.attrs.latex, true),
      }),
    ],
    content: normalizeMathMarkdown(source),
    contentType: "markdown",
    editorProps: {
      clipboardTextSerializer: (slice) => mathClipboardText(slice.content),
      handleDOMEvents: {
        compositionstart(view) {
          if (liveEditor.current) commitComposition(liveEditor.current);
          marked.current = view.state.doc;
          rememberSelection(emitted.current, view.state.selection.toJSON());
          return false;
        },
        compositionend() {
          // Let ProseMirror read the final DOM mutation first. A subsequent
          // composition or blur can also close this session synchronously.
          const current = marked.current;
          queueMicrotask(() => {
            const editor = liveEditor.current;
            if (editor && marked.current === current) commitComposition(editor);
          });
          return false;
        },
        copy: (view, event) => {
          const selection = view.state.selection;
          if (
            !(selection instanceof NodeSelection) ||
            !["inlineMath", "blockMath"].includes(selection.node.type.name) ||
            !event.clipboardData
          )
            return false;
          event.clipboardData.clearData();
          event.clipboardData.setData(
            "text/plain",
            formulaText(
              selection.node.attrs.latex,
              selection.node.type.name === "blockMath",
            ),
          );
          event.preventDefault();
          return true;
        },
        mousedown: (_view, event) => {
          if (
            event.button !== 0 ||
            !(event.target instanceof Element) ||
            !event.target.closest(
              '[data-type="block-math"],[data-type="inline-math"]',
            )
          )
            return false;
          // Keep the rendered atom stable until its click handler opens the editor.
          event.preventDefault();
          return true;
        },
      },
      transformPastedHTML: normalizeClipboardHTML,
      transformPasted: (slice, view, plain) =>
        plain || view.state.selection.$from.parent.type.spec.code
          ? slice
          : recognizePastedMath(slice, view.state.schema),
      clipboardTextParser: (text, context, plain, view) => {
        // Explicit Markdown structures paste as editable content. Ordinary prose
        // keeps its exact line breaks, and Shift-paste remains plain text.
        if (
          !plain &&
          !context.parent.type.spec.code &&
          editor?.markdown &&
          (text.includes("](#nomi-note/") ||
            /^(?:#{1,6} |```|~~~|> |[-*+] |\d+\. )|^\s*\|.*\|\s*\n\s*\|[\s:|-]+\|/m.test(
              text,
            ))
        ) {
          try {
            const parsed = view.state.schema.nodeFromJSON(
              editor.markdown.parse(normalizeMathMarkdown(text)),
            );
            return Slice.maxOpen(Fragment.from(parsed.content));
          } catch {
            /* Fall back to the original plain-text paste. */
          }
        }
        return plainTextSlice(text, context, view.state.schema)!;
      },
      handlePaste(view, event, slice) {
        if (view.state.selection.$from.parent.type.spec.code) return false;
        const restored = restoreNotionBlanks(
          notionClipboardData(event.clipboardData),
          slice,
          view.state.schema,
        );
        if (!restored) return false;
        view.dispatch(
          view.state.tr
            .replaceSelection(restored)
            .scrollIntoView()
            .setMeta("paste", true)
            .setMeta("uiEvent", "paste"),
        );
        return true;
      },
      handleKeyDown(view, event) {
        if (
          (event.metaKey || event.ctrlKey) &&
          event.key.toLowerCase() === "k" &&
          event.shiftKey &&
          !event.altKey &&
          !view.composing &&
          !event.isComposing &&
          liveEditor.current &&
          view.state.selection instanceof TextSelection &&
          !view.state.selection.$from.parent.type.spec.code
        ) {
          setLink(linkSession(liveEditor.current, view.state.selection));
          return true;
        }
        const move = verticalDirection(event);
        if (move && !view.composing && atVerticalEdge(view, move))
          return callbacks.current.onBoundary(move);
        if (
          event.isComposing ||
          view.composing ||
          event.shiftKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          !view.state.selection.empty
        )
          return false;
        // Chromium handles wrapped lines and paragraphs within one editor.
        if (
          event.key === "ArrowLeft" &&
          !event.defaultPrevented &&
          window.nomiDesktop?.platform === "darwin" &&
          atTextStart(view)
        )
          return callbacks.current.onBoundary("left");
        if (
          (event.key === "Enter" || event.key === "Backspace") &&
          handleListNumbering(view, event.key)
        )
          return true;
        const { from, $from } = view.state.selection;
        const direction =
          event.key === "Backspace"
            ? "previous"
            : event.key === "Delete"
              ? "next"
              : undefined;
        // Remove a blank first line before considering navigation to the title.
        // A lone empty paragraph is the last input of an otherwise empty note.
        const heading = $from.parent.type.name === "heading";
        if (
          direction &&
          $from.depth === 1 &&
          ($from.parent.type.name === "paragraph" ||
            (heading && direction === "previous")) &&
          isBlankBoundary($from, direction) &&
          (direction === "previous"
            ? $from.index(0) === 0
            : $from.index(0) === view.state.doc.childCount - 1)
        ) {
          const only = view.state.doc.childCount === 1;
          if (only && callbacks.current.onDeleteEmpty?.(direction)) return true;
          if (!only || heading) {
            const tr = view.state.tr.delete($from.before(), $from.after());
            tr.setSelection(
              TextSelection.near(
                tr.doc.resolve(Math.min($from.before(), tr.doc.content.size)),
                direction === "previous" ? 1 : -1,
              ),
            );
            view.dispatch(
              tr.setMeta("writingBoundaryDelete", true).scrollIntoView(),
            );
            if (!only) callbacks.current.onDeleteBoundary?.(direction);
            return true;
          }
        }
        // Each enclosing node contributes one opening token at the very start.
        if (
          event.key === "Backspace" &&
          view.state.selection instanceof TextSelection &&
          from === $from.depth &&
          callbacks.current.onBackspaceAtStart(
            $from.depth === 1 && $from.parent.type.name === "paragraph",
          )
        )
          return true;
        return false;
      },
      attributes: {
        "aria-label": t("Note body"),
        role: "textbox",
        "aria-multiline": "true",
        "data-placeholder": placeholder,
      },
    },
    onTransaction: ({ editor, transaction }) => {
      if (receivingSource.current) return;
      if (marked.current) {
        lastSelection.current = editor.state.selection.toJSON();
        return;
      }
      if (transaction.docChanged && lastSelection.current)
        rememberSelection(emitted.current, lastSelection.current);
      lastSelection.current = editor.state.selection.toJSON();
      if (!transaction.docChanged)
        rememberSelection(emitted.current, lastSelection.current);
    },
    onUpdate: ({ editor, transaction }) => {
      // Focus alone may append a typing position in the last editor.
      // It must not rewrite the Markdown before the user actually edits.
      if (marked.current || !transaction.docChanged) return;
      publish(
        editor,
        !!transaction.getMeta("writingBoundaryDelete") ||
          !!transaction.getMeta("paste") ||
          ["paste", "cut", "drop"].includes(transaction.getMeta("uiEvent")),
      );
    },
    onBlur: ({ editor }) => {
      commitComposition(editor);
      callbacks.current.onBlur();
    },
    onFocus: () => callbacks.current.onActivate(),
  });
  liveEditor.current = editor;
  useEffect(() => {
    if (editor && source !== emitted.current) {
      const saved = selections.current.get(source);
      const previous = editor.state.selection.from;
      receivingSource.current = true;
      try {
        emitted.current = source;
        editor.commands.setContent(normalizeMathMarkdown(source), {
          contentType: "markdown",
          emitUpdate: false,
        });
        let restored: Selection;
        try {
          restored = saved
            ? Selection.fromJSON(editor.state.doc, saved)
            : TextSelection.near(
                editor.state.doc.resolve(
                  Math.min(previous, editor.state.doc.content.size),
                ),
              );
        } catch {
          restored = TextSelection.near(
            editor.state.doc.resolve(
              Math.min(previous, editor.state.doc.content.size),
            ),
          );
        }
        const transaction = editor.state.tr.setSelection(restored);
        editor.view.dispatch(
          editor.isFocused ? transaction.scrollIntoView() : transaction,
        );
        lastSelection.current = editor.state.selection.toJSON();
      } finally {
        receivingSource.current = false;
      }
    }
  }, [source, editor]);
  const editorCallback = useRef(onEditor);
  editorCallback.current = onEditor;
  useEffect(() => {
    editorCallback.current(editor);
    return () => editorCallback.current(null);
  }, [editor]);
  if (!editor) return null;
  const applyFormat = (format: TextFormat, range: TextRange) => {
    if (editor.isDestroyed) return;
    if (format === "link") {
      editor.commands.setTextSelection(range);
      setLink(linkSession(editor, range));
    } else if (format === "formula") {
      setMath({
        latex: editor.state.doc.textBetween(range.from, range.to),
        block: false,
        range,
      });
    } else formatText(editor, format, range);
  };
  return (
    <div
      className="rich-writing"
      onPointerOver={(event) => {
        const target = (event.target as Element).closest<HTMLAnchorElement>(
          ".tiptap a[href]",
        );
        if (
          !target ||
          event.pointerType === "touch" ||
          event.buttons ||
          math ||
          (link && !link.anchor)
        )
          return;
        window.clearTimeout(hoverTimer.current);
        hoverTimer.current = window.setTimeout(() => {
          if (
            editor.isDestroyed ||
            !target.isConnected ||
            editor.view.composing ||
            !window.getSelection()?.isCollapsed
          )
            return;
          const pos = editor.view.posAtDOM(target, 0);
          if (pos < 0) return;
          const session = linkSession(editor, { from: pos, to: pos }, target);
          if (
            session.href &&
            !document.querySelector(".writing-link-tools.property-editor")
          )
            setLink(session);
        }, 240);
      }}
      onPointerOut={() => window.clearTimeout(hoverTimer.current)}
    >
      <TableControls editor={editor} disabled={!!math || !!link} />
      <FormulaToolbar
        editor={editor}
        disabled={!!math || !!link}
        onEdit={setMath}
      />
      <SelectionToolbar
        editor={editor}
        onFormat={applyFormat}
        onAI={onAI}
        disabled={!!math || !!link}
      />
      <SlashMenu
        onAI={onAI}
        editor={editor}
        onInsert={onInsert}
        onFormula={(range) => setMath({ latex: "", block: true, range })}
      />
      <RichBlockFrame
        editor={editor}
        hideBlockTools={hideBlockTools}
        onInsert={onInsert}
        onDrag={onBlockDrag}
        onDragEnd={onBlockDragEnd}
        onMove={onBlockMove}
        onFormat={applyFormat}
        onFormula={(range) => setMath({ latex: "", block: true, range })}
        onCanvas={onCanvas}
      />
      {math && (
        <FormulaPopover
          key={`${math.pos ?? "insert"}:${math.range?.from}:${math.block}`}
          editor={editor}
          session={math}
          onClose={() => setMath(undefined)}
        />
      )}
      {link && (
        <LinkPopover
          key={link.from + ":" + !!link.anchor}
          session={link}
          editor={editor}
          close={closeLink}
        />
      )}
    </div>
  );
}
