import { useEffect, useState, type ReactNode } from "react";
import { Tooltip } from "../components/Tooltip";
import { ArrowUpRight, Link2, Check, Pencil } from "../components/icons";
import { ViewModes, type ViewMode } from "./ViewModes";
import { useLanguage } from "../i18n/language";
import "./attachment.css";
import "./url-preview.css";

export function useLinkView(
  key: string,
  initial: ViewMode,
  restorePreview = false,
) {
  const [mode, setMode] = useState<ViewMode>(() => {
    try {
      const stored = localStorage.getItem(key);
      if (
        stored === "Inline" ||
        stored === "Card" ||
        (restorePreview && stored === "Preview")
      )
        return stored;
    } catch {}
    return initial;
  });
  function select(next: ViewMode) {
    setMode(next);
    // Only restore previews that can be displayed without a network request.
    if (next !== "Preview" || restorePreview)
      try {
        localStorage.setItem(key, next);
      } catch {}
  }
  return [mode, select] as const;
}
export function LinkFrame({
  mode,
  provider,
  canPreview,
  onChange,
  actions,
  previewLabel,
  children,
}: {
  mode: ViewMode;
  provider: string;
  canPreview: boolean;
  onChange: (mode: ViewMode) => void;
  actions?: ReactNode;
  previewLabel?: string;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  const Element = provider === "note" ? "span" : "div";
  const [dismissed, setDismissed] = useState(false);
  return (
    <Element
      className={
        provider === "note" ? "attachment note-reference" : "attachment pv-link"
      }
      data-view={mode}
      data-mode={mode}
      data-provider={provider}
      role={mode === "Preview" ? "group" : undefined}
      aria-label={mode === "Preview" ? previewLabel : undefined}
      tabIndex={mode === "Preview" ? 0 : undefined}
      data-dismissed={dismissed || undefined}
      contentEditable={false}
      onPointerEnter={() => setDismissed(false)}
      onFocus={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setDismissed(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          setDismissed(true);
          e.stopPropagation();
        }
      }}
    >
      <Element className="attachment-anchor">
        <Element className="attachment-dock">
          <Element
            className="attachment-tools action-surface action-row"
            role="toolbar"
            aria-label={t("Link display")}
          >
            {actions && (
              <>
                {actions}
                <span className="action-divider" />
              </>
            )}
            <ViewModes
              mode={mode}
              online
              canPreview={canPreview}
              onChange={onChange}
            />
          </Element>
        </Element>
      </Element>
      {children}
    </Element>
  );
}

export function LinkActions({
  value,
  onEdit,
}: {
  value: string;
  onEdit?: () => void;
}) {
  const { t } = useLanguage();
  const [copy, setCopy] = useState<"Copied" | "Copy failed. Try again.">();
  useEffect(() => {
    if (!copy) return;
    const timer = setTimeout(() => setCopy(undefined), 1800);
    return () => clearTimeout(timer);
  }, [copy]);
  return (
    <>
      <Tooltip label={t("Open original")}>
        <a
          href={value}
          target="_blank"
          rel="noopener noreferrer"
          draggable={false}
          aria-label={t("Open original")}
          className="attachment-action"
        >
          <ArrowUpRight size={17} />
        </a>
      </Tooltip>
      <Tooltip label={t(copy || "Copy link")}>
        <button
          className="attachment-action"
          type="button"
          aria-label={t(copy || "Copy link")}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopy("Copied");
            } catch {
              setCopy("Copy failed. Try again.");
            }
          }}
        >
          {copy === "Copied" ? <Check size={16} /> : <Link2 size={16} />}
        </button>
      </Tooltip>
      {onEdit && (
        <Tooltip label={t("Edit link")}>
          <button
            className="attachment-action"
            type="button"
            aria-label={t("Edit link")}
            onClick={onEdit}
          >
            <Pencil size={15} />
          </button>
        </Tooltip>
      )}
    </>
  );
}
