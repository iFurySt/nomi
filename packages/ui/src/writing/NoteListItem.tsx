import { useLanguage } from "../i18n/language";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import * as ContextMenu from "@radix-ui/react-context-menu";
import { ChevronRight, Plus } from "lucide-react";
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
import type { NoteDropPosition } from "./note-drop";
export function NoteListItem({
  note,
  selected,
  onChoose,
  actions,
  depth,
  expanded,
  hasChildren,
  dragging,
  dropPosition,
  dropDepth,
  onToggle,
  repository,
  onIcon,
}: {
  note: CanvasNote;
  repository: CanvasRepository;
  onIcon: ChangeNoteIcon;
  selected: boolean;
  onChoose: () => void;
  actions: NoteActions;
  depth: number;
  expanded: boolean;
  hasChildren: boolean;
  dragging?: boolean;
  dropPosition?: NoteDropPosition;
  dropDepth?: number;
  onToggle?: () => void;
}) {
  const { t } = useLanguage();
  const row = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const active = hovered || keyboardFocus || contextOpen || menuOpen;
  const title = note.title || t("未命名文稿");
  const reveal = useNoteTitleReveal(active, title);
  useEffect(() => {
    if (selected)
      row.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selected]);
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
          style={
            {
              "--note-depth": depth,
              "--note-drop-depth": dropDepth ?? depth,
            } as CSSProperties
          }
          data-note-row={note.id}
          data-selected={selected || undefined}
          data-note-dragging={dragging || undefined}
          data-note-drop={dropPosition}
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
          {onToggle ? (
            <button
              className="notes-row-toggle"
              aria-label={t(expanded ? "Collapse {0}" : "Expand {0}", title)}
              aria-expanded={expanded}
              onClick={onToggle}
            >
              <NoteIcon note={note} repository={repository} />
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          ) : (
            <NoteIconPicker
              note={note}
              repository={repository}
              onChange={onIcon}
            />
          )}
          <button
            className="notes-list-select"
            aria-current={selected ? "page" : undefined}
            aria-label={title}
            onClick={onChoose}
          >
            <span className="notes-title-viewport" ref={reveal.viewport}>
              <span className="notes-title-text" ref={reveal.text}>
                {title}
              </span>
            </span>
          </button>
          <div className="notes-row-actions" ref={reveal.actions}>
            <button
              className="notes-row-add"
              aria-label={t("在{0}下新建文稿", note.title || t("未命名文稿"))}
              title={t("新建子文稿")}
              onClick={actions.onCreate}
            >
              <Plus size={15} />
            </button>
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
}
