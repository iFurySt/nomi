import { PreviewSkeleton } from "./PreviewSkeleton";
import { lazy, Suspense, useState, useRef, type ReactNode } from "react";
import type { CanvasAsset } from "@nomi/core";
import {
  CodeXml,
  Download,
  Eye,
  Maximize2,
  FileSpreadsheet,
  FileArchive,
  FileAudio,
  FileCode,
  FileVideo,
  FileText,
  FileImage,
  Presentation,
  MapPin,
} from "lucide-react";
import { PreviewLightbox } from "./PreviewLightbox";
import { Tooltip } from "../components/Tooltip";
import { useLanguage } from "../i18n/language";
import { fileProvider } from "./previewProvider";
import { DelimitedPreview } from "./DelimitedPreview";
import { ViewModes, type ViewMode } from "./ViewModes";
import "./attachment.css";

const FilePreview = lazy(() => import("./FilePreview"));
const PdfPreview = lazy(() => import("./PdfPreview"));

function fileIcon(kind: string) {
  switch (kind) {
    case "CSV":
    case "TSV":
    case "xlsx":
      return [FileSpreadsheet, "green"] as const;
    case "pdf":
      return [FileText, "red"] as const;
    case "pptx":
      return [Presentation, "orange"] as const;
    case "zip":
    case "7z":
      return [FileArchive, "orange"] as const;
    case "audio":
      return [FileAudio, "purple"] as const;
    case "video":
      return [FileVideo, "purple"] as const;
    case "image":
      return [FileImage, "purple"] as const;
    case "geo":
      return [MapPin, "green"] as const;
    case "json":
    case "code":
      return [FileCode, "blue"] as const;
    default:
      return [FileText, kind ? "blue" : "neutral"] as const;
  }
}
function fileSize(bytes: number) {
  return bytes < 1024
    ? `${bytes} B`
    : bytes < 1048576
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1048576).toFixed(1)} MB`;
}
function FileLabel({
  meta,
  small = false,
  failed = false,
}: {
  meta: CanvasAsset;
  small?: boolean;
  failed?: boolean;
}) {
  const { t } = useLanguage();
  const [Icon, color] = fileIcon(fileProvider.resolve(meta) ?? "");
  const ext =
    meta.name.match(/\.([\w-]{1,12})$/)?.[1].toUpperCase() || meta.mime;
  return (
    <>
      <span className="attachment-icon" data-tone={color}>
        <Icon size={small ? 16 : 22} strokeWidth={1.8} />
      </span>
      <span className="attachment-info">
        <strong title={meta.name}>{meta.name}</strong>
        {!small && (
          <small>
            {ext} · {fileSize(meta.bytes)}
            {failed && " · " + t("无法预览")}
          </small>
        )}
      </span>
    </>
  );
}

export function DownloadLink({ name, url }: { name: string; url: string }) {
  const { t } = useLanguage();
  return (
    <Tooltip label={t("下载 {0}", name)}>
      <a
        className="attachment-action"
        aria-label={t("下载 {0}", name)}
        href={url}
        download={name}
      >
        <Download size={16} />
      </a>
    </Tooltip>
  );
}

export function FileCard({
  meta,
  url,
  failed,
}: {
  meta: CanvasAsset;
  url: string;
  failed?: boolean;
}) {
  const { t } = useLanguage();
  return (
    <a
      className="attachment-card asset-file-card"
      href={url || undefined}
      download={meta.name}
      aria-disabled={!url}
      data-preview-fallback={failed || undefined}
    >
      <FileLabel meta={meta} failed={failed} />
      <span className="attachment-action">
        <Download size={16} aria-label={t("下载原件")} />
      </span>
    </a>
  );
}

function initialView(key: string, canPreview: boolean): ViewMode {
  try {
    const value = localStorage.getItem(key);
    if (value === "Inline" || value === "Card") return value;
  } catch {
    /* Local preferences may be disabled. */
  }
  return canPreview ? "Preview" : "Card";
}

export function Attachment({
  meta,
  url,
  blob,
  storageKey,
  failed,
  onError,
}: {
  meta: CanvasAsset;
  url: string;
  blob: Blob;
  storageKey: string;
  failed: boolean;
  onError: (url: string) => void;
}) {
  const { t } = useLanguage();
  const kind = fileProvider.resolve(meta);
  const available =
    !!kind && !failed && (kind !== "7z" || !!window.nomiPreview);
  const [preferred, setPreferred] = useState(() =>
    initialView(storageKey, available),
  );
  const [full, setFull] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [raw, setRaw] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const mode = !available && preferred === "Preview" ? "Card" : preferred;
  const previewable = available && mode === "Preview";
  const open = () => {
    root.current?.querySelector<HTMLMediaElement>("video,audio")?.pause();
    setFull(true);
  };
  function select(next: ViewMode) {
    if (next === mode) return;
    setPreferred(next);
    root.current?.querySelector<HTMLMediaElement>("video,audio")?.pause();
    try {
      localStorage.setItem(storageKey, next);
    } catch {
      /* Keep the current view for this session. */
    }
  }
  function content(): ReactNode {
    if (!available) return null;
    if (kind === "CSV" || kind === "TSV")
      return (
        <DelimitedPreview
          blob={blob}
          meta={meta}
          format={kind}
          url={url}
          onError={onError}
        />
      );
    if (kind === "pdf")
      return (
        <PdfPreview blob={blob} name={meta.name} onError={() => onError(url)} />
      );
    return (
      <FilePreview
        blob={blob}
        name={meta.name}
        kind={kind}
        url={url}
        raw={raw}
        onError={onError}
      />
    );
  }
  const thumb = <FileLabel meta={meta} small />;
  const toggleLabel = t(raw ? "Preview" : "Source");
  const ToggleIcon = raw ? Eye : CodeXml;
  const rawToggle = kind && ["code", "markdown", "json"].includes(kind) && (
    <Tooltip label={toggleLabel}>
      <button
        type="button"
        className="attachment-action"
        aria-label={toggleLabel}
        onClick={() => setRaw(!raw)}
      >
        <ToggleIcon size={16} aria-hidden="true" />
      </button>
    </Tooltip>
  );
  const view = (
    <Suspense fallback={<PreviewSkeleton code={kind === "code"} />}>
      {content()}
    </Suspense>
  );
  return (
    <div
      ref={root}
      className={"attachment" + (kind === "text" ? " asset-text-preview" : "")}
      data-view={mode}
      role={previewable ? "group" : undefined}
      aria-label={previewable ? meta.name : undefined}
      tabIndex={previewable ? 0 : undefined}
      data-dismissed={full || dismissed || undefined}
      onPointerEnter={() => {
        setDismissed(false);
      }}
      onFocus={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setDismissed(false);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !full) {
          setDismissed(true);
          e.stopPropagation();
        }
      }}
    >
      <div className="attachment-anchor">
        <div className="attachment-dock">
          <div
            className="attachment-tools action-surface action-row"
            role="toolbar"
            aria-label={t("File actions")}
          >
            {available && (
              <Tooltip label={t("Full screen preview")}>
                <button
                  type="button"
                  className="attachment-action"
                  aria-label={t("Full screen preview")}
                  onClick={open}
                >
                  <Maximize2 size={15} />
                </button>
              </Tooltip>
            )}
            {previewable && rawToggle}
            <DownloadLink name={meta.name} url={url} />
            <span className="attachment-rule action-divider" />
            <ViewModes mode={mode} onChange={select} canPreview={available} />
          </div>
        </div>
      </div>
      {mode === "Inline" ? (
        available ? (
          <button type="button" className="attachment-inline" onClick={open}>
            {thumb}
          </button>
        ) : (
          <a className="attachment-inline" href={url} download={meta.name}>
            {thumb}
          </a>
        )
      ) : previewable ? (
        <div className="attachment-preview" data-kind={kind}>
          {view}
        </div>
      ) : available ? (
        <button
          type="button"
          className="attachment-card"
          onClick={open}
          aria-label={t("Preview {0}", meta.name)}
        >
          <FileLabel meta={meta} />
          <Tooltip label={t("Preview")}>
            <span className="attachment-action">
              <Eye size={17} />
            </span>
          </Tooltip>
        </button>
      ) : (
        <FileCard meta={meta} url={url} failed={failed} />
      )}
      {full && available && (
        <PreviewLightbox
          variant="attachment"
          title={meta.name}
          description={t("Full screen preview")}
          onClose={() => setFull(false)}
        >
          <div className="attachment-stage">
            <div
              className="attachment-reader-body"
              data-kind={kind}
              data-canvas-scroll
            >
              {view}
            </div>
          </div>
          <div
            className="attachment-reader-tools"
            role="group"
            aria-label={t("File actions")}
          >
            <FileLabel meta={meta} small />
            <span className="attachment-size">{fileSize(meta.bytes)}</span>
            <span className="image-tools-divider" />
            {rawToggle}
            <DownloadLink name={meta.name} url={url} />
          </div>
        </PreviewLightbox>
      )}
    </div>
  );
}
