import * as Popover from "@radix-ui/react-popover";
import { useMemo, useState } from "react";
import {
  readingContent,
  readingPlan,
  readingFormats,
  type CanvasDocument,
  type ReadingFormat,
} from "@nomi/core";
import {
  BookOpen,
  Check,
  Code,
  Download,
  FileText,
  Info,
  Text,
} from "../components/icons";
import { HintButton, Tooltip } from "../components/Tooltip";
import { useLanguage } from "../i18n/language";
import "./article-publishing.css";
import "./note-export.css";

const icons = { html: Code, pdf: FileText, epub: BookOpen, md: Text };
export function NoteExport({
  document: doc,
  profile,
  noteId,
}: {
  document: CanvasDocument;
  profile: string;
  noteId: string;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [format, choose] = useState<ReadingFormat>("epub");
  const [manual, setManual] = useState<boolean>();
  const [details, expand] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const content = useMemo(
    () => (open ? readingContent(doc, noteId) : null),
    [open, doc, noteId],
  );
  const plan =
    content && readingPlan(content, { format, includeOriginals: manual });
  async function save() {
    if (!plan || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await window.nomiDesktop!.exportReading!({
        profile,
        documentId: doc.id,
        noteId,
        revision: doc.revision,
        format,
        includeOriginals: plan.originals,
      });
      if (!response.ok) setError(response.issue);
      else if (!response.canceled) setOpen(false);
    } catch {
      setError("Could not export this note. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Popover.Root
      open={open}
      onOpenChange={(value) => {
        if (busy) return;
        setOpen(value);
        expand(false);
        setManual(undefined);
        setError("");
      }}
    >
      <Tooltip label={t("Export")} side="bottom" hoverOnly>
        <Popover.Trigger className="export-trigger" aria-label={t("Export")}>
          <Download size={16} />
        </Popover.Trigger>
      </Tooltip>
      {content && plan && (
        <Popover.Portal>
          <Popover.Content
            className="dropdown-menu publish-panel export-panel"
            align="end"
            sideOffset={5}
            collisionPadding={10}
            aria-label={t("Export")}
            onOpenAutoFocus={(event) => {
              const radio = (
                event.target as HTMLElement
              ).querySelector<HTMLInputElement>("input[type=radio]:checked");
              if (radio) {
                event.preventDefault();
                radio.focus();
              }
            }}
            onEscapeKeyDown={(event) => {
              if (details) {
                event.preventDefault();
                expand(false);
              }
            }}
          >
            <div role="radiogroup" aria-label={t("Export format")}>
              {readingFormats.map((key) => {
                const Icon = icons[key],
                  zip = readingPlan(content, {
                    format: key,
                    includeOriginals: manual,
                  }).zip;
                return (
                  <div className="publish-entry" key={key}>
                    <label>
                      <input
                        type="radio"
                        name="export-format"
                        value={key}
                        checked={format === key}
                        disabled={busy}
                        onChange={() => {
                          choose(key);
                          setError("");
                        }}
                      />
                      {format === key && (
                        <Check size={12} className="export-check" />
                      )}
                      <span className="publish-mark" data-type={key}>
                        <Icon size={20} />
                      </span>
                      {key === "md" ? "Markdown" : key.toUpperCase()}
                      <span className="publish-action">
                        {zip ? "ZIP" : "." + key}
                      </span>
                    </label>
                  </div>
                );
              })}
            </div>
            {content.staticBlocks > 0 && (
              <small className="publish-notice">
                {t("Interactive blocks and canvases use static summaries.")}
              </small>
            )}
            {error && (
              <small className="publish-notice" role="alert">
                {t(error)}
              </small>
            )}
            <div className="publish-footer">
              {content.files.size > 0 && (
                <label
                  className="export-toggle"
                  title={t(
                    plan.originals
                      ? "Include original files in a ZIP"
                      : "Only file names are included. Images stay in the note.",
                  )}
                >
                  <input
                    type="checkbox"
                    role="switch"
                    checked={plan.originals}
                    disabled={busy}
                    onChange={(e) => {
                      setManual(e.target.checked);
                      setError("");
                    }}
                  />
                  {t("Include files ({0})", content.files.size)}
                </label>
              )}
              <HintButton
                title={t("Export contents")}
                aria-label={t("Export contents")}
                aria-expanded={details}
                onClick={() => expand(!details)}
              >
                <Info size={16} />
              </HintButton>
              <button
                className="publish-submit"
                disabled={busy}
                title={plan.name}
                aria-label={t("Export {0}", plan.name)}
                onClick={() => void save()}
              >
                <Download size={16} />
                {t(busy ? "Exporting…" : "Export")}
              </button>
            </div>
            {details && (
              <div className="export-details" aria-live="polite">
                <b>{plan.name}</b>
                <small>
                  {t("Current note only. No properties or subnotes.")}
                </small>
                {plan.zip && (
                  <ul>
                    {plan.paths.map((path) => (
                      <li key={path}>{path}</li>
                    ))}
                  </ul>
                )}
                {!plan.originals && content.files.size > 0 && (
                  <small>
                    {t(
                      "Names only: {0}",
                      [...content.files.keys()]
                        .map((id) => content.assets.get(id)?.name)
                        .join(", "),
                    )}
                  </small>
                )}
              </div>
            )}
          </Popover.Content>
        </Popover.Portal>
      )}
    </Popover.Root>
  );
}
