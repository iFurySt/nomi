import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Tooltip } from "../components/Tooltip";
import * as ContextMenu from "@radix-ui/react-context-menu";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  ChevronRight,
  CornerDownRight,
  FileText,
  FolderOpen,
  History,
  ListFilter,
  MoreHorizontal,
  Plus,
  Trash2,
  type WorkspaceIcon,
} from "../components/icons";
import { CompressImageIcon } from "../components/CompressImageIcon";
import { useLanguage } from "../i18n/language";

export type NoteActions = {
  onCreate: () => void;
  onMove: () => void;
  onDelete: () => void;
  onHistory?: () => void;
  onCompress?: () => void;
  onReveal?: (children: boolean) => void;
  showProperties: boolean;
  onShowProperties: (visible: boolean) => void;
};

// A dialog opened by a menu item owns focus as the menu unmounts.
export function restoreMenuFocus(event: Event) {
  if (document.querySelector('[role="dialog"][data-state="open"]'))
    event.preventDefault();
}

// Radix handles vertical movement and typeahead. The icon row also supports left/right.
function moveShortcut(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  const items = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'),
  );
  const current = items.indexOf(document.activeElement as HTMLElement);
  if (current < 0) return;
  event.preventDefault();
  const step = event.key === "ArrowRight" ? 1 : -1;
  items[(current + step + items.length) % items.length].focus();
}

export function NoteMenuItems({
  actions,
  context = false,
  compact = false,
  children,
}: {
  actions: NoteActions;
  context?: boolean;
  compact?: boolean;
  children?: ReactNode;
}) {
  const { t } = useLanguage();
  const Menu = context ? ContextMenu : DropdownMenu;
  const { onCreate, onMove, onReveal, onDelete, onHistory, onCompress } =
    actions;
  function command(
    label: string,
    Icon: WorkspaceIcon,
    run: () => void,
    className = "",
    size = 15,
  ) {
    const item = (
      <Menu.Item
        className={("dropdown-item " + className).trim()}
        textValue={label}
        onSelect={run}
      >
        <Icon size={compact ? 18 : size} />
        {compact ? <span className="sr-only">{label}</span> : label}
      </Menu.Item>
    );
    return compact ? (
      <Tooltip label={label} side="bottom">
        {item}
      </Tooltip>
    ) : (
      item
    );
  }
  const organize = (
    <>
      {command(t("新建子文稿"), Plus, onCreate)}
      {command(t("移动到…"), CornerDownRight, onMove)}
    </>
  );
  const tools = (
    <>
      {onHistory &&
        command(
          t("Version history"),
          History,
          onHistory,
          "note-version-history",
        )}
      {onCompress &&
        command(
          t("批量压缩图片…"),
          CompressImageIcon,
          onCompress,
          "note-compress-images",
          16,
        )}
    </>
  );
  const finder = onReveal && (
    <>
      <Menu.Item className="dropdown-item" onSelect={() => onReveal(false)}>
        {compact ? <FileText size={15} /> : <FolderOpen size={15} />}
        {t("在 Finder 中显示")}
      </Menu.Item>
      <Menu.Item className="dropdown-item" onSelect={() => onReveal(true)}>
        <FolderOpen size={15} />
        {t("打开子文稿目录")}
      </Menu.Item>
    </>
  );
  return (
    <>
      {compact ? (
        <>
          <DropdownMenu.Group
            className="note-menu-shortcuts"
            onKeyDown={moveShortcut}
          >
            {organize}
            {tools}
          </DropdownMenu.Group>
          <Menu.Separator className="workspace-menu-separator" />
          {children}
          {finder && (
            <DropdownMenu.Sub>
              <DropdownMenu.SubTrigger className="dropdown-item note-finder-trigger">
                <FolderOpen size={16} /> Finder <ChevronRight size={14} />
              </DropdownMenu.SubTrigger>
              <DropdownMenu.Portal>
                <DropdownMenu.SubContent
                  className="dropdown-menu note-finder-menu"
                  aria-label="Finder"
                  sideOffset={10}
                  collisionPadding={8}
                >
                  {finder}
                </DropdownMenu.SubContent>
              </DropdownMenu.Portal>
            </DropdownMenu.Sub>
          )}
        </>
      ) : (
        <>
          {children}
          {organize}
          {finder}
          <Menu.Separator className="workspace-menu-separator" />
          {tools}
        </>
      )}
      <Menu.CheckboxItem
        className="dropdown-item"
        aria-label={t("Show note properties")}
        checked={actions.showProperties}
        onSelect={(event) => event.preventDefault()}
        onCheckedChange={actions.onShowProperties}
      >
        <ListFilter size={compact ? 16 : 15} />
        {t(compact ? "Properties" : "Show note properties")}
        <span aria-hidden className="writing-menu-switch" />
      </Menu.CheckboxItem>
      <Menu.Separator className="workspace-menu-separator" />
      <Menu.Item
        className="dropdown-item danger"
        aria-label={t("删除文稿")}
        onSelect={onDelete}
      >
        <Trash2 size={compact ? 16 : 15} />
        {t(compact ? "Delete" : "删除文稿")}
      </Menu.Item>
    </>
  );
}

export function NoteMenu({
  actions,
  children,
  title,
  compact = false,
  onOpenChange,
}: {
  actions: NoteActions;
  children?: ReactNode;
  title?: string;
  compact?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const trigger = (
    <DropdownMenu.Trigger asChild>
      <button
        className={title ? "notes-row-menu" : "icon-button notes-page-menu"}
        aria-label={title ? t("{0}的操作", title) : t("文稿操作")}
      >
        <MoreHorizontal size={title ? 16 : 19} />
      </button>
    </DropdownMenu.Trigger>
  );
  return (
    <DropdownMenu.Root
      modal={false}
      onOpenChange={(next) => {
        setOpen(next);
        onOpenChange?.(next);
      }}
    >
      {window.nomiDesktop?.platform === "darwin" ? (
        <Tooltip
          label={t("文稿操作")}
          side={title ? "top" : "bottom"}
          hoverOnly
          disabled={open}
        >
          {trigger}
        </Tooltip>
      ) : (
        trigger
      )}
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          onCloseAutoFocus={restoreMenuFocus}
          className="dropdown-menu notes-context-menu"
          data-compact={compact || undefined}
          align="end"
          collisionPadding={8}
          sideOffset={5}
        >
          <NoteMenuItems actions={actions} compact={compact}>
            {children}
          </NoteMenuItems>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
