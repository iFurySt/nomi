import { useNoteTreeWindow } from "./useNoteTreeWindow";
import { useLanguage } from "../i18n/language";
import type { CanvasRepository } from "@nomi/platform";
import type { ChangeNoteIcon } from "./NoteIconPicker";
import type { NoteActions } from "./NoteMenu";
import { OpenNoteSearch } from "../components/note-search-context";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNoteIdSet } from "./useNoteIdSet";
import { Logo } from "../components/primitives";
import { HintButton, Tooltip } from "../components/Tooltip";
import { useWorkspace } from "../workspace-context";
import {
  useShortcuts,
  shortcutAria,
  formatShortcut,
} from "../components/workspace-shortcuts";
import {
  ChevronRight,
  FileText,
  CanvasIcon,
  Plus,
  Search,
  NewNoteIcon,
} from "../components/icons";
import { createPortal } from "react-dom";
import * as ContextMenu from "@radix-ui/react-context-menu";
import {
  noteAncestors,
  noteSubtreeIds,
  type CanvasDocument,
  type CanvasNote,
} from "@nomi/core";
import { NoteListItem } from "./NoteListItem";
import { useNoteTreeDrag } from "./useNoteTreeDrag";
import type { NoteDropMove } from "./note-drop";

export function NotesLibrary({
  conflictList,
  profile,
  document,
  selected,
  onChoose,
  onCreate,
  actionsFor,
  onDropMove,
  repository,
  onIcon,
}: {
  conflictList?: React.ReactNode;
  profile: string;
  repository: CanvasRepository;
  onIcon: ChangeNoteIcon;
  document: CanvasDocument;
  selected?: string;
  onChoose: (id: string) => void;
  onCreate: (parentId?: string) => void;
  actionsFor: (id: string) => NoteActions;
  onDropMove: (id: string, move: NoteDropMove) => void;
}) {
  const { t } = useLanguage();
  const openSearch = useContext(OpenNoteSearch);
  const { page } = useWorkspace();
  const { bindings } = useShortcuts();
  const groupKey = `nomi:notes:${profile}:group-collapsed`;
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(groupKey) === "true";
    } catch {
      return false;
    }
  });
  const toggleGroup = () => {
    setCollapsed(!collapsed);
    try {
      localStorage.setItem(groupKey, String(!collapsed));
    } catch {
      // Group visibility is only a local preference.
    }
  };
  const notes = document.notes;
  const storageKey = `nomi:notes:${profile}:expanded`;
  const [expanded, setExpanded] = useNoteIdSet(storageKey);
  const nav = useRef<HTMLElement>(null);
  const treeEnd = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tree = nav.current;
    const end = treeEnd.current;
    if (collapsed || !tree || !end) return;
    // The drop area starts just after the last note. Ignore its own height
    // so the fade clears as soon as the last row is fully visible.
    const observer = new IntersectionObserver(
      ([entry]) =>
        tree.toggleAttribute("data-more-below", !entry.isIntersecting),
      { root: tree },
    );
    observer.observe(end);
    return () => {
      observer.disconnect();
      tree.removeAttribute("data-more-below");
    };
  }, [collapsed]);
  useEffect(() => {
    const tree = nav.current;
    if (!tree) return;
    let hideTimer: number | undefined;
    const showThumb = () => {
      tree.toggleAttribute("data-scrolled", tree.scrollTop > 0);
      tree.dataset.scrolling = "true";
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => delete tree.dataset.scrolling, 450);
    };
    tree.addEventListener("scroll", showThumb, { passive: true });
    return () => {
      tree.removeEventListener("scroll", showThumb);
      window.clearTimeout(hideTimer);
    };
  }, []);
  const path = selected
    ? noteAncestors(notes, selected)
        .map((note) => note.id)
        .join("/")
    : "";
  useEffect(() => {
    if (path)
      setExpanded((current) => new Set([...current, ...path.split("/")]));
  }, [path, selected]);
  const toggle = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const expand = (id: string) =>
    setExpanded((current) =>
      current.has(id) ? current : new Set([...current, id]),
    );
  // Rows stay mounted while typing. Keep event handlers current even when
  // their note and all visible menu flags are unchanged.
  const controls = useRef({ onIcon, onChoose, actionsFor, toggle });
  useLayoutEffect(() => {
    controls.current = { onIcon, onChoose, actionsFor, toggle };
  });
  const treeDrag = useNoteTreeDrag(nav, notes, onDropMove, expand);
  const groups = useMemo(() => {
    const result = new Map<string | undefined, CanvasNote[]>();
    for (const note of notes) {
      const siblings = result.get(note.parentId);
      if (siblings) siblings.push(note);
      else result.set(note.parentId, [note]);
    }
    return result;
  }, [notes]);
  const rows: {
    note: CanvasNote;
    depth: number;
    open: boolean;
    children: boolean;
  }[] = [];
  const visit = (parentId: string | undefined, depth: number) => {
    for (const note of groups.get(parentId) || []) {
      const open = expanded.has(note.id);
      rows.push({ note, depth, open, children: !!groups.get(note.id)?.length });
      if (open) visit(note.id, depth + 1);
    }
  };
  visit(undefined, 0);
  const { focus, view } = useNoteTreeWindow(nav, rows.length);
  const items: React.ReactNode[] = [];
  let skipped = 0;
  function spacer(index: number) {
    if (!view || !skipped) return;
    items.push(
      <div
        key={"gap:" + index}
        aria-hidden="true"
        style={{ flex: "none", height: skipped * view.stride - view.gap }}
      />,
    );
    skipped = 0;
  }
  rows.forEach(({ note, depth, open, children }, index) => {
    if (
      view &&
      (index < view.start || index >= view.end) &&
      note.id !== selected &&
      !view.pinned.includes(note.id)
    ) {
      skipped++;
      return;
    }
    spacer(index);
    const actions = actionsFor(note.id);
    items.push(
      <NoteListItem
        key={note.id}
        note={note}
        repository={repository}
        controls={controls}
        selected={note.id === selected}
        depth={depth}
        expanded={open}
        hasChildren={children}
        showProperties={actions.showProperties}
        canReveal={!!actions.onReveal}
      />,
    );
  });
  spacer(rows.length);
  return (
    <aside
      className="notes-library"
      id="notes-library"
      aria-label={t("文稿列表")}
    >
      <div className="library-home">
        {window.nomiDesktop?.platform === "darwin" ? (
          <Logo small />
        ) : (
          <Tooltip label={t("Notes")} side="right" hoverOnly>
            <a href="#/notes" aria-label={t("Notes")} draggable={false}>
              <Logo small />
            </a>
          </Tooltip>
        )}
        <Tooltip
          label={t("Search workspace")}
          shortcut={
            bindings.search ? formatShortcut(bindings.search) : undefined
          }
        >
          <button
            className="library-search"
            aria-label={t("Search workspace")}
            aria-keyshortcuts={shortcutAria(bindings.search)}
            aria-haspopup="dialog"
            onClick={() => openSearch?.("workspace")}
          >
            <Search size={16} />
          </button>
        </Tooltip>
      </div>
      <div className="library-destinations library-pinned">
        <Tooltip
          label={t("New note")}
          shortcut={
            bindings["new-note"]
              ? formatShortcut(bindings["new-note"])
              : undefined
          }
          side="right"
          hoverOnly
        >
          <button
            className="library-new"
            aria-keyshortcuts={shortcutAria(bindings["new-note"])}
            onClick={() => onCreate()}
          >
            <NewNoteIcon size={16} />
            {t("New note")}
          </button>
        </Tooltip>
      </div>
      <nav
        ref={nav}
        aria-label={t("Main navigation")}
        style={view ? { overflowAnchor: "none" } : undefined}
      >
        <div className="library-destinations">
          <a
            href="#/canvas"
            draggable={false}
            aria-current={page === "canvas" ? "page" : undefined}
          >
            <CanvasIcon size={16} />
            {t("Canvas")}
          </a>
        </div>
        <header className="library-group">
          <h1>
            <button
              className="library-disclosure"
              aria-controls="notes-tree"
              aria-expanded={!collapsed}
              onClick={toggleGroup}
            >
              {t("Notes")}
              <ChevronRight size={14} />
            </button>
          </h1>
          <HintButton
            className="group-action group-search"
            aria-label={t("搜索文稿")}
            title={t("搜索文稿")}
            aria-haspopup="dialog"
            onClick={() => openSearch?.("notes")}
          >
            <Search size={15} />
          </HintButton>
          <HintButton
            className="group-action"
            aria-label={t("新建文稿")}
            title={t("新建文稿")}
            shortcut={
              window.nomiDesktop?.platform === "darwin"
                ? bindings["new-note"]
                : undefined
            }
            onClick={() => onCreate()}
          >
            <NewNoteIcon size={16} />
          </HintButton>
        </header>
        {conflictList}
        <div
          id="notes-tree"
          hidden={collapsed}
          role="tree"
          aria-label={t("文稿层级")}
          onPointerDown={treeDrag.onPointerDown}
          onClickCapture={treeDrag.onClickCapture}
          onDragStart={(event) => event.preventDefault()}
          onKeyDown={(event) => {
            if (!(event.target as HTMLElement).closest(".notes-list-select"))
              return;
            const id = (event.target as HTMLElement).closest<HTMLElement>(
              "[data-note-row]",
            )?.dataset.noteRow;
            const index = rows.findIndex((row) => row.note.id === id),
              row = rows[index];
            if (!row) return;
            if (event.key === "ArrowDown") focus(rows[index + 1]?.note.id);
            else if (event.key === "ArrowUp") focus(rows[index - 1]?.note.id);
            else if (event.key === "Home") focus(rows[0]?.note.id);
            else if (event.key === "End") focus(rows.at(-1)?.note.id);
            else if (event.key === "ArrowRight") {
              if (row.children && !row.open) toggle(row.note.id);
              else focus(groups.get(row.note.id)?.[0]?.id);
            } else if (event.key === "ArrowLeft") {
              if (row.children && row.open) toggle(row.note.id);
              else focus(row.note.parentId);
            } else return;
            event.preventDefault();
          }}
        >
          {items}
          <ContextMenu.Root>
            <ContextMenu.Trigger asChild>
              <div
                ref={treeEnd}
                className="notes-tree-end"
                aria-label={t("文稿列表空白区域")}
                tabIndex={0}
              >
                {!rows.length && (
                  <p className="notes-tree-empty">{t("暂无文稿")}</p>
                )}
              </div>
            </ContextMenu.Trigger>
            <ContextMenu.Portal>
              <ContextMenu.Content
                className="dropdown-menu notes-context-menu"
                aria-label={t("文稿列表操作")}
              >
                <ContextMenu.Item
                  className="dropdown-item"
                  onSelect={() => onCreate()}
                >
                  <Plus size={15} />
                  {t("新建文稿")}
                </ContextMenu.Item>
              </ContextMenu.Content>
            </ContextMenu.Portal>
          </ContextMenu.Root>
        </div>
      </nav>
      {createPortal(
        <>
          <FileText size={15} />
          <span ref={treeDrag.label} />
        </>,
        treeDrag.preview,
      )}
    </aside>
  );
}

export function noteMoveTargets(notes: CanvasNote[], id: string) {
  const excluded = noteSubtreeIds(notes, id);
  return notes.filter((note) => !excluded.has(note.id));
}
