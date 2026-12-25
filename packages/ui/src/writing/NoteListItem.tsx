import { HintButton } from "../components/Tooltip";
import { useLanguage } from "../i18n/language";
import {
  memo,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import * as ContextMenu from "@radix-ui/react-context-menu";
import { ChevronRight, Plus } from "../components/icons";
import {
  NoteMenu,
  NoteMenuItems,
  restoreMenuFocus,
  type NoteActions,
} from "./NoteMenu";
import { NoteIcon } from "./NoteIcon";
import { NoteIconPicker, type ChangeNoteIcon } from "./NoteIconPicker";
import type { CanvasRepository } from "@nomi/platform";
import type { CanvasNote } from "@nomi/core";
import { useNoteTitleReveal } from "./useNoteTitleReveal";
export const NoteListItem = memo(function NoteListItem({
  note,
  selected,
  controls,
  showProperties,
  canReveal,
  depth,
  expanded,
  hasChildren,
  repository,
}: {
  note: CanvasNote;
  repository: CanvasRepository;
  controls: RefObject<{
    onIcon: ChangeNoteIcon;
    onChoose: (id: string) => void;
    actionsFor: (id: string) => NoteActions;
    toggle: (id: string) => void;
  }>;
  selected: boolean;
  showProperties: boolean;
  canReveal: boolean;
  depth: number;
  expanded: boolean;
  hasChildren: boolean;
}) {
  const current = () => controls.current.actionsFor(note.id);
  const actions: NoteActions = {
    onCreate: () => current().onCreate(),
    onMove: () => current().onMove(),
    onDelete: () => current().onDelete(),
    onReveal: canReveal
      ? (children) => current().onReveal?.(children)
      : undefined,
    showProperties,
    onShowProperties: (visible) => current().onShowProperties(visible),
  };
  const { t } = useLanguage();
  const row = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const active = hovered || keyboardFocus || contextOpen || menuOpen;
  const title = note.title || t("未命名文稿");
  const reveal = useNoteTitleReveal(active, title);
  // Moving a selected note can put it below the visible rows without changing selection.
  const revealParent =
    window.nomiDesktop?.platform === "darwin" ? note.parentId : undefined;
  useEffect(() => {
    if (selected)
      row.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selected, revealParent]);
  return (
    <ContextMenu.Root modal={false} onOpenChange={setContextOpen}>
      <ContextMenu.Trigger asChild>
        <div
          ref={row}
          className="notes-list-row"
          role="treeitem"
          aria-level={depth + 1}
          aria-expanded={hasChildren ? expanded : undefined}
          aria-selected={selected}
          style={{ "--note-depth": depth } as CSSProperties}
          data-note-row={note.id}
          data-selected={selected || undefined}
          data-actions-visible={active || undefined}
          onPointerEnter={(event) => {
            if (event.pointerType === "mouse") setHovered(true);
          }}
          onPointerLeave={() => setHovered(false)}
          onFocusCapture={(event) =>
            setKeyboardFocus(
              (event.target as HTMLElement).matches(":focus-visible"),
            )
          }
          onBlurCapture={(event) => {
            if (
              !event.currentTarget.contains(event.relatedTarget as Node | null)
            )
              setKeyboardFocus(false);
          }}
        >
          {hasChildren ? (
            <button
              className="notes-row-toggle"
              aria-label={t(expanded ? "Collapse {0}" : "Expand {0}", title)}
              aria-expanded={expanded}
              onClick={() => controls.current.toggle(note.id)}
            >
              <NoteIcon note={note} repository={repository} />
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          ) : (
            <NoteIconPicker
              note={note}
              repository={repository}
              onChange={(...args) => controls.current.onIcon(...args)}
            />
          )}
          <button
            className="notes-list-select"
            aria-current={selected ? "page" : undefined}
            aria-expanded={hasChildren ? expanded : undefined}
            aria-label={title}
            onClick={() => {
              if (hasChildren) controls.current.toggle(note.id);
              controls.current.onChoose(note.id);
            }}
          >
            <span className="notes-title-viewport" ref={reveal.viewport}>
              <span className="notes-title-text" ref={reveal.text}>
                {title}
              </span>
            </span>
          </button>
          <div className="notes-row-actions" ref={reveal.actions}>
            <HintButton
              className="notes-row-add"
              aria-label={t("在{0}下新建文稿", note.title || t("未命名文稿"))}
              title={t("新建子文稿")}
              onClick={actions.onCreate}
            >
              <Plus size={15} />
            </HintButton>
            <NoteMenu
              title={title}
              actions={actions}
              onOpenChange={setMenuOpen}
            />
          </div>
        </div>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content
          onCloseAutoFocus={restoreMenuFocus}
          className="dropdown-menu notes-context-menu"
          aria-label={t("文稿操作")}
        >
          <NoteMenuItems actions={actions} context />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
});
