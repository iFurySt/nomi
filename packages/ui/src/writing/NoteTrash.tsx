import { useLanguage } from "../i18n/language";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Trash2, X } from "lucide-react";

export interface DeletionNotice {
  key: string;
  id: string;
  title: string;
  saving: boolean;
}
interface ToastActions {
  onView: () => void;
  onUndo: (item: DeletionNotice) => Promise<void>;
  onDismiss: (key: string) => void;
}

export function DeletedNoteToasts({
  items,
  ...actions
}: ToastActions & { items: DeletionNotice[] }) {
  const { t } = useLanguage();
  if (!items.length) return null;
  return createPortal(
    <div className="deletion-toasts" aria-label={t("文稿删除提示")}>
      {items.map((item) => (
        <DeletedNoteToast key={item.key} item={item} {...actions} />
      ))}
    </div>,
    document.body,
  );
}

function DeletedNoteToast({
  item,
  onUndo,
  onDismiss,
  onView,
}: ToastActions & { item: DeletionNotice }) {
  const { t } = useLanguage();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [undoing, setUndoing] = useState(false);
  useEffect(() => {
    if (item.saving || undoing || hovered || focused || leaving) return;
    const timer = window.setTimeout(() => setLeaving(true), 5500);
    return () => window.clearTimeout(timer);
  }, [item.saving, undoing, hovered, focused, leaving]);
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => onDismiss(item.key), 150);
    return () => window.clearTimeout(timer);
  }, [leaving, item.key, onDismiss]);
  return (
    <div
      className="note-deleted-toast"
      data-leaving={leaving || undefined}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => setFocused(e.currentTarget.contains(e.relatedTarget))}
    >
      <Trash2 size={16} aria-hidden="true" />
      <span role="status" title={item.title}>
        「{item.title}」{item.saving ? t("正在移入回收站…") : t("已移入回收站")}
      </span>
      <button onClick={onView}>{t("查看")}</button>
      <button
        className="toast-undo"
        disabled={undoing}
        onClick={async () => {
          setUndoing(true);
          try {
            await onUndo(item);
          } finally {
            setUndoing(false);
          }
        }}
      >
        {t("撤销")}
      </button>
      <button
        className="toast-dismiss"
        aria-label={t("关闭删除提示")}
        onClick={() => setLeaving(true)}
      >
        <X size={15} />
      </button>
    </div>
  );
}
