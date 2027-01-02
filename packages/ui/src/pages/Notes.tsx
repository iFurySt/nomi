import { NoteExport } from "../writing/NoteExport";
import { NoteSharing } from "../writing/NoteSharing";
import { ArticlePublishing } from "../writing/ArticlePublishing";
import { droppedWebImage, externalDrop } from "../writing/externalImageDrop";
import { ListImages, listImageDrop } from "../writing/ListImage";
import { emptyDraft } from "../writing/manuscriptLines";
import {
  useNoteSyncStatus,
  NoteSyncReview,
  ReviewList,
  ReviewEntry,
  ReviewUndo,
} from "../writing/NoteSyncReview";
import { useLanguage } from "../i18n/language";
import { recordNoteVisit } from "../writing/recent-notes";
import {
  createManuscript,
  focusNewNoteBody,
  prependNoteCommands,
} from "../writing/create-note";
import { startTextDrag } from "../writing/textDrag";
import { useBlockSelection } from "../writing/useBlockSelection";
import { useWorkspace } from "../workspace-context";
import {
  readInteractiveClipboard,
  interactiveErrorMessage,
} from "../interactive/clipboard";
import {
  BLOCK_CLIPBOARD,
  decodeSelected,
  removeBlocks,
} from "../writing/blockSelection";
import { WorkspaceTitle } from "../components/WorkspaceTitle";
import {
  enterEditor,
  verticalDirection,
  type BoundaryDirection,
} from "../writing/verticalNavigation";
import { WritingTitle } from "../writing/WritingTitle";
import { NotesLoading } from "../writing/NotesLoading";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from "react";
import type { Editor } from "@tiptap/core";
import { BlockActions, type InsertKind } from "../writing/BlockActions";
import {
  clearBlockMotion,
  followBlock,
  settleBlockMotion,
} from "../writing/blockMotion";
import {
  dropPosition,
  nodePositions,
  insertionNode,
} from "../writing/RichBlockFrame";
import {
  insertAt,
  moveBlock,
  textSnapshot,
  type BlockPoint,
  type BlockDrag,
  type TextSnapshot,
} from "../writing/blockOperations";
import { DeletedNoteToasts, type DeletionNotice } from "../writing/NoteTrash";
import { FileText } from "../components/icons";
import { NoteFind } from "../writing/NoteFind";
import { WritingOutline } from "../writing/WritingOutline";
import { Markdown } from "../canvas/Markdown";
import {
  defaultCollection,
  emptyRecords,
  type CollectionRecords,
  isCollectionBlock,
  isSvgAsset,
  isRasterMime,
  isHeifMime,
  type CollectionSettings,
  type NoteProperty,
  noteAncestors,
  noteSubtreeIds,
  removedNoteTrees,
  newCanvasId,
  temperatureProgram,
  parseInteractiveProgram,
  emptyCanvasScene,
  type CanvasBlock,
  type CanvasCommand,
} from "@nomi/core";
import {
  documentDirectoryAvailable,
  documentRequest,
  canvasAssetDigest,
  canvasImageMime,
  type CanvasAssetWrite,
} from "@nomi/platform";
import { DocumentNotice } from "../canvas/DocumentNotice";
import { useCanvasDocument } from "../canvas/useCanvasDocument";
import { InteractiveBlock } from "../canvas/InteractiveBlock";
import { standaloneLink } from "../../../core/src/preview";
import { UrlPreview } from "../canvas/UrlPreview";
import { AssetContent } from "../canvas/CanvasContent";
import {
  RichMarkdownEditor,
  needsSourceEditor,
} from "../writing/RichMarkdownEditor";
import { NoteBreadcrumb } from "../writing/NoteBreadcrumb";
import { referenceMarkdown } from "../writing/inlineNote";
import { escapeLiteralAddresses } from "../writing/literalAddresses";
import { NoteLink, NoteReference } from "../writing/NoteLink";
import { NoteCollection } from "../writing/NoteCollection";
import { newViewBlock, renameView } from "../writing/notePageViews";
import { NotePageMenu, useNotePageView } from "../writing/NotePageView";
import {
  EmbeddedCanvasBlock,
  NotePageCanvas,
} from "../canvas/EmbeddedCanvasBlock";
import { NoteHistoryDialog } from "../writing/NoteHistoryDialog";
import { NoteCompressionDialog } from "../writing/NoteCompressionDialog";
import type { NoteActions } from "../writing/NoteMenu";
import { useNoteIdSet } from "../writing/useNoteIdSet";
import { NoteProperties } from "../writing/NoteProperties";
import { NoteIconPicker, type ChangeNoteIcon } from "../writing/NoteIconPicker";
import { NotesLibrary, noteMoveTargets } from "../writing/NotesLibrary";
import { ResizableNotesLayout } from "../writing/ResizableNotesLayout";
import { useImageDrag } from "../writing/useImageDrag";
import {
  ImageResizeHandles,
  imageStyle,
  renderWritingRows,
  type ResizeImages,
} from "../writing/ImageLine";
import {
  remainingImageWidths,
  writingRows,
  type WritingRow,
} from "../writing/writingRows";
import { NoteAIPreview } from "../writing/NoteAIPreview";
import { NoteAnnotationEditor } from "../writing/NoteAnnotations";
import { NoteChat, NoteChatLauncher } from "../writing/NoteChat";
import {
  NoteAnnotationHighlight,
  type AnchoredAnnotation,
} from "../writing/NoteAnnotationHighlight";
import { CanvasContent } from "../canvas/CanvasContent";
import {
  noteAIContext,
  generatedNoteBlocks,
  reviseNoteGeneration,
  type NoteAIRange,
} from "../writing/noteAI";
import type {
  CanvasDocument,
  CanvasNote,
  NoteGenerationContext,
  NoteAnnotation,
} from "@nomi/core";
import { Modal } from "../components/primitives";
import { Select } from "../components/Select";
import "../writing/writing.css";

// ProseMirror reads the DOM selection while Tiptap installs and removes node
// views. Keep those updates out of layout until the whole article is ready.
function mountArticle(article: HTMLElement | null) {
  if (!article) return;
  article.style.removeProperty("display");
  return () => {
    article.style.display = "none";
  };
}

export function Notes({
  profile,
  canvas,
}: {
  profile: string;
  canvas?: ReactNode;
}) {
  const { t } = useLanguage();
  const { notify } = useWorkspace();
  const data = useCanvasDocument(profile),
    doc = data.document;
  const syncStatus = useNoteSyncStatus();
  const targets = syncStatus?.reviewTargets ?? [];
  const [reviewKey, setReviewKey] = useState<string>();
  const [hiddenProperties, setHiddenProperties] = useNoteIdSet(
    `nomi:notes:${profile}:hidden-properties`,
  );
  const selectionKey = `nomi:notes:${profile}:selected`;
  const readSelection = () => {
    const requested = new URLSearchParams(location.hash.split("?")[1]).get(
      "note",
    );
    if (requested) return requested;
    try {
      return localStorage.getItem(selectionKey) ?? "";
    } catch {
      return "";
    }
  };
  const [selected, setSelected] = useState(readSelection);
  const [referenceDraft, setReferenceDraft] = useState<{
    from: string;
    caret: number;
    block: Extract<CanvasBlock, { type: "markdown" }>;
  }>();
  const [focusedRow, setFocusedRow] = useState<string>();
  const [activeText, setActiveText] = useState("");
  const [deleted, setDeleted] = useState<DeletionNotice[]>([]);
  const dismissDeletion = useCallback((key: string) => {
    setDeleted((items) => items.filter((item) => item.key !== key));
  }, []);
  useEffect(() => {
    const restored = new Set(
      deleted
        .filter((item) => doc?.notes.some((n) => n.id === item.id))
        .map((item) => item.key),
    );
    if (restored.size)
      setDeleted((items) => items.filter((item) => !restored.has(item.key)));
  }, [deleted, doc?.notes]);
  const titleInput = useRef<HTMLInputElement>(null);
  const headingIconTrigger = useRef<HTMLButtonElement>(null);
  const editors = useRef(new Map<string, Editor>());
  const pasteFocus = useRef<{ origin: HTMLElement; last: string } | null>(null);
  const [listImages] = useState(() => new ListImages(editors.current));
  const dragging = useRef<BlockDrag | undefined>(undefined);
  const [dragActive, setDragActive] = useState(false);
  const [writingInput, setWritingInput] = useState(false);
  const writingPointer = useRef<{ x: number; y: number } | undefined>(
    undefined,
  );
  const insertion = useRef<
    | {
        noteId: string;
        point: BlockPoint;
        photoPeers?: string[];
        dropRevision?: number;
        fileFallback?: BlockPoint;
        source?: string;
        snapshot?: TextSnapshot;
      }
    | undefined
  >(undefined);
  const [noteAI, setNoteAI] = useState<{
    id: string;
    noteId: string;
    rowId: string;
    order: string[];
    context: NoteGenerationContext;
    cursor?: { editor: Editor; position: number };
    result?: CanvasBlock[];
    anchor: NonNullable<typeof insertion.current>;
  }>();
  const [aiOpen, setAIOpen] = useState(false);
  const [annotations, setAnnotations] = useState<AnchoredAnnotation[]>([]);
  const [annotationEdit, setAnnotationEdit] = useState<{
    id: string;
    isNew: boolean;
  }>();
  const [aiBusy, setAIBusy] = useState(false);
  const [aiPreview, setAIPreview] = useState<CanvasDocument>();
  const showingNote = !canvas;
  useEffect(() => {
    setReferenceDraft(undefined);
    setNoteAI(undefined);
    setAIOpen(false);
    setAnnotations([]);
    setAnnotationEdit(undefined);
    setAIBusy(false);
    setAIPreview(undefined);
    if (!showingNote) {
      insertion.current = undefined;
      setActiveText("");
      setWritingInput(false);
      setReviewKey(undefined);
    }
  }, [selected, profile, showingNote]);
  const [dropMark, setDropMark] = useState<{
    id: string;
    top: number;
    side?: "left" | "right";
    list?: { top: number; edge: number };
    left?: number;
    width?: number;
    height?: number;
  }>();
  const lastTextEdit = useRef(0);
  const drafts = useRef(new Map<string, string>());
  const [collapsedGaps, setCollapsedGaps] = useState<Set<string>>(new Set());
  const [movingNote, setMovingNote] = useState<string>();
  const [historyNote, setHistoryNote] = useState<string>();
  const [compressingNote, setCompressingNote] = useState<string>();
  const [deletingNote, setDeletingNote] = useState<string>();
  const scrollPane = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!error) return;
    notify(interactiveErrorMessage(new Error(error)));
    setError("");
  }, [error, notify]);
  const [experimentOpen, setExperimentOpen] = useState(false);
  const [canvasToOpen, setCanvasToOpen] = useState<string>();
  const [referenceOpen, setReferenceOpen] = useState(false);
  const [referenceQuery, setReferenceQuery] = useState("");
  const [formula, setFormula] = useState<string>();
  const [existingBlock, setExistingBlock] = useState("");
  const assetInput = useRef<HTMLInputElement>(null),
    programInput = useRef<HTMLInputElement>(null);
  // Canvas shares the library and its actions without selecting or mounting a reader.
  const note = canvas
    ? undefined
    : (doc?.notes.find((n) => n.id === selected) ?? doc?.notes[0]);
  const reviewTarget = targets.find(
    (t) =>
      t.key === reviewKey &&
      (!t.noteId ||
        t.noteId === note?.id ||
        !doc?.notes.some((n) => n.id === t.noteId)),
  );
  const documentId = doc?.id;
  const visitedId = note?.id;
  const imageDrag = useImageDrag(visitedId);
  useEffect(() => {
    if (documentId && visitedId && location.hash.split("?")[0] === "#/notes")
      recordNoteVisit(profile, documentId, visitedId);
  }, [profile, documentId, visitedId]);
  const endEditing = () => {
    data.endGroup();
    void data.flush();
  };
  useEffect(() => {
    const update = () => {
      // Other routes share this sidebar but do not select a note.
      if (location.hash.split("?")[0] === "#/notes")
        setSelected(readSelection());
    };
    // History navigation can reveal the shared sidebar before hashchange.
    // Read the destination before the previous selection is saved again.
    window.addEventListener("popstate", update, true);
    window.addEventListener("hashchange", update);
    return () => {
      window.removeEventListener("popstate", update, true);
      window.removeEventListener("hashchange", update);
    };
  }, [selectionKey]);
  useEffect(() => {
    if (!doc || location.hash.split("?")[0] !== "#/notes") return;
    try {
      if (note) localStorage.setItem(selectionKey, note.id);
      else localStorage.removeItem(selectionKey);
    } catch {
      // View preferences are optional and must never block writing.
    }
  }, [selectionKey, doc, note?.id]);
  useEffect(() => {
    const history = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        !(event.metaKey || event.ctrlKey)
      )
        return;
      const key = event.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      const target = event.target;
      if (
        !(target instanceof Element) ||
        target.closest('.writing-math-popover,[role="dialog"]')
      )
        return;
      if (canvas && !target.closest(".notes-library,.notes-context-menu"))
        return;
      if (target.closest(".notes-library") && target.matches("input,textarea"))
        return;
      if (
        target !== document.body &&
        target !== document.documentElement &&
        target.id !== "main-content" &&
        !target.closest(
          ".notes-scroll,.writing-article,.writing-block-menu,.writing-add-menu,.notes-library,.notes-context-menu",
        )
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      if (key === "y" || event.shiftKey) data.redo();
      else data.undo();
    };
    document.addEventListener("keydown", history, true);
    return () => document.removeEventListener("keydown", history, true);
  }, [canvas, data.undo, data.redo]);
  const choose = (id: string) => {
    setReviewKey(undefined);
    endEditing();
    insertion.current = undefined;
    dragging.current = undefined;
    setDragActive(false);
    setDropMark(undefined);
    setSelected(id);
    location.hash = `/notes?note=${encodeURIComponent(id)}`;
    setError("");
  };
  const attempt = (fn: () => unknown) => {
    try {
      fn();
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const resizeImages: ResizeImages = (sizes) =>
    attempt(() => {
      data.endGroup();
      data.edit(
        sizes.map((size) => ({ type: "set_image_width" as const, ...size })),
      );
    });
  const removeBlock = (id: string) =>
    attempt(() => {
      const current = data.current.current?.notes.find((n) => n.id === note?.id);
      if (!current?.blocks.includes(id)) return;
      data.endGroup();
      data.edit(removeBlocks(current, rows, new Set([id])));
    });
  function openNewNote(id: string) {
    choose(id);
    focusNewNoteBody(id);
  }
  function createNote(parentId?: string, properties?: NoteProperty[]) {
    openNewNote(createManuscript(data, t("未命名文稿"), parentId, properties));
  }
  // Replace this occurrence only. The original reference can also be used on a canvas.
  function replaceReference(
    n: CanvasNote,
    from: string,
    block: CanvasBlock,
  ): CanvasCommand[] {
    if (!n.blocks.includes(from)) throw Error(t("插入位置已失效，请重试。"));
    const replace = (id: string) => (id === from ? block.id : id);
    return [
      { type: "add_block", block },
      {
        type: "set_note_blocks",
        id: n.id,
        blocks: n.blocks.map(replace),
        columnRows: n.columnRows?.map((group) => group.map(replace)),
      },
    ];
  }
  function insertContent(
    target: string,
    block: CanvasBlock,
    writes: CanvasAssetWrite[] = [],
    anchor = insertion.current,
    before: CanvasCommand[] = [],
    additional: CanvasBlock[] = [],
  ) {
    const current = data.current.current!;
    const n = current.notes.find((n) => n.id === target);
    if (!n) throw Error(t("文稿已删除，未插入内容。"));
    const location = anchor?.noteId === target ? anchor : undefined;
    if (
      location?.dropRevision !== undefined &&
      location.dropRevision !== current.revision
    )
      throw Error(t("插入位置已失效，请重试。"));
    const anchorBlock = current.blocks.find((b) => b.id === location?.point.id);
    if (
      location?.source !== undefined &&
      (anchorBlock?.type !== "markdown" ||
        anchorBlock.source !== location.source)
    )
      throw Error(t("插入位置的文字已改变，请重新选择。"));
    const point = location?.point ?? {
      id: n.blocks.includes(activeText) ? activeText : n.blocks.at(-1)!,
      after: true,
    };
    if (block.type === "note-reference" && location) {
      const editor = editors.current.get(point.id);
      // A slash command within a paragraph replaces only the command text.
      // Block commands use top-level positions and keep the standalone block.
      if (
        point.pos !== undefined &&
        point.replaceTo !== undefined &&
        location.snapshot?.doc.resolve(point.pos).depth
      ) {
        if (
          !editor ||
          !editor.state.doc.eq(location.snapshot.doc) ||
          anchorBlock?.type !== "markdown" ||
          !n.blocks.includes(point.id)
        )
          throw Error(t("插入位置的文字已改变，请重新选择。"));
        const { state } = editor;
        const atom = state.schema.nodes.inlineNote.create(block);
        const tr = state.tr.replaceWith(point.pos, point.replaceTo, atom);
        const source = editor.markdown!.serialize(
          escapeLiteralAddresses(tr.doc.toJSON()),
        );
        data.endGroup();
        data.edit([...before, { type: "set_markdown", id: point.id, source }]);
        insertion.current = undefined;
        const caret = point.pos + atom.nodeSize;
        if (!before.length)
          requestAnimationFrame(() => {
            if (!editor.isDestroyed && editor.state.doc.eq(tr.doc))
              editor.commands.focus(caret);
          });
        return;
      }
    }
    const snapshots = new Map(
      [...editors.current].map(([id, editor]) => [id, textSnapshot(editor)]),
    );
    if (location?.snapshot && !snapshots.has(point.id))
      snapshots.set(point.id, location.snapshot);
    const commands: CanvasCommand[] = n.blocks.length
      ? insertAt(current, n, point, block, snapshots)
      : [
          { type: "add_block", block },
          { type: "set_note_blocks", id: n.id, blocks: [block.id] },
        ];
    if (additional.length) {
      const order = commands.find((c) => c.type === "set_note_blocks");
      if (!order || order.type !== "set_note_blocks")
        throw Error(t("无法插入内容。"));
      const ids = additional.map((b) => b.id);
      order.blocks.splice(order.blocks.indexOf(block.id) + 1, 0, ...ids);
      const group = order.columnRows?.find((row) => row.includes(block.id));
      if (group) group.splice(group.indexOf(block.id) + 1, 0, ...ids);
      commands.unshift(
        ...additional.map((b) => ({ type: "add_block" as const, block: b })),
      );
    }
    for (const command of commands) {
      if (command.type === "add_block" && "asset" in command.block) {
        const assetId = command.block.asset;
        const write = writes.find(({ asset }) => asset.id === assetId);
        if (write) command.asset = write.asset;
      }
    }
    data.endGroup();
    data.edit([...before, ...commands], undefined, writes);
    insertion.current = undefined;
  }

  function placeOnCanvas() {
    if (!note) return;
    if (
      !data.current.current!.board.placements.some((p) => p.content === note.id)
    )
      data.edit([
        {
          type: "place",
          placement: {
            id: newCanvasId("place"),
            content: note.id,
            x: 80,
            y: 80,
            width: 680,
          },
        },
      ]);
    location.hash = "/canvas";
  }
  function addBlock(block: CanvasBlock) {
    if (note) insertContent(note.id, block);
  }
  function writeText(row: WritingRow, source: string, isolated = false) {
    const current = data.current.current!;
    if (!note) return;
    const n = current.notes.find((n) => n.id === note.id);
    if (!n) return;
    const id = row.block.id;
    const commands: CanvasCommand[] = [];
    if (current.blocks.some((b) => b.id === id))
      commands.push({ type: "set_markdown", id, source }, ...listImages.changes(id));
    else if (referenceDraft?.block.id === id) {
      commands.push(
        ...replaceReference(n, referenceDraft.from, {
          ...referenceDraft.block,
          source,
        }),
      );
      setReferenceDraft(undefined);
    } else {
      if (emptyDraft(source)) return;
      const blocks = [...n.blocks];
      const index = row.after ? blocks.indexOf(row.after) + 1 : 0;
      blocks.splice(index, 0, id);
      commands.push(
        { type: "add_block", block: { id, type: "markdown", source } },
        { type: "set_note_blocks", id: n.id, blocks },
      );
    }
    const emptyPeers = new Set(
      (row.emptyPeers ?? []).filter((id) => {
        const block = current.blocks.find((block) => block.id === id);
        return block?.type === "markdown" && emptyDraft(block.source);
      }),
    );
    if (emptyPeers.size)
      commands.push({
        type: "set_note_blocks",
        id: n.id,
        blocks: n.blocks.filter((id) => !emptyPeers.has(id)),
      });
    const now = performance.now();
    if (isolated || now - lastTextEdit.current > 1000) data.endGroup();
    lastTextEdit.current = now;
    data.edit(commands, `text:${id}`, [], { debounce: true });
    if (isolated) data.endGroup();
  }
  function focusTitleFromStart(id: string) {
    return rows[0]?.block.id === id && focusTitleEnd();
  }
  function focusTitleEnd() {
    const title = titleInput.current;
    if (!title) return false;
    title.focus();
    const end = title.value.length;
    title.setSelectionRange(end, end);
    title.scrollIntoView({ block: "nearest" });
    return true;
  }
  function moveAcrossBlocks(
    id: string | null,
    direction: BoundaryDirection,
  ): boolean {
    const pane = scrollPane.current;
    if (!pane || activeView.kind !== "document") return false;
    const step = direction === "next" ? 1 : -1;
    const origin = referenceDraft?.block.id === id ? referenceDraft.from : id;
    const index =
      origin === null ? -1 : rows.findIndex((r) => r.block.id === origin);
    if (id !== null && index < 0) return false;
    for (let i = index + step; i >= 0 && i < rows.length; i += step) {
      const row = rows[i];
      // Gaps before/between embeds are insertion affordances, not saved lines.
      // Keep the final input so one can type below the last block.
      if (row.draft && i < rows.length - 1) continue;
      const target = row.block.id;
      const section = pane.querySelector<HTMLElement>(
        `[data-writing-block="${CSS.escape(target)}"]`,
      );
      if (!section || section.closest(".section-hidden")) continue;
      const editor = editors.current.get(target);
      const editable = editor && !editor.isDestroyed;
      if (editable && enterEditor(editor.view, direction)) return true;
      // Left only crosses adjacent text. Never select or jump over an embed.
      if (direction === "left") return false;
      if (!editable && blockSelection.selectBlock(target)) {
        section.scrollIntoView({ block: "nearest" });
        return true;
      }
    }
    return direction !== "next" && focusTitleEnd();
  }
  function deleteEmptyRow(row: WritingRow, direction: "previous" | "next") {
    const current = data.current.current;
    const owner = current?.notes.find((n) => n.id === note?.id);
    const editor = editors.current.get(row.block.id);
    if (!current || !owner || !editor || editor.isDestroyed) return false;
    const index = rows.findIndex((r) => r.block.id === row.block.id);
    const adjacent =
      rows[index + (direction === "previous" ? -1 : 1)] ??
      rows[index + (direction === "previous" ? 1 : -1)];
    if (!adjacent) return false; // Keep the sole input of an empty document.
    if (!row.draft) {
      const stored = current.blocks.find((block) => block.id === row.block.id);
      if (
        stored?.type !== "markdown" ||
        isCollectionBlock(stored) ||
        !owner.blocks.includes(row.block.id)
      )
        return false;
      // Tiptap parses a standalone &nbsp; as an empty paragraph and
      // serializes it back to "". Keep the stale-source guard for real text.
      const source = stored.source.trim();
      const markdown = editor.getMarkdown().trim();
      if (
        source !== markdown &&
        !(editor.isEmpty && !markdown && /^(?:&nbsp;|\s)+$/.test(source))
      )
        return false;
    }
    const removed = new Set([
      row.block.id,
      ...(row.emptyPeers ?? []).filter((id) => {
        const peer = current.blocks.find((block) => block.id === id);
        return (
          peer?.type === "markdown" &&
          !isCollectionBlock(peer) &&
          emptyDraft(peer.source)
        );
      }),
    ]);
    const order = owner.blocks.filter((id) => !removed.has(id));
    const position = owner.blocks.indexOf(row.block.id);
    const after = row.draft
      ? (row.after ?? "")
      : (order[Math.max(0, position) - 1] ?? "");
    const key = `${owner.id}:${after}`;
    // A typed draft may now be a detached (or shared) block. Never write
    // through that ID when entering the newly opened gap again.
    const gapId = row.draft ? row.block.id : newCanvasId("text");
    drafts.current.set(key, gapId);
    setCollapsedGaps((previous) => new Set([...previous, gapId]));
    if (!row.draft) {
      data.endGroup();
      data.edit([{ type: "set_note_blocks", id: owner.id, blocks: order }]);
      data.endGroup();
    }
    if (direction === "previous" && focusTitleFromStart(row.block.id))
      return true;
    requestAnimationFrame(() => {
      const next = editors.current.get(adjacent.block.id);
      if (next && !next.isDestroyed)
        next.commands.focus(adjacent === rows[index - 1] ? "end" : "start");
      else blockSelection.selectBlock(adjacent.block.id);
    });
    return true;
  }

  function deleteNote(id: string) {
    const before = data.current.current;
    if (!before) return;
    const index = before.notes.findIndex((n) => n.id === id);
    if (index < 0) return;
    const result = data.edit([{ type: "delete_note", id }]);
    const [entry] = removedNoteTrees(before, result);
    const key = newCanvasId("deletion");
    setDeleted((items) => [
      ...items.filter((item) => item.id !== id),
      { key, id, title: entry.title || t("未命名文稿"), entry },
    ]);
    const active = readSelection();
    if (!canvas && active && !result.notes.some((n) => n.id === active)) {
      const next =
        result.notes.find((n) => n.id === before.notes[index].parentId) ??
        result.notes[Math.min(index, result.notes.length - 1)];
      setSelected(next?.id ?? "");
      location.hash = next
        ? `/notes?note=${encodeURIComponent(next.id)}`
        : "/notes";
    }
  }
  function restoreNote({ id, key, entry }: DeletionNotice) {
    try {
      if (!data.current.current?.notes.some((note) => note.id === id))
        data.edit([{ type: "restore_note", entry }]);
      dismissDeletion(key);
      choose(id);
    } catch (e) {
      notify((e as Error).message);
    }
  }
  function requestDelete(id: string) {
    if (noteSubtreeIds(data.current.current!.notes, id).size > 1)
      setDeletingNote(id);
    else attempt(() => deleteNote(id));
  }
  function moveNote(id: string, parentId: string | null, before?: string) {
    data.endGroup();
    data.edit([
      { type: "move_note", id, parentId, ...(before ? { before } : {}) },
    ]);
    setMovingNote(undefined);
    if (!canvas) choose(id);
  }
  function snapshots() {
    return new Map(
      [...editors.current].map(([id, editor]) => [id, textSnapshot(editor)]),
    );
  }
  function endDrag() {
    dragging.current = undefined;
    setDragActive(false);
    setDropMark(undefined);
  }
  function beginBlockDrag(row: WritingRow, pos?: number, end?: number) {
    data.endGroup();
    setDragActive(true);
    dragging.current = {
      id: row.block.id,
      pos,
      end,
      revision: data.current.current!.revision,
    };
  }
  function startDrag(
    event: DragEvent<HTMLButtonElement>,
    row: WritingRow,
    pos?: number,
    end?: number,
  ) {
    if (row.draft) {
      event.preventDefault();
      return;
    }
    beginBlockDrag(row, pos, end);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(
      "application/x-nomi-writing-block",
      row.block.id,
    );
    const element =
      pos === undefined
        ? event.currentTarget.closest(".writing-block")
        : editors.current.get(row.block.id)?.view.nodeDOM(pos);
    if (element instanceof HTMLElement)
      event.dataTransfer.setDragImage(element, 0, 0);
  }
  function pointForRow(
    row: WritingRow,
    pos?: number,
    after = true,
    replaceTo?: number,
    replaceText?: string,
  ): BlockPoint {
    if (row.draft)
      return row.after
        ? { id: row.after, after: true }
        : { id: note!.blocks[0], after: false };
    return { id: row.block.id, pos, after, replaceTo, replaceText };
  }
  function blockPastePoint(row: WritingRow, editor: Editor): BlockPoint {
    const { empty, $from, to } = editor.state.selection;
    // Cutting inside a paragraph at either edge leaves an empty paragraph.
    // Use the outer boundary, replacing only the current empty row.
    if (empty && $from.depth === 1 && $from.parent.type.name === "paragraph") {
      if (!$from.parent.content.size)
        return pointForRow(row, $from.before(), true, $from.after());
      if ($from.parentOffset === 0) return pointForRow(row, $from.before());
      if ($from.parentOffset === $from.parent.content.size)
        return pointForRow(row, $from.after());
    }
    return pointForRow(row, to);
  }
  function editAnnotation(id: string) {
    if (aiBusy) return;
    if (annotationEdit?.isNew && annotationEdit.id !== id)
      setAnnotations((items) =>
        items.filter((a) => a.id !== annotationEdit.id),
      );
    setAnnotationEdit({
      id,
      isNew: (annotationEdit?.id === id && annotationEdit.isNew) || false,
    });
  }
  function addAnnotation(item: AnchoredAnnotation) {
    if (aiBusy) return;
    const existing = annotations.find(
      (a) => a.rowId === item.rowId && a.quote === item.quote,
    );
    if (existing) {
      editAnnotation(existing.id);
      return;
    }
    if (
      annotations.length >= 8 ||
      annotations.reduce((n, a) => n + a.quote.length + 1000, 0) +
        item.quote.length +
        1000 >
        16000
    ) {
      notify(t("批注较多，请先发送这一组。"));
      return;
    }
    setAnnotations((items) => [
      ...items.filter(
        (a) => !(annotationEdit?.isNew && a.id === annotationEdit.id),
      ),
      item,
    ]);
    setAnnotationEdit({ id: item.id, isNew: true });
    item.editor?.commands.blur();
  }
  function openNoteAI(row: WritingRow, range?: NoteAIRange, fresh = false) {
    if (aiBusy && !fresh) {
      setAIOpen(true);
      return;
    }
    const current = data.current.current;
    const owner = current?.notes.find((n) => n.id === note?.id);
    const editor = editors.current.get(row.block.id);
    if (!current || !owner) return;
    setAIOpen(true);
    if (fresh) {
      setAnnotations([]);
      setAnnotationEdit(undefined);
    }
    if (!fresh && range && editor && range.from !== range.to) {
      addAnnotation({
        id: newCanvasId("annotation"),
        kind: "text",
        rowId: row.block.id,
        quote: editor.state.doc
          .textBetween(range.from, range.to, "\n")
          .slice(0, 4000),
        comment: "",
        editor,
        from: range.from,
        to: range.to,
      });
    } else if (!fresh && !range) {
      const raw =
        row.block.type === "markdown"
          ? row.block.source
          : JSON.stringify(row.block);
      addAnnotation({
        id: newCanvasId("annotation"),
        kind: "block",
        rowId: row.block.id,
        quote:
          raw.length > 8000 ? raw.slice(0, 7980) + "\n…（引用已截断）" : raw,
        comment: "",
      });
    }
    if (noteAI && !fresh) return;
    const point = pointForRow(row, range?.to);
    const source = current.blocks.find((b) => b.id === point.id);
    setAIPreview(undefined);
    setNoteAI({
      id: newCanvasId("generation"),
      noteId: owner.id,
      rowId: row.block.id,
      order: [...owner.blocks],
      context:
        editor && range
          ? noteAIContext(current, owner, row, editor, range)
          : {
              title: owner.title.slice(0, 256),
              selected: "",
              before: "",
              after: "",
            },
      cursor: editor && range ? { editor, position: range.to } : undefined,
      anchor: {
        noteId: owner.id,
        point,
        source: source?.type === "markdown" ? source.source : undefined,
        snapshot: editors.current.has(point.id)
          ? textSnapshot(editors.current.get(point.id)!)
          : undefined,
      },
    });
    endEditing();
  }
  function openSidebar(fresh = false) {
    if (noteAI && !fresh) {
      setAIOpen(true);
      return;
    }
    const row = rows.find((r) => r.block.id === activeText) ?? rows.at(-1);
    if (!row) return;
    const editor = editors.current.get(row.block.id);
    const pos = editor?.state.selection.to ?? 0;
    openNoteAI(row, { from: pos, to: pos }, fresh);
  }
  function cancelAnnotationEdit() {
    if (annotationEdit?.isNew)
      setAnnotations((items) =>
        items.filter((a) => a.id !== annotationEdit.id),
      );
    setAnnotationEdit(undefined);
  }
  function updateAnnotations(items: NoteAnnotation[]) {
    setAnnotationEdit(undefined);
    setAnnotations((previous) =>
      items.map((item) => ({
        ...previous.find((a) => a.id === item.id)!,
        ...item,
      })),
    );
  }
  function insertBeside(
    row: WritingRow,
    kind: InsertKind,
    pos?: number,
    replaceTo?: number,
    replaceText?: string,
  ) {
    if (!note) return;
    const point = pointForRow(row, pos, true, replaceTo, replaceText);
    const source = doc?.blocks.find((b) => b.id === point.id);
    insertion.current = {
      noteId: note.id,
      point,
      source: source?.type === "markdown" ? source.source : undefined,
      snapshot: editors.current.has(point.id)
        ? textSnapshot(editors.current.get(point.id)!)
        : undefined,
    };
    if (kind === "collection") {
      insertContent(note.id, {
        id: newCanvasId("collection"),
        type: "markdown",
        source: "",
        collection: defaultCollection("table"),
        records: emptyRecords(),
      });
      return;
    }
    if (kind === "note-reference") {
      setReferenceQuery("");
      setReferenceOpen(true);
      return;
    }
    if (kind === "canvas") {
      const block: CanvasBlock = {
        id: newCanvasId("canvas"),
        type: "canvas",
        scene: emptyCanvasScene(newCanvasId("scene")),
      };
      insertContent(note.id, block);
      setCanvasToOpen(block.id);
      return;
    }
    if (kind === "asset") {
      assetInput.current?.click();
      return;
    }
    if (kind === "formula") {
      setFormula("");
      return;
    }
    if (kind === "experiment") {
      setExperimentOpen(true);
      return;
    }
    const editor = editors.current.values().next().value as Editor | undefined;
    const block: CanvasBlock = {
      id: newCanvasId("text"),
      type: "markdown",
      source:
        editor?.markdown?.serialize({
          type: "doc",
          content: [insertionNode(kind)],
        }) ??
        {
          paragraph: "",
          heading1: "# ",
          heading2: "## ",
          heading3: "### ",
          heading4: "#### ",
          heading5: "##### ",
          heading6: "###### ",
          bulletList: "- ",
          orderedList: "1. ",
          taskList: "- [ ] ",
          blockquote: "> ",
          codeBlock: "```\n\n```",
          horizontalRule: "---",
          table: "|  |  |\n| --- | --- |\n|  |  |\n|  |  |",
        }[kind],
    };
    insertContent(note.id, block);
    setActiveText(block.id);
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(
          `[data-writing-block="${block.id}"] .tiptap`,
        )
        ?.focus(),
    );
  }
  function performMove(
    source: BlockDrag,
    target: BlockPoint,
    layout: CanvasCommand[] = [],
  ) {
    if (!note) return;
    const current = data.current.current!;
    const currentNote = current.notes.find((n) => n.id === note.id);
    if (!currentNote) return;
    const commands = moveBlock(
      current,
      currentNote,
      source,
      target,
      snapshots(),
    );
    if (commands.length) {
      data.endGroup();
      data.edit([...commands, ...layout]);
    }
  }
  function moveBeside(
    row: WritingRow,
    direction: -1 | 1,
    pos?: number,
    end?: number,
  ) {
    if (row.draft || !note) return;
    const editor = editors.current.get(row.block.id);
    if (editor && pos !== undefined && end !== undefined) {
      const nodes = nodePositions(editor),
        index = nodes.findIndex((n) => n.pos === pos),
        neighbor = nodes[index + direction];
      if (neighbor) {
        performMove(
          {
            id: row.block.id,
            pos,
            end,
            revision: data.current.current!.revision,
          },
          {
            id: row.block.id,
            pos: direction < 0 ? neighbor.pos : neighbor.end,
          },
        );
        return;
      }
    }
    const index = note.blocks.indexOf(row.block.id),
      id = note.blocks[index + direction];
    if (id) {
      // A Markdown record may contain many visible blocks. Cross only its edge
      // node, using the same boundaries as the per-block handles in the editor.
      const neighborEditor = editors.current.get(id),
        nodes = neighborEditor ? nodePositions(neighborEditor) : [],
        neighbor = direction < 0 ? nodes.at(-1) : nodes[0];
      performMove(
        {
          id: row.block.id,
          pos,
          end,
          revision: data.current.current!.revision,
        },
        neighbor
          ? { id, pos: direction < 0 ? neighbor.pos : neighbor.end }
          : { id, after: direction > 0 },
      );
    }
  }

  function fileDrag(event: DragEvent<HTMLElement>) {
    if (
      !note ||
      fullPage ||
      dragging.current ||
      (event.target as Element).closest(".embedded-canvas-modal, [role=dialog]")
    )
      return;
    const drop = event.type === "drop";
    const external = externalDrop(event.dataTransfer, drop);
    if (drop) setDropMark(undefined);
    if (!external || (external.web && !event.isTrusted)) return;
    const edgeOnly = !!(event.target as Element).closest(
      ".canvas-interactive, .embedded-canvas-block",
    );
    const handled = blockDropAt(event, drop, { ...external, edgeOnly });
    if ((edgeOnly || external.web) && !handled) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
  }
  function dragOver(event: DragEvent<HTMLElement>, drop = false) {
    const source = dragging.current;
    if (
      !source ||
      !event.dataTransfer.types.includes("application/x-nomi-writing-block")
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    blockDropAt(event, drop);
    if (drop) endDrag();
  }
  function blockDropAt(
    event: Pick<PointerEvent, "clientX" | "clientY">,
    drop: boolean,
    external?: NonNullable<ReturnType<typeof externalDrop>> & { edgeOnly: boolean },
  ) {
    const source = dragging.current;
    const scroll = scrollPane.current;
    if ((!source && !external) || !scroll) return;
    const bounds = scroll.getBoundingClientRect();
    // Pointer capture continues outside the pane. Native dragover is already scoped to it.
    if (
      event instanceof PointerEvent &&
      (event.clientX < bounds.left ||
        event.clientX > bounds.right ||
        event.clientY < bounds.top ||
        event.clientY > bounds.bottom)
    ) {
      setDropMark(undefined);
      return;
    }
    // Resolve the closest block across the full writing pane, including its
    // margins and gaps. The marker and the drop use exactly the same target.
    const hit = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>("[data-writing-block]");
    let section = hit && scroll.contains(hit) ? hit : undefined;
    if (!section) {
      let nearest = Infinity;
      for (const candidate of scroll.querySelectorAll<HTMLElement>(
        "[data-writing-block]",
      )) {
        if (candidate.closest(".section-hidden")) continue;
        const box = candidate.getBoundingClientRect();
        const distance = Math.hypot(
          Math.max(box.top - event.clientY, event.clientY - box.bottom, 0),
          Math.max(box.left - event.clientX, event.clientX - box.right, 0),
        );
        if (distance < nearest) {
          section = candidate;
          nearest = distance;
        }
      }
    }
    const row = rows.find(
      (row) => row.block.id === section?.dataset.writingBlock,
    );
    if (!row || !section || (row.imageLine && row.block.id === source?.id)) {
      setDropMark(undefined);
      return;
    }
    const rect = section.getBoundingClientRect();
    const editor = editors.current.get(row.block.id);
    const boundary = editor ? dropPosition(editor, event.clientY) : undefined;
    const origin = rows.find((r) => r.block.id === source?.id);
    const imageSource = origin?.imageLine;
    const incoming = external?.images ?? 0;
    const draggingImage = !!imageSource || incoming > 0;
    const listDrop =
      (imageSource || external?.listCandidate) &&
      editor && boundary?.precedingItem && !row.columns && !row.draft
        ? listImageDrop(editor, boundary.precedingItem, event.clientX)
        : undefined;
    const nested = listDrop?.inside ? listDrop : undefined;
    // A link drag can advertise the same types as an image until release.
    // Only offer this extra preview over a list, preserving normal text drops.
    if (external?.web && !listDrop) {
      setDropMark(undefined);
      return false;
    }
    const photos =
      row.imageLine && !row.columns && !("imageListItem" in row.block && row.block.imageListItem)
        ? rows.filter((r) => r.imageLine === row.imageLine)
        : [];
    // Keep the existing image-only line layout and divider resizing.
    const photoLine = photos.length > 0 && draggingImage && !origin?.columns;
    const peers = photos.filter((r) => r.block.id !== source?.id);
    const photo = photoLine
      ? section.querySelector(".asset-image-open")?.getBoundingClientRect()
      : undefined;
    const unit =
      editor && !row.columns && !row.draft
        ? nodePositions(editor)
            .reverse()
            .find((n) => {
              const box = n.element.getBoundingClientRect();
              return event.clientY >= box.top && event.clientY <= box.bottom;
            })
        : undefined;
    // A compact card or an inline link can end well before the prose edge.
    const card =
      !editor && !row.columns
        ? section.querySelector(".attachment")?.getBoundingClientRect()
        : undefined;
    const box =
      photo ??
      unit?.element.getBoundingClientRect() ??
      (card && event.clientX <= card.right + 12 ? card : rect);
    const edge = photo ? box.width * 0.32 : Math.min(66, box.width * 0.22);
    const inset = photo ? 0 : Math.min(10, box.height * 0.18);
    const canJoin =
      !listDrop &&
      (source || incoming > 0) &&
      !row.draft &&
      (!editor || unit || row.columns) &&
      (source?.id !== row.block.id ||
        (unit && source.pos !== undefined && source.pos !== unit.pos)) &&
      (!photoLine || (photo && peers.length + (incoming || 1) <= 10)) &&
      event.clientY > box.top + inset &&
      event.clientY < box.bottom - inset &&
      event.clientX >= box.left - (photo ? 24 : 12) &&
      event.clientX <= box.right + (photo ? 24 : 12);
    const side =
      canJoin && event.clientX < box.left + edge
        ? "left"
        : canJoin && event.clientX > box.right - edge
          ? "right"
          : undefined;
    if (external?.edgeOnly && !side) {
      setDropMark(undefined);
      return false;
    }
    const after = side
      ? side === "right"
      : event.clientY > (rect.top + rect.bottom) / 2;
    // A horizontal marker belongs to the whole photo row, even over a middle tile.
    const acrossPhotos = !side && photoLine && peers.length > 0;
    const blockTarget = pointForRow(row, boundary?.pos, after);
    let target = blockTarget;
    if (nested) {
      target = { id: row.block.id, after: true, listItem: nested.item };
    } else if (side && !photoLine) {
      target = {
        id: row.block.id,
        after,
        pos: unit?.pos,
        column: {
          end: unit?.end,
          peers: photos.length ? photos.map((r) => r.block.id) : undefined,
        },
      };
    } else if (acrossPhotos) {
      target = { id: (after ? peers.at(-1)! : peers[0]).block.id, after };
    } else if (
      !side && row.columns && (source || incoming > 0) && source?.id !== row.block.id
    ) {
      const group = row.columns.filter((id) => id !== source?.id);
      target = { id: after ? group.at(-1)! : group[0], after };
    }
    if (drop) {
      if (external && note) {
        const files = external.src ? droppedWebImage(external.src) : external.files;
        void attach(files, {
          noteId: note.id,
          point: target,
          fileFallback: nested && !incoming ? blockTarget : undefined,
          dropRevision:
            side || nested ? data.current.current?.revision : undefined,
          photoPeers:
            side && photoLine ? peers.map((r) => r.block.id) : undefined,
          source:
            target.id === row.block.id &&
            row.block.type === "markdown" &&
            !row.draft
              ? row.block.source
              : undefined,
        });
        return true;
      }
      if (!source) return;
      const layout: CanvasCommand[] = [];
      // Only a sideways reorder within the same row keeps the original shares.
      const remaining = origin?.imageLine && !(side && imageSource === row.imageLine)
        ? remainingImageWidths(rows, new Set([source.id]))
        : [];
      for (const size of remaining)
        layout.push({ type: "set_image_width", ...size });
      if (photoLine && side && imageSource !== row.imageLine) {
        const width = Math.floor(100 / (peers.length + 1));
        for (const id of [source.id, ...peers.map((r) => r.block.id)]) {
          layout.push({ type: "set_image_width", id, width });
        }
      } else if (!side && !nested && origin?.imageLine) {
        // At the start/end of a note the empty insertion slot can be
        // anchored to the very image being dragged. Anchor to a survivor.
        if (row.draft && target.id === source.id && remaining.length) {
          target = {
            id: (target.after ? remaining.at(-1)! : remaining[0]).id,
            after: target.after,
          };
        }
        if (remaining.length || row.imageLine) {
          layout.push({ type: "set_image_width", id: source.id, width: null });
        }
      }
      attempt(() => performMove(source, target, layout));
    } else {
      const lineRect = acrossPhotos
        ? section.closest(".writing-image-line")?.getBoundingClientRect()
        : undefined;
      const mark = {
        side,
        id: row.block.id,
        list: nested ? {top:nested.top - rect.top,edge:nested.edge - rect.left} : undefined,
        width: lineRect?.width,
        left: lineRect ? lineRect.left - rect.left : nested ? nested.left - rect.left : side
          ? (side === "left" ? box.left - 7 : box.right + 5) - rect.left
          : undefined,
        height: side ? box.height : undefined,
        top: nested ? nested.bottom - rect.top : side
          ? box.top - rect.top
          : boundary && (!row.columns || source?.id === row.block.id)
            ? boundary.top - rect.top
            : after
              ? rect.height
              : 0,
      } as const;
      setDropMark((old) =>
        old?.id === mark.id &&
        old.side === mark.side &&
        old.list?.top === mark.list?.top && old.list?.edge === mark.list?.edge &&
        old.top === mark.top &&
        old.left === mark.left &&
        old.width === mark.width &&
        old.height === mark.height
          ? old
          : mark,
      );
      const previous = scroll.scrollTop;
      if (event.clientY < bounds.top + 48) scroll.scrollTop -= 18;
      else if (event.clientY > bounds.bottom - 48) scroll.scrollTop += 18;
      return external ? true : scroll.scrollTop !== previous;
    }
  }
  async function importProgram(file: File) {
    const target = note?.id,
      anchor = insertion.current;
    if (!target) return;
    try {
      if (file.size > 262144) throw Error(t("交互定义不能超过 256 KB。"));
      const program = parseInteractiveProgram(await file.text());
      insertContent(
        target,
        {
          id: newCanvasId("interactive"),
          type: "interactive",
          program,
        },
        [],
        anchor,
      );
      setExperimentOpen(false);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function attach(
    files: File[] | Promise<File[]>,
    anchor = insertion.current,
    pasteEditor?: Editor,
  ) {
    const caret = pasteEditor?.state.selection;
    const target = note?.id;
    if (!target) return;
    try {
      if (!Array.isArray(files)) files = await files;
      if (!files.length) return;
      const writes: CanvasAssetWrite[] = [];
      const blocks: CanvasBlock[] = [];
      for (const file of files) {
        const detected = await canvasImageMime(file);
        const mime = detected ?? (file.type || "application/octet-stream");
        const blob = new Blob([file], { type: mime });
        const asset = {
          id: newCanvasId("asset"),
          name: file.name,
          mime,
          bytes: blob.size,
          sha256: await canvasAssetDigest(blob),
        };
        writes.push({ asset, blob });
        blocks.push({
          id: newCanvasId("attachment"),
          type: isRasterMime(mime) || isHeifMime(detected) ? "image" : "file",
          asset: asset.id,
        });
      }
      const layout: CanvasCommand[] = [];
      if (anchor?.fileFallback && blocks.some((block, i) =>
        block.type !== "image" && !isSvgAsset(writes[i].asset)
      )) {
        anchor = { ...anchor, point: anchor.fileFallback };
      }
      if (anchor?.point.listItem) {
        // Each list image gets its own slot, even when files arrive together.
        const { id, listItem } = anchor.point;
        for (const block of blocks) {
          if ("asset" in block)
            block.imageListItem = { block: id, item: listItem };
        }
      } else if (anchor?.photoPeers) {
        const width = Math.floor(100 / (anchor.photoPeers.length + blocks.length));
        for (const id of anchor.photoPeers)
          layout.push({ type: "set_image_width", id, width });
        for (const block of blocks)
          if ("asset" in block) block.imageWidth = width;
      } else if (!anchor?.point.column) {
        // Ordinary batches keep the four-up layout.
        for (let i = 0; i < blocks.length;) {
          let count = 0;
          while (
            count < 4 &&
            i + count < blocks.length &&
            (blocks[i + count].type === "image" ||
              isSvgAsset(writes[i + count].asset))
          )
            count++;
          if (count > 1)
            for (const block of blocks.slice(i, i + count)) {
              if ("asset" in block) block.imageWidth = Math.floor(100 / count);
            }
          i += Math.max(1, count);
        }
      }
      const origin =
        pasteEditor &&
        !pasteEditor.isDestroyed &&
        pasteEditor.view.hasFocus() &&
        caret?.eq(pasteEditor.state.selection)
          ? pasteEditor.view.dom
          : undefined;
      insertContent(target, blocks[0], writes, anchor, layout, blocks.slice(1));
      if (origin) pasteFocus.current = { origin, last: blocks.at(-1)!.id };
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const rows = useMemo(
    () =>
      doc && note
        ? writingRows(doc, note, (after) => {
            const key = `${note.id}:${after}`;
            if (!drafts.current.has(key))
              drafts.current.set(key, newCanvasId("text"));
            return drafts.current.get(key)!;
          })
        : [],
    [doc?.blocks, doc?.assets, note?.id, note?.blocks, note?.columnRows],
  );
  // A focused draft stays attached to the preceding image. Move the
  // caret after the paste once React has mounted the new text boundary.
  useEffect(() => {
    const pending = pasteFocus.current;
    if (!pending) return;
    pasteFocus.current = null;
    const { origin, last } = pending;
    if (
      document.activeElement !== origin &&
      (origin.isConnected || document.activeElement !== document.body)
    )
      return;
    const index = rows.findIndex((row) => row.block.id === last);
    const next = index < 0 ? undefined : rows[index + 1];
    if (!next) return;
    const editor = editors.current.get(next.block.id);
    if (editor && !editor.isDestroyed) {
      editor.commands.focus("start", { scrollIntoView: false });
    } else if (next.draft) {
      scrollPane.current
        ?.querySelector<HTMLElement>(
          `[data-writing-block="${CSS.escape(next.block.id)}"] [data-draft-placeholder]`,
        )
        ?.focus({ preventScroll: true });
    }
  }, [rows]);
  const pageView = useNotePageView(note, rows, scrollPane, profile, documentId);
  const activeView = pageView.current;
  const fullPage = activeView.kind === "collection";
  const pageCanvas = activeView.kind === "canvas" && activeView.block;
  const blockSelection = useBlockSelection({
    onBoundary: moveAcrossBlocks,
    rows,
    pane: scrollPane,
    editors,
    document: doc,
    note: activeView.kind === "document" ? note : undefined,
    edit: (commands) => {
      data.endGroup();
      data.edit(commands);
    },
    onError: setError,
  });
  if (canvas && data.loadError) return canvas;
  if (data.loadError)
    return (
      <div role="alert" className="writing-error">
        {t("暂时无法打开文稿")}
        <button type="button" onClick={() => location.reload()}>
          {t("重新读取")}
        </button>
      </div>
    );
  if (!doc) return canvas ?? <NotesLoading profile={profile} />;
  function switchView(target: string) {
    endEditing();
    setAIOpen(false);
    setDropMark(undefined);
    insertion.current = undefined;
    pageView.choose(target);
  }
  const renderCollection = (block?: {
    id: string;
    collection: CollectionSettings;
    records?: CollectionRecords;
  }) =>
    note && (
      <NoteCollection
        key={block?.id ?? note.id}
        block={block}
        doc={doc}
        parent={note}
        profile={profile}
        repository={data.repository}
        onChoose={choose}
        full={fullPage}
        onIndex={() => switchView(fullPage ? "" : (block?.id ?? "children"))}
        endEditing={endEditing}
        edit={(commands, group) =>
          attempt(() => data.edit(commands, group, [], { debounce: !!group }))
        }
        onCreate={(properties: NoteProperty[]) =>
          attempt(() => createNote(note.id, properties))
        }
      />
    );
  const tail = rows.at(-1)?.block;
  const editableTail =
    tail?.type === "markdown" && !needsSourceEditor(tail.source);
  const saveState = data.checkFailed
    ? "unverified"
    : data.saveError
      ? "error"
      : data.saving
        ? "saving"
        : data.dirty
          ? "pending"
          : "saved";
  const saveDescription = data.checkFailed
    ? t("暂时无法检查本机更改")
    : data.saveError
      ? t("保存失败")
      : data.saving
        ? t("正在保存…")
        : data.dirty
          ? t("编辑中，停笔后自动保存")
          : t("已保存到本机");
  const trashTarget = deletingNote
    ? doc.notes.find((n) => n.id === deletingNote)
    : undefined;
  const subnoteCount = trashTarget
    ? noteSubtreeIds(doc.notes, trashTarget.id).size - 1
    : 0;
  const referenceMatches = referenceOpen
    ? doc.notes.filter(
        (n) =>
          n.id !== note?.id &&
          n.title
            .toLocaleLowerCase()
            .includes(referenceQuery.toLocaleLowerCase()),
      )
    : [];
  const experiments = experimentOpen
    ? doc.blocks.filter(
        (b) => b.type === "interactive" && !note?.blocks.includes(b.id),
      )
    : [];
  const changeIcon: ChangeNoteIcon = (id, icon, upload) =>
    data.edit(
      [
        {
          type: "set_note_icon",
          id,
          icon,
          ...(upload ? { asset: upload.asset } : {}),
        },
      ],
      undefined,
      upload ? [upload] : [],
    );
  const addNote = (parentId?: string) => attempt(() => createNote(parentId));
  const propertyKey = (id: string) => `${doc.id}:${id}`;
  const actionsFor = (id: string): NoteActions => ({
    onCreate: () => addNote(id),
    onMove: () => setMovingNote(id),
    onDelete: () => requestDelete(id),
    onReveal: documentDirectoryAvailable()
      ? (children) => {
          void documentRequest("reveal-note", {
            profile,
            documentId: doc.id,
            id,
            children,
          }).catch((e) => notify(e.message));
        }
      : undefined,
    showProperties: !hiddenProperties.has(propertyKey(id)),
    onShowProperties: (visible) =>
      setHiddenProperties((current) => {
        const next = new Set(current);
        if (visible) next.delete(propertyKey(id));
        else next.add(propertyKey(id));
        return next;
      }),
  });
  const headingIcon = note && (
    <NoteIconPicker
      note={note}
      repository={data.repository}
      onChange={changeIcon}
      variant="heading"
      headingTrigger={headingIconTrigger}
    />
  );
  const writing =
    canvas || pageCanvas ? null : (
      <>
        <DocumentNotice className="notes-notice" data={data} />
        <div
          className="notes-writing-area"
          onPasteCapture={(event) => {
            const target = event.target as HTMLElement;
            if (
              !note ||
              !target.isContentEditable ||
              target.closest("pre,.canvas-interactive,[role=dialog]")
            )
              return;
            const copiedBlocks = event.clipboardData.getData(BLOCK_CLIPBOARD);
            if (copiedBlocks) {
              const id = target.closest<HTMLElement>("[data-writing-block]")
                ?.dataset.writingBlock;
              const row = rows.find((r) => r.block.id === id);
              const editor = id ? editors.current.get(id) : undefined;
              if (!row || !editor) return;
              event.preventDefault();
              event.stopPropagation();
              attempt(() => {
                const blocks = decodeSelected(
                  copiedBlocks,
                  data.current.current!,
                );
                if (!blocks.length) return;
                insertContent(
                  note.id,
                  blocks[0],
                  [],
                  {
                    noteId: note.id,
                    point: blockPastePoint(row, editor),
                    snapshot: textSnapshot(editor),
                  },
                  [],
                  blocks.slice(1),
                );
              });
              return;
            }
            const pasted = event.clipboardData.getData("text/plain").trim();
            if (!event.clipboardData.files.length && standaloneLink(pasted)) {
              const id = target.closest<HTMLElement>("[data-writing-block]")
                ?.dataset.writingBlock;
              const row = rows.find((r) => r.block.id === id);
              const editor = id ? editors.current.get(id) : undefined;
              const selection = editor?.state.selection;
              if (
                editor &&
                row &&
                selection?.empty &&
                selection.$from.depth === 1 &&
                selection.$from.parent.type.name === "paragraph" &&
                !selection.$from.parent.content.size
              ) {
                event.preventDefault();
                event.stopPropagation();
                attempt(() => {
                  const whole = editor.state.doc.childCount === 1;
                  const linkId = whole ? row.block.id : newCanvasId("text");
                  setFocusedRow(undefined);
                  if (whole) writeText(row, pasted, true);
                  else
                    insertContent(
                      note.id,
                      { id: linkId, type: "markdown", source: pasted },
                      [],
                      {
                        noteId: note.id,
                        point: blockPastePoint(row, editor),
                        snapshot: textSnapshot(editor),
                      },
                    );
                  // Reveal the view choices immediately, without opening a URL.
                  requestAnimationFrame(() =>
                    scrollPane.current
                      ?.querySelector<HTMLElement>(
                        `[data-writing-block="${CSS.escape(linkId)}"] .pv-link a[title]`,
                      )
                      ?.focus({ preventScroll: true }),
                  );
                });
                return;
              }
            }
            const files = Array.from(event.clipboardData.files);
            if (
              files.length &&
              files.every((f) => f.type.startsWith("image/"))
            ) {
              const id = target.closest<HTMLElement>("[data-writing-block]")
                ?.dataset.writingBlock;
              const row = rows.find((r) => r.block.id === id);
              const editor = id ? editors.current.get(id) : undefined;
              if (!row || !editor) return;
              event.preventDefault();
              event.stopPropagation();
              const { empty, to } = editor.state.selection;
              void attach(
                files,
                {
                  noteId: note.id,
                  point: { ...pointForRow(row, to), imageCaret: empty },
                  snapshot: textSnapshot(editor),
                  source:
                    row.block.type === "markdown" && !row.draft
                      ? row.block.source
                      : undefined,
                },
                editor,
              );
              return;
            }
            const text = event.clipboardData.getData("text/plain");
            let program;
            try {
              program = readInteractiveClipboard(
                text,
                event.clipboardData.getData("text/html"),
              );
            } catch (error) {
              event.preventDefault();
              event.stopPropagation();
              notify(interactiveErrorMessage(error));
              return;
            }
            if (!program) return;
            const id = target.closest<HTMLElement>("[data-writing-block]")
              ?.dataset.writingBlock;
            const row = rows.find((r) => r.block.id === id);
            const editor = id ? editors.current.get(id) : undefined;
            if (!row || !editor) return;
            event.preventDefault();
            event.stopPropagation();
            attempt(() =>
              insertContent(
                note.id,
                {
                  id: newCanvasId("interactive"),
                  type: "interactive",
                  program,
                },
                [],
                {
                  noteId: note.id,
                  point: pointForRow(row, editor.state.selection.to),
                  snapshot: textSnapshot(editor),
                },
              ),
            );
          }}
          onPointerDownCapture={() => setWritingInput(false)}
          onPointerMove={(event) => {
            if (event.pointerType === "touch" || event.buttons) return;
            const previous = writingPointer.current;
            writingPointer.current = { x: event.clientX, y: event.clientY };
            if (
              !previous ||
              previous.x !== event.clientX ||
              previous.y !== event.clientY
            )
              setWritingInput(false);
          }}
        >
          <div
            onInputCapture={(event) => {
              const target = event.target as HTMLElement;
              if (
                target.isContentEditable ||
                target.matches("textarea,input:not([type='checkbox'])")
              )
                setWritingInput(true);
            }}
            onCompositionStartCapture={() => setWritingInput(true)}
            onKeyDownCapture={(event) => {
              const target = event.target as HTMLElement;
              if (
                (target.isContentEditable ||
                  target.matches("textarea,input:not([type='checkbox'])")) &&
                !event.metaKey &&
                !event.ctrlKey &&
                (event.key.length === 1 ||
                  ["Backspace", "Delete", "Enter"].includes(event.key))
              )
                setWritingInput(true);
            }}
            ref={scrollPane}
            className="notes-scroll"
            tabIndex={-1}
            onScroll={({ currentTarget: pane }) => {
              // Release the space reserved by a fold as it leaves the viewport.
              const article = pane.firstElementChild;
              if (!(article instanceof HTMLElement)) return;
              clearBlockMotion(article);
              const offset = article.style.getPropertyValue("--fold-offset");
              if (!offset || pane.scrollTop >= parseFloat(offset)) return;
              if (pane.scrollTop <= 0)
                article.style.removeProperty("--fold-offset");
              else
                article.style.setProperty(
                  "--fold-offset",
                  `${pane.scrollTop}px`,
                );
            }}
            data-editable-tail={(!fullPage && editableTail) || undefined}
            onMouseDown={(event) => {
              if (
                event.button !== 0 ||
                event.shiftKey ||
                event.defaultPrevented ||
                dragging.current
              )
                return;
              const target = event.target as HTMLElement;
              if (
                target !== event.currentTarget &&
                !target.matches(".writing-article")
              )
                return;
              const editor = editors.current.get(tail?.id ?? "");
              if (!editor || editor.isDestroyed) return;
              if (
                !editor.view.composing &&
                event.clientY >= editor.view.dom.getBoundingClientRect().bottom
              ) {
                startTextDrag(editor, event);
                return;
              }
              event.preventDefault();
              editor.commands.focus("end", { scrollIntoView: false });
            }}
            data-writing-dragging={dragActive || undefined}
            onDragEnterCapture={fileDrag}
            onDragOverCapture={fileDrag}
            onDropCapture={fileDrag}
            onDragOver={(event) => dragOver(event)}
            onDrop={(event) => dragOver(event, true)}
            onDragLeave={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              if (
                event.clientX <= rect.left ||
                event.clientX >= rect.right ||
                event.clientY <= rect.top ||
                event.clientY >= rect.bottom
              )
                setDropMark(undefined);
            }}
          >
            {note ? (
              <article
                className="writing-article"
                ref={mountArticle}
                onPointerLeave={(event) => clearBlockMotion(event.currentTarget)}
                onPointerDownCapture={(event) =>
                  clearBlockMotion(event.currentTarget)
                }
                onPointerOverCapture={(event) => {
                  const target = event.target as HTMLElement;
                  if (target.closest(".writing-block-gutter,.writing-fold"))
                    settleBlockMotion(event.currentTarget);
                  else if (target.closest(".writing-heading"))
                    clearBlockMotion(event.currentTarget);
                }}
                style={{ display: "none" }}
                key={note.id}
                data-search-note={note.id}
                data-index-page={fullPage || undefined}
              >
                <header className="writing-heading" data-has-icon={!!note.icon}>
                  {note.icon && headingIcon}
                  <WritingTitle
                    ref={titleInput}
                    value={note.title}
                    onBlur={endEditing}
                    onKeyDown={(event) => {
                      const title = event.currentTarget;
                      const forwardDelete =
                        event.key === "Delete" &&
                        title.selectionEnd === title.value.length &&
                        !event.nativeEvent.isComposing &&
                        !event.metaKey &&
                        !event.ctrlKey &&
                        !event.altKey &&
                        !event.shiftKey;
                      if (
                        title.selectionStart === title.selectionEnd &&
                        (verticalDirection(event.nativeEvent) === "next" ||
                          forwardDelete) &&
                        moveAcrossBlocks(null, "next")
                      ) {
                        event.preventDefault();
                        return;
                      }
                      if (
                        event.key !== "Enter" ||
                        event.nativeEvent.isComposing
                      )
                        return;
                      const first = rows.find((row) =>
                        editors.current.has(row.block.id),
                      );
                      const editor =
                        first && editors.current.get(first.block.id);
                      if (!editor || editor.isDestroyed) return;
                      event.preventDefault();
                      editor.commands.focus("start");
                    }}
                    onCommit={(title) => {
                      // Chromium can deliver a final input after compositionend.
                      const current = data.current.current?.notes.find(
                        (n) => n.id === note.id,
                      );
                      if (!current || current.title === title) return;
                      attempt(() =>
                        data.edit(
                          [{ type: "rename_note", id: note.id, title }],
                          `title:${note.id}`,
                          [],
                          { debounce: true },
                        ),
                      );
                    }}
                  />
                  <NoteProperties
                    showProperties={!hiddenProperties.has(propertyKey(note.id))}
                    note={note}
                    doc={doc}
                    addIcon={!note.icon && headingIcon}
                    endEditing={endEditing}
                    edit={(commands, group) =>
                      attempt(() =>
                        data.edit(commands, group, [], { debounce: !!group }),
                      )
                    }
                  />
                </header>
                {renderWritingRows(fullPage ? [] : rows, (row, line) => {
                  // Keep the reference row's spacing while it hosts a temporary editor.
                  const editingReference = row.block.id === referenceDraft?.from;
                  if (editingReference)
                    row = { ...row, block: referenceDraft.block };
                  const block = row.block,
                    id = block.id;
                  const collection = isCollectionBlock(block);
                  const link =
                    block.type === "markdown" &&
                    !collection &&
                    focusedRow !== id
                      ? standaloneLink(block.source)
                      : undefined;
                  const kind = link
                    ? "link"
                    : collection
                      ? "collection"
                      : block.type;
                  // Enter in the title reveals the insertion point above a
                  // leading embed. An empty note always has a visible input.
                  const collapsedGap =
                    row.draft &&
                    rows.length > 1 &&
                    (row === rows[0] || collapsedGaps.has(id));
                  const sourceOnly =
                    !collection &&
                    block.type === "markdown" &&
                    needsSourceEditor(block.source);
                  return (
                    <section
                      className={`writing-block writing-block-${editingReference ? "note-reference" : kind}`}
                      data-writing-block={id}
                      onPointerEnter={
                        kind !== "markdown" || sourceOnly
                          ? (event) => {
                              if (
                                !event.buttons &&
                                event.pointerType === "mouse"
                              )
                                followBlock(event.currentTarget);
                            }
                          : undefined
                      }
                      onMouseDown={
                        block.type === "note-reference"
                          ? (event) => {
                              // Clicking beside a link places a caret. Only the first actual
                              // edit turns this standalone reference into a text paragraph.
                              if (
                                event.button !== 0 ||
                                event.target !== event.currentTarget
                              )
                                return;
                              const link =
                                event.currentTarget.querySelector<HTMLElement>(
                                  '.note-reference[data-view="Inline"]',
                                );
                              if (!link) return;
                              event.preventDefault();
                              const start =
                                event.clientX <
                                link.getBoundingClientRect().left;
                              const textId = newCanvasId("text");
                              setReferenceDraft({
                                from: id,
                                caret: start ? 1 : 2,
                                block: {
                                  type: "markdown",
                                  id: textId,
                                  source: referenceMarkdown(block),
                                },
                              });
                            }
                          : undefined
                      }
                      onPointerDownCapture={
                        row.imageLine
                          ? (event) =>
                              imageDrag(event, {
                                start: () => beginBlockDrag(row),
                                move: blockDropAt,
                                end: endDrag,
                              })
                          : undefined
                      }
                      style={
                        "imageWidth" in block
                          ? imageStyle(block.imageWidth)
                          : undefined
                      }
                      data-ai-annotated={
                        annotations.some(
                          (a) => a.rowId === id && a.kind === "block",
                        ) || undefined
                      }
                      data-writing-draft={row.draft || undefined}
                      data-collapsed-gap={collapsedGap || undefined}
                      tabIndex={-1}
                      key={id}
                    >
                      {line && row !== line.at(-1) && (
                        <ImageResizeHandles divider save={resizeImages} />
                      )}
                      {annotations
                        .filter((a) => a.rowId === id)
                        .map((a) =>
                          a.editor ? (
                            <NoteAnnotationHighlight
                              key={a.id}
                              annotation={a}
                              number={annotations.indexOf(a) + 1}
                              onOpen={() => editAnnotation(a.id)}
                            />
                          ) : (
                            <button
                              type="button"
                              key={a.id}
                              data-annotation-id={a.id}
                              aria-label={t(
                                "打开批注 {0}",
                                annotations.indexOf(a) + 1,
                              )}
                              onClick={() => editAnnotation(a.id)}
                              className="note-annotation-badge block-badge"
                            >
                              {annotations.indexOf(a) + 1}
                            </button>
                          ),
                        )}
                      {dropMark?.id === id && dropMark.list && (
                        <div
                          className="writing-drop-item"
                          style={{
                            top: dropMark.list.top,
                            left: dropMark.list.edge,
                            height: dropMark.top - dropMark.list.top,
                          }}
                        />
                      )}
                      {dropMark?.id === id && (
                        <div
                          className="writing-drop-line"
                          data-side={dropMark.side}
                          data-nested={dropMark.list ? "" : undefined}
                          style={{
                            top: dropMark.top,
                            left: dropMark.left,
                            width: dropMark.width,
                            height: dropMark.height,
                          }}
                        >
                          {dropMark.list && <span style={{ width: dropMark.left }} />}
                        </div>
                      )}
                      {!writingInput && (kind !== "markdown" || sourceOnly) && (
                        <BlockActions
                          kind={kind}
                          onAI={collection ? undefined : () => openNoteAI(row)}
                          onCanvas={
                            collection
                              ? undefined
                              : () => attempt(placeOnCanvas)
                          }
                          onRemove={() => removeBlock(id)}
                          onInsert={(kind) =>
                            attempt(() => insertBeside(row, kind))
                          }
                          onDragStart={(event) => startDrag(event, row)}
                          onDragEnd={endDrag}
                          onMove={(direction) =>
                            attempt(() => moveBeside(row, direction))
                          }
                        />
                      )}
                      {block.type === "interactive" && (
                        <div className="writing-block-tools">
                          <span>{t("交互块")}</span>
                        </div>
                      )}
                      {link ? (
                        <UrlPreview
                          info={link}
                          blockKey={doc.id + "." + id}
                          onEdit={() => {
                            setFocusedRow(id);
                            requestAnimationFrame(() =>
                              editors.current.get(id)?.commands.focus("end"),
                            );
                          }}
                        />
                      ) : collection ? (
                        renderCollection(block)
                      ) : block.type === "markdown" ? (
                        sourceOnly ? (
                          <div
                            className="writing-protected"
                            aria-label={t("保留的原文")}
                          >
                            <Markdown
                              manuscript
                              source={block.source}
                              onTaskChange={(source) =>
                                attempt(() => writeText(row, source, true))
                              }
                            />
                          </div>
                        ) : (
                          <RichMarkdownEditor
                            isTail={id === tail?.id}
                            deferDraft={
                              row.draft &&
                              row !== rows[0] &&
                              row !== rows.at(-1)
                            }
                            foldKey={`nomi:notes:${profile}:${doc.id}:${note.id}:${id}:list-folds`}
                            references={{
                              document: doc,
                              repository: data.repository,
                              onChoose: choose,
                            }}
                            source={block.source}
                            hideBlockTools={writingInput}
                            onEditor={(editor) => {
                              if (!editor) {
                                editors.current.delete(id);
                              listImages.dispatchEvent(new Event(id));
                                return;
                              }
                              editors.current.set(id, editor);
                              listImages.dispatchEvent(new Event(id));
                              if (referenceDraft?.block.id === id) {
                                editor.commands.focus(referenceDraft.caret);
                              }
                            }}
                            onInsert={(kind, pos, replaceTo, replaceText) =>
                              attempt(() =>
                                insertBeside(
                                  row,
                                  kind,
                                  pos,
                                  replaceTo,
                                  replaceText,
                                ),
                              )
                            }
                            onAI={(range) =>
                              attempt(() => openNoteAI(row, range))
                            }
                            onCanvas={() => attempt(placeOnCanvas)}
                            onBlockDrag={(event, pos, end) =>
                              startDrag(event, row, pos, end)
                            }
                            onBlockDragEnd={endDrag}
                            onBlockMove={(pos, end, direction) =>
                              attempt(() =>
                                moveBeside(row, direction, pos, end),
                              )
                            }
                            onBlur={() => {
                              endEditing();
                              setReferenceDraft((old) =>
                                old?.block.id === id ? undefined : old,
                              );
                              setFocusedRow((old) =>
                                old === id ? undefined : old,
                              );
                            }}
                            onActivate={() => {
                              setFocusedRow(id);
                              setActiveText(id);
                            }}
                            onBackspaceAtStart={(paragraph) => {
                              if (focusTitleFromStart(id)) return true;
                              if (!paragraph) return false;
                              const previous = rows[rows.indexOf(row) - 1];
                              return previous?.imageLine
                                ? blockSelection.selectBlock(previous.block.id)
                                : false;
                            }}
                            onDeleteBoundary={(direction) => {
                              if (
                                direction === "previous" &&
                                focusTitleFromStart(id)
                              )
                                return;
                              const index = rows.findIndex(
                                (r) => r.block.id === id,
                              );
                              const adjacent =
                                rows[
                                  index + (direction === "previous" ? -1 : 1)
                                ];
                              if (
                                adjacent &&
                                adjacent.block.type !== "markdown"
                              )
                                requestAnimationFrame(() =>
                                  blockSelection.selectBlock(adjacent.block.id),
                                );
                            }}
                            onDeleteEmpty={(direction) =>
                              deleteEmptyRow(row, direction)
                            }
                            onBoundary={(direction) =>
                              moveAcrossBlocks(id, direction)
                            }
                            onChange={(source, isolated) =>
                              attempt(() => writeText(row, source, isolated))
                            }
                          />
                        )
                      ) : block.type === "canvas" ? (
                        <EmbeddedCanvasBlock
                          block={block}
                          profile={profile}
                          noteId={note.id}
                          autoOpen={canvasToOpen === block.id}
                          onAutoOpened={() => setCanvasToOpen(undefined)}
                          onInsertParagraph={() =>
                            attempt(() => insertBeside(row, "paragraph"))
                          }
                          onRemove={() =>
                            attempt(() => {
                              const current = data.current.current?.notes.find(
                                (n) => n.id === note.id,
                              );
                              if (!current?.blocks.includes(id)) return;
                              const index = rows.findIndex(
                                (r) => r.block.id === id,
                              );
                              const nearby = [
                                ...rows.slice(index + 1),
                                ...rows.slice(0, index).reverse(),
                              ];
                              data.endGroup();
                              data.edit([
                                {
                                  type: "set_note_blocks",
                                  id: note.id,
                                  blocks: current.blocks.filter(
                                    (b) => b !== id,
                                  ),
                                },
                              ]);
                              data.endGroup();
                              requestAnimationFrame(() => {
                                const next = nearby
                                  .map((r) => editors.current.get(r.block.id))
                                  .find((e) => e && !e.isDestroyed);
                                (
                                  next ?? editors.current.values().next().value
                                )?.commands.focus("start");
                              });
                            })
                          }
                        />
                      ) : block.type === "note-reference" ? (
                        <NoteReference
                          block={block}
                          document={doc}
                          repository={data.repository}
                          onChoose={choose}
                        />
                      ) : block.type === "interactive" ? (
                        <InteractiveBlock
                          program={block.program}
                          profile={profile}
                          documentId={doc.id}
                          blockId={id}
                          onApply={(program) => {
                            data.endGroup();
                            data.edit([
                              { type: "set_interactive", id, program },
                            ]);
                          }}
                        />
                      ) : (
                        <AssetContent
                          edit={data.edit}
                          block={block}
                          document={doc}
                          repository={data.repository}
                          imageLine={
                            line && {
                              grouped: line.length > 1,
                              onBoundary: (direction) =>
                                moveAcrossBlocks(id, direction),
                              onRemove: () => {
                                removeBlock(id);
                                scrollPane.current?.focus({
                                  preventScroll: true,
                                });
                              },
                              onCrop: (crop) =>
                                attempt(() => {
                                  data.endGroup();
                                  data.edit([{ type: "set_image_crop", id, crop }]);
                                }),
                              align:
                                "imageAlign" in line[0].block
                                  ? (line[0].block.imageAlign ?? "center")
                                  : "center",
                              onAlign: (align) =>
                                attempt(() => {
                                  data.endGroup();
                                  data.edit(
                                    line.map(({ block }) => ({
                                      type: "set_image_align" as const,
                                      id: block.id,
                                      align,
                                    })),
                                  );
                                }),
                              onEnter: () =>
                                attempt(() =>
                                  insertBeside(line.at(-1)!, "paragraph"),
                                ),
                            }
                          }
                          onImageResize={resizeImages}
                          onCaptionChange={
                            block.type === "image"
                              ? (caption) =>
                                  attempt(() =>
                                    data.edit(
                                      [
                                        {
                                          type: "set_image_caption",
                                          id,
                                          caption,
                                        },
                                      ],
                                      `caption:${id}`,
                                      [],
                                      { debounce: true },
                                    ),
                                  )
                              : undefined
                          }
                          onCaptionBlur={endEditing}
                        />
                      )}
                      {aiBusy &&
                        noteAI &&
                        (noteAI.result?.[0]?.id ?? noteAI.rowId) === id && (
                          <NoteAIPreview
                            editor={editors.current.get(id)}
                            position={
                              noteAI.result ? 0 : noteAI.cursor?.position
                            }
                          >
                            {!aiPreview && (
                              <div
                                className="note-ai-skeleton"
                                role="status"
                                aria-label={t("正在生成")}
                              >
                                <span />
                                <span />
                                <span />
                              </div>
                            )}
                            {aiPreview?.blocks.map((block) => (
                              <div
                                className="note-ai-preview-block"
                                key={block.id}
                              >
                                <CanvasContent
                                  document={aiPreview}
                                  contentId={block.id}
                                  profile="note-ai-preview"
                                  repository={data.repository}
                                  editing={false}
                                  onEdit={() => {}}
                                  onAttach={() => {}}
                                  onInteractive={() => {}}
                                  endGroup={() => {}}
                                />
                              </div>
                            ))}
                          </NoteAIPreview>
                        )}
                    </section>
                  );
                }, listImages)}
                {fullPage && renderCollection(activeView.block)}
              </article>
            ) : (
              <div className="notes-empty">
                <h2>{t("从第一篇文稿开始")}</h2>
                <button onClick={() => attempt(() => createNote())}>
                  {t("新建文稿")}
                </button>
              </div>
            )}
          </div>
          {note && (
            <NoteFind
              key={JSON.stringify([note.id, activeView.id])}
              scroll={scrollPane}
            />
          )}
          {note && !fullPage && (
            <WritingOutline
              scroll={scrollPane}
              profile={profile}
              documentId={doc.id}
              noteId={note.id}
            />
          )}
        </div>
        {note && !aiOpen && <NoteChatLauncher onOpen={() => openSidebar()} />}
      </>
    );
  const content = canvas ?? (
    <div
      className={pageCanvas ? "note-page-canvas" : "notes-main"}
      data-note-view={activeView.kind}
      data-search-note={pageCanvas ? note?.id : undefined}
    >
      {note && (
        <WorkspaceTitle
          actions={
            <>
              {window.nomiDesktop?.platform === "darwin" &&
                window.nomiDesktop.exportReading &&
                activeView.kind === "document" && (
                  <NoteExport
                    key={JSON.stringify(["export", profile, doc.id, note.id])}
                    document={doc}
                    profile={profile}
                    noteId={note.id}
                  />
                )}
              {window.nomiDesktop?.requestSync && activeView.kind === "document" && (
                <NoteSharing
                  key={JSON.stringify(["share", profile, doc.id, note.id, syncStatus?.account?.sessionId])}
                  noteId={note.id}
                  revision={doc.revision}
                />
              )}
              {window.nomiDesktop?.publishArticle && activeView.kind === "document" && (
                <ArticlePublishing
                  key={JSON.stringify(["publish", profile, doc.id, note.id, syncStatus?.account?.sessionId])}
                  document={doc}
                  address={{
                    profile,
                    documentId: doc.id,
                    noteId: note.id,
                    revision: doc.revision,
                  }}
                  title={note.title}
                />
              )}
              <NotePageMenu
                key={"view:" + note.id}
                model={pageView}
                onChoose={switchView}
                onSave={(kind, name, editing) =>
                  attempt(() => {
                    data.endGroup();
                    if (editing) {
                      if (editing.kind !== "document" && name !== editing.name)
                        data.edit([renameView(note, editing, name)]);
                      return;
                    }
                    const block = newViewBlock(kind, name);
                    data.edit([{ type: "add_block", noteId: note.id, block }]);
                    switchView(block.id);
                  })
                }
                onDefault={() =>
                  attempt(() => {
                    data.endGroup();
                    data.edit([
                      {
                        type: "set_index_view",
                        id: note.id,
                        target: activeView.id || null,
                      },
                    ]);
                    pageView.reset();
                  })
                }
                actions={{
                  ...actionsFor(note.id),
                  onHistory: window.nomiDesktop?.requestSync
                    ? () => setHistoryNote(note.id)
                    : undefined,
                  onCompress: () => setCompressingNote(note.id),
                }}
              />
            </>
          }
        >
          <div className="notes-document-title">
            {note && (
              <NoteBreadcrumb
                profile={profile}
                documentId={doc.id}
                notes={doc.notes}
                note={note}
                repository={data.repository}
                onChoose={choose}
              />
            )}
            <span
              className="notes-save"
              data-save-state={saveState}
              role="img"
              title={saveDescription}
              aria-label={saveDescription}
            />
          </div>
        </WorkspaceTitle>
      )}
      {reviewTarget ? (
        <NoteSyncReview
          key={
            syncStatus?.account?.sessionId +
            ":" +
            reviewTarget.key +
            ":" +
            syncStatus?.reviewId
          }
          doc={doc}
          repository={data.repository}
          target={reviewTarget}
          onClose={() => setReviewKey(undefined)}
        />
      ) : (
        note &&
        targets.some((target) => target.noteId === note.id) && (
          <ReviewEntry onOpen={() => setReviewKey("note:" + note.id)} />
        )
      )}
      {pageCanvas && note ? (
        <NotePageCanvas
          key={pageCanvas.id}
          block={pageCanvas}
          profile={profile}
        />
      ) : (
        writing
      )}
    </div>
  );
  return (
    <ResizableNotesLayout profile={profile}>
      <NotesLibrary
        conflictList={
          !canvas &&
          targets.length > 0 && (
            <ReviewList
              targets={targets}
              active={reviewTarget?.key}
              onSelect={(target) => {
                if (
                  target.noteId &&
                  doc.notes.some((n) => n.id === target.noteId)
                )
                  choose(target.noteId);
                setReviewKey(target.key);
              }}
            />
          )
        }
        profile={profile}
        document={doc}
        repository={data.repository}
        onIcon={changeIcon}
        selected={note?.id}
        onChoose={choose}
        onCreate={addNote}
        actionsFor={actionsFor}
        onDropMove={(id, move) =>
          attempt(() => moveNote(id, move.parentId, move.before))
        }
      />
      {content}
      {annotationEdit &&
        annotations.find((a) => a.id === annotationEdit.id) && (
          <NoteAnnotationEditor
            key={annotationEdit.id}
            annotation={annotations.find((a) => a.id === annotationEdit.id)!}
            number={
              annotations.findIndex((a) => a.id === annotationEdit.id) + 1
            }
            isNew={annotationEdit.isNew}
            onCancel={cancelAnnotationEdit}
            onSave={(comment) => {
              setAnnotations((items) =>
                items.map((a) =>
                  a.id === annotationEdit.id ? { ...a, comment } : a,
                ),
              );
              setAnnotationEdit(undefined);
            }}
            onDelete={() => {
              setAnnotations((items) =>
                items.filter((a) => a.id !== annotationEdit.id),
              );
              setAnnotationEdit(undefined);
            }}
          />
        )}
      {noteAI && noteAI.noteId === note?.id && (
        <NoteChat
          key={noteAI.id}
          visible={aiOpen}
          context={noteAI.context}
          annotations={annotations.filter(
            (a) => !(annotationEdit?.isNew && a.id === annotationEdit.id),
          )}
          onEditAnnotation={editAnnotation}
          onAnnotationsChange={updateAnnotations}
          onNew={() => openSidebar(true)}
          onBusyChange={setAIBusy}
          onClose={() => {
            setAIOpen(false);
            cancelAnnotationEdit();
            setAIBusy(false);
            setAIPreview(undefined);
          }}
          onStart={() => setAIPreview(undefined)}
          onPreview={setAIPreview}
          onInsert={(scene) => {
            try {
              const document = data.current.current;
              if (!document) return false;
              const blocks = generatedNoteBlocks(scene);
              const [first, ...rest] = blocks;
              if (!first) return false;
              if (noteAI.result) {
                const commands = reviseNoteGeneration(
                  document,
                  noteAI.noteId,
                  noteAI.result,
                  blocks,
                );
                data.endGroup();
                data.edit(commands);
                data.endGroup();
              } else {
                const current = document.notes.find(
                  (n) => n.id === noteAI.noteId,
                );
                if (
                  JSON.stringify(current?.blocks) !==
                  JSON.stringify(noteAI.order)
                )
                  return false;
                insertContent(
                  noteAI.noteId,
                  first,
                  [],
                  noteAI.anchor,
                  [],
                  rest,
                );
                data.endGroup();
              }
              setNoteAI((session) => session && { ...session, result: blocks });
              return true;
            } catch {
              return false;
            }
          }}
        />
      )}
      <input
        hidden
        type="file"
        ref={assetInput}
        multiple
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          void attach(files);
        }}
      />
      <input
        hidden
        type="file"
        accept=".dil"
        ref={programInput}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void importProgram(f);
        }}
      />
      <Modal
        open={referenceOpen}
        onOpenChange={(open) => {
          setReferenceOpen(open);
          if (!open) insertion.current = undefined;
        }}
        title={t("插入文稿")}
        className="note-reference-dialog"
      >
        <div className="note-reference-picker">
          <input
            autoFocus
            aria-label={t("查找文稿")}
            placeholder={t("搜索文稿，或输入新文稿名称…")}
            value={referenceQuery}
            onChange={(e) => setReferenceQuery(e.target.value)}
          />
          <div className="note-reference-results">
            {referenceMatches.map((n) => (
              <div key={n.id} className="note-reference-result">
                <NoteLink
                  note={n}
                  repository={data.repository}
                  onChoose={() =>
                    attempt(() => {
                      const owner = insertion.current?.noteId;
                      if (!owner) throw Error(t("插入位置已失效，请重试。"));
                      insertContent(owner, {
                        id: newCanvasId("reference"),
                        type: "note-reference",
                        documentId: doc.id,
                        noteId: n.id,
                        title: n.title,
                      });
                      setReferenceOpen(false);
                    })
                  }
                />
                {!!n.parentId && (
                  <small>
                    {noteAncestors(doc.notes, n.id)
                      .map((n) => n.title || t("未命名文稿"))
                      .join(" / ")}
                  </small>
                )}
              </div>
            ))}
            {!referenceMatches.length && (
              <p className="muted">{t("没有匹配的文稿")}</p>
            )}
          </div>
          <button
            className="button"
            onClick={() =>
              attempt(() => {
                const owner = insertion.current?.noteId;
                if (!owner) throw Error(t("插入位置已失效，请重试。"));
                const id = newCanvasId("note"),
                  title =
                    referenceQuery.trim().slice(0, 200) || t("未命名文稿");
                insertContent(
                  owner,
                  {
                    id: newCanvasId("reference"),
                    type: "note-reference",
                    documentId: doc.id,
                    noteId: id,
                    title,
                  },
                  [],
                  insertion.current,
                  prependNoteCommands(
                    { id, title, parentId: owner, blocks: [] },
                    data.current.current?.notes.find(
                      (n) => n.parentId === owner,
                    ),
                  ),
                );
                setReferenceOpen(false);
                openNewNote(id);
              })
            }
          >
            {t("新建子文稿并插入")}
            {referenceQuery.trim()
              ? `「${referenceQuery.trim().slice(0, 40)}」`
              : ""}
          </button>
        </div>
      </Modal>
      <Modal
        open={!!movingNote}
        onOpenChange={(open) => !open && setMovingNote(undefined)}
        title={t("移动文稿到…")}
        className="notes-move-dialog"
      >
        <div className="notes-move-targets">
          <button
            disabled={!doc.notes.find((n) => n.id === movingNote)?.parentId}
            onClick={() =>
              movingNote && attempt(() => moveNote(movingNote, null))
            }
          >
            <FileText size={16} />
            {t("文稿根目录")}
          </button>
          {movingNote &&
            noteMoveTargets(doc.notes, movingNote).map((target) => (
              <button
                key={target.id}
                disabled={
                  doc.notes.find((n) => n.id === movingNote)?.parentId ===
                  target.id
                }
                onClick={() => attempt(() => moveNote(movingNote, target.id))}
              >
                <FileText size={15} />
                <span>
                  {[...noteAncestors(doc.notes, target.id), target]
                    .map((n) => n.title || t("未命名文稿"))
                    .join(" / ")}
                </span>
              </button>
            ))}
        </div>
      </Modal>
      {syncStatus?.undoReviewId && (
        <ReviewUndo
          key={syncStatus.undoReviewId}
          id={syncStatus.undoReviewId}
        />
      )}
      <DeletedNoteToasts
        items={deleted}
        onDismiss={dismissDeletion}
        onUndo={restoreNote}
        onView={() => {
          location.hash = "/settings/trash";
        }}
      />
      {note && historyNote === note.id && (
        <NoteHistoryDialog
          key={note.id + syncStatus?.account?.sessionId}
          id={note.id}
          title={note.title || t("未命名文稿")}
          onClose={() => setHistoryNote(undefined)}
        />
      )}
      {compressingNote && (
        <NoteCompressionDialog
          key={compressingNote}
          data={data}
          noteId={compressingNote}
          onClose={() => setCompressingNote(undefined)}
        />
      )}
      <Modal
        open={!!trashTarget}
        onOpenChange={(open) => !open && setDeletingNote(undefined)}
        className="note-trash-dialog"
        overlayClassName="note-trash-overlay"
        initialFocus=".note-trash-cancel"
        showCloseButton={false}
        title={t("Move note to Trash?")}
        description={t(
          subnoteCount === 1
            ? "“{0}” and its subnote will move to Trash. You can restore both later."
            : "“{0}” and its {1} subnotes will move to Trash. You can restore them later.",
          trashTarget?.title || t("未命名文稿"),
          subnoteCount,
        )}
      >
        <div className="notes-delete-actions">
          <button
            className="note-trash-cancel"
            onClick={() => setDeletingNote(undefined)}
          >
            {t("取消")}
          </button>
          <button
            onClick={() => {
              if (deletingNote) attempt(() => deleteNote(deletingNote));
              setDeletingNote(undefined);
            }}
          >
            {t("Move to Trash")}
          </button>
        </div>
      </Modal>
      <Modal
        open={formula !== undefined}
        onOpenChange={(open) => !open && setFormula(undefined)}
        title={t("插入公式")}
      >
        <form
          className="writing-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!formula?.trim() || !note) return;
            attempt(() => {
              insertContent(note.id, {
                id: newCanvasId("text"),
                type: "markdown",
                source: "$$\n" + formula + "\n$$",
              });
              setFormula(undefined);
            });
          }}
        >
          <textarea
            autoFocus
            aria-label={t("LaTeX 公式")}
            value={formula ?? ""}
            onChange={(event) => setFormula(event.target.value)}
          />
          <button type="submit">{t("保存公式")}</button>
        </form>
      </Modal>
      <Modal
        open={experimentOpen}
        onOpenChange={setExperimentOpen}
        title={t("添加交互块")}
      >
        <div className="writing-form">
          <button
            onClick={() =>
              attempt(() => {
                addBlock({
                  id: newCanvasId("interactive"),
                  type: "interactive",
                  program: structuredClone(temperatureProgram),
                });
                setExperimentOpen(false);
              })
            }
          >
            {t("添加 Softmax 温度实验")}
          </button>
          <button onClick={() => programInput.current?.click()}>
            {t("导入 DIL（.dil）")}
          </button>
          {!!experiments.length && (
            <>
              <Select
                label={t("已有交互块")}
                value={existingBlock}
                placeholder={t("选择画布中的交互块")}
                options={experiments.map((b) => ({ value: b.id, label: b.id }))}
                onValueChange={setExistingBlock}
              />
              <button
                disabled={!existingBlock}
                onClick={() =>
                  attempt(() => {
                    const block = experiments.find(
                      (b) => b.id === existingBlock,
                    );
                    if (note && block) insertContent(note.id, block);
                    setExperimentOpen(false);
                  })
                }
              >
                {t("引用到文稿")}
              </button>
            </>
          )}
        </div>
      </Modal>
    </ResizableNotesLayout>
  );
}
