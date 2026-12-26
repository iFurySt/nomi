import { useState, type ReactNode } from "react";
import { Tooltip } from "../components/Tooltip";
import * as ContextMenu from "@radix-ui/react-context-menu";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  CornerDownRight,
  FolderOpen,
  History,
  ListFilter,
  MoreHorizontal,
  Plus,
  Trash2,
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

export function NoteMenuItems({
  actions,
  context = false,
}: {
  actions: NoteActions;
  context?: boolean;
}) {
  const { t } = useLanguage();
  const Menu = context ? ContextMenu : DropdownMenu;
  const { onCreate, onMove, onReveal, onDelete } = actions;
  return (
    <>
      <Menu.Item className="dropdown-item" onSelect={onCreate}>
        <Plus size={15} />
        {t("新建子文稿")}
      </Menu.Item>
      <Menu.Item className="dropdown-item" onSelect={onMove}>
        <CornerDownRight size={15} />
        {t("移动到…")}
      </Menu.Item>
      {onReveal && (
        <>
          <Menu.Item className="dropdown-item" onSelect={() => onReveal(false)}>
            <FolderOpen size={15} />
            {t("在 Finder 中显示")}
          </Menu.Item>
          <Menu.Item className="dropdown-item" onSelect={() => onReveal(true)}>
            <FolderOpen size={15} />
            {t("打开子文稿目录")}
          </Menu.Item>
        </>
      )}
      <Menu.Separator className="workspace-menu-separator" />
      {actions.onHistory && (
        <Menu.Item
          className="dropdown-item note-version-history"
          onSelect={actions.onHistory}
        >
          <History size={15} />
          {t("Version history")}
        </Menu.Item>
      )}
      {actions.onCompress && (
        <Menu.Item
          className="dropdown-item note-compress-images"
          onSelect={actions.onCompress}
        >
          <CompressImageIcon size={15} />
          {t("批量压缩图片…")}
        </Menu.Item>
      )}
      <Menu.CheckboxItem
        className="dropdown-item"
        checked={actions.showProperties}
        onSelect={(event) => event.preventDefault()}
        onCheckedChange={actions.onShowProperties}
      >
        <ListFilter size={15} />
        {t("Show note properties")}
        <span aria-hidden className="writing-menu-switch" />
      </Menu.CheckboxItem>
      <Menu.Separator className="workspace-menu-separator" />
      <Menu.Item className="dropdown-item danger" onSelect={onDelete}>
        <Trash2 size={15} />
        {t("删除文稿")}
      </Menu.Item>
    </>
  );
}

export function NoteMenu({
  actions,
  children,
  title,
  onOpenChange,
}: {
  actions: NoteActions;
  children?: ReactNode;
  title?: string;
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
          align="end"
          collisionPadding={8}
          sideOffset={5}
        >
          {children}
          <NoteMenuItems actions={actions} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
