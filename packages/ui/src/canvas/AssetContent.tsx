import { Skeleton, SkeletonGroup } from "../components/Skeleton";
import { imageDimensions } from "./imageDimensions";
import { useLanguage } from "../i18n/language";
import {
  lazy,
  Suspense,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
  useRef,
  useState,
} from "react";
import {
  Download,
  FileText,
  FileCode,
  FileArchive,
  FileSpreadsheet,
  FileImage,
  FileAudio,
  FileVideo,
} from "../components/icons";
import {
  isSvgAsset,
  type CanvasDocument,
  type CanvasBlock,
  type CanvasAsset,
} from "@nomi/core";
import { ImageToolbar, type ImageLineActions } from "../writing/ImageToolbar";
import { WorkspaceContext } from "../workspace-context";
import { applyImage, runImageTool } from "./imageTools";
import { ImageMenu } from "./ImageMenu";
import { ImageResizeHandles, type ResizeImages } from "../writing/ImageLine";
import type { CanvasRepository } from "@nomi/platform";
import { assetPreview } from "./assetPreview";
import { ImageLightbox } from "./ImageLightbox";
import type { CanvasDocumentData } from "./useCanvasDocument";
import "./assets.css";
const PdfPreview = lazy(() => import("./PdfPreview"));

function fileType(meta: CanvasAsset) {
  if (meta.mime === "application/pdf") return [FileText, "PDF"] as const;
  if (/zip|tar|gzip|7z|rar/.test(meta.mime))
    return [FileArchive, "压缩文件"] as const;
  if (/spreadsheet|csv|excel/.test(meta.mime))
    return [FileSpreadsheet, "表格"] as const;
  if (meta.mime.startsWith("image/")) return [FileImage, "图片"] as const;
  if (meta.mime.startsWith("audio/")) return [FileAudio, "音频"] as const;
  if (meta.mime.startsWith("video/")) return [FileVideo, "视频"] as const;
  if (/json|javascript|xml/.test(meta.mime)) return [FileCode, "代码"] as const;
  return [
    FileText,
    meta.name.split(".").at(-1)?.toUpperCase() || "文件",
  ] as const;
}
function size(bytes: number) {
  return bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
function FileCard({
  meta,
  url,
  failed,
}: {
  meta: CanvasAsset;
  url: string;
  failed?: boolean;
}) {
  const { t } = useLanguage();
  const [Icon, type] = fileType(meta);
  return (
    <a
      className="canvas-file asset-file-card"
      href={url || undefined}
      download={meta.name}
      aria-disabled={!url}
      data-preview-fallback={failed || undefined}
    >
      <Icon size={25} />
      <span>
        <strong>{meta.name}</strong>
        <small>
          {type} · {size(meta.bytes)}
          {failed ? " · 无法预览" : ""}
        </small>
      </span>
      <Download size={17} aria-label={t("下载原件")} />
    </a>
  );
}
function Caption({
  value,
  onChange,
  onFocus,
  onBlur,
}: {
  value: string;
  onChange: (value: string) => void;
  onFocus: () => void;
  onBlur: () => void;
}) {
  const { t } = useLanguage();
  const input = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (input.current) {
      input.current.style.height = "auto";
      input.current.style.height = `${input.current.scrollHeight}px`;
    }
  }, [value]);
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width === el.clientWidth) return;
      width = el.clientWidth;
      el.style.height = "auto";
      el.style.height = el.scrollHeight + "px";
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <textarea
      ref={input}
      rows={1}
      autoFocus={!value}
      onFocus={onFocus}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.stopPropagation();
          event.currentTarget.blur();
        }
      }}
      maxLength={2000}
      className="asset-caption"
      aria-label={t("图片说明")}
      placeholder={t("添加图片说明…")}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
    />
  );
}
function TextPreview({
  blob,
  meta,
  url,
}: {
  blob: Blob;
  meta: CanvasAsset;
  url: string;
}) {
  const { t } = useLanguage();
  const [text, setText] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stopped = false;
    void blob
      .text()
      .then((value) => {
        if (!stopped) setText(value);
      })
      .catch(() => {
        if (!stopped) setFailed(true);
      });
    return () => {
      stopped = true;
    };
  }, [blob]);
  if (failed) return <FileCard meta={meta} url={url} failed />;
  return (
    <div className="asset-text-preview">
      <pre>{text ?? t("正在读取…")}</pre>
      <footer>
        <span>{meta.name}</span>
        <a
          href={url}
          download={meta.name}
          aria-label={t("下载 {0}", meta.name)}
        >
          <Download size={15} />
        </a>
      </footer>
    </div>
  );
}
export function AssetContent({
  block,
  document,
  repository,
  onImageResize,
  imageLine,
  edit,
  onCaptionChange,
  onCaptionBlur,
}: {
  block: Extract<CanvasBlock, { type: "image" | "file" }>;
  document: CanvasDocument;
  repository: CanvasRepository;
  edit?: CanvasDocumentData["edit"];
  onImageResize?: ResizeImages;
  imageLine?: ImageLineActions;
  onCaptionChange?: (value: string) => void;
  onCaptionBlur?: () => void;
}) {
  const { t } = useLanguage();
  const meta = document.assets.find((asset) => asset.id === block.asset)!;
  const svg = isSvgAsset(meta);
  const [editingCaption, setEditingCaption] = useState(false);
  const [preview, setPreview] = useState<"view" | "compress" | "resize">();
  const [selected, setSelected] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const download = useRef<HTMLAnchorElement>(null);
  const workspace = useContext(WorkspaceContext);
  const [rotation, setRotation] = useState<AbortController>();
  useEffect(() => () => rotation?.abort(), [rotation]);
  const local = useMemo(
    () => assetPreview(repository, document.id, meta),
    [repository, document.id, meta.id, meta.bytes, meta.sha256, meta.mime, svg],
  );
  const {
    url = "",
    size,
    blob,
    error,
  } = useSyncExternalStore(local.subscribe, local.snapshot) ?? {};
  const [failedUrl, setFailedUrl] = useState<string>();
  const failed = failedUrl === url;
  function openTool(tool: "compress" | "resize") {
    opener.current?.focus({ preventScroll: true });
    setPreview(tool);
  }
  function rotate() {
    if (!edit || !size || !blob || rotation) return;
    const job = new AbortController();
    setRotation(job);
    const fail = (message: string) => {
      if (job.signal.aborted) return;
      setRotation(undefined);
      workspace?.notify(t(message));
    };
    runImageTool(
      blob,
      meta.mime,
      size,
      job.signal,
      "rotate",
      async (image) => {
        try {
          await applyImage(
            { id: block.id, meta, edit },
            image,
            "rotate",
            job.signal,
          );
          if (!job.signal.aborted) setRotation(undefined);
        } catch {
          fail("未能替换图片，原图保持不变。");
        }
      },
      fail,
    );
  }
  if (error)
    return (
      <div className="canvas-asset-error" role="status">
        {meta.name}
        <span>{error}</span>
      </div>
    );
  const caption = block.type === "image" ? block.caption : undefined;
  if (block.type === "image" || svg) {
    const loading = !failed && !size;
    const editable =
      edit &&
      blob &&
      block.type === "image" &&
      ["image/png", "image/jpeg", "image/webp"].includes(meta.mime);
    const hint = loading ? imageDimensions(meta) : undefined;
    return (
      <figure className="canvas-image asset-image">
        <div
          className="asset-image-content"
          data-loading={loading || undefined}
          style={
            loading
              ? {
                  width:
                    block.imageWidth || !onImageResize
                      ? "100%"
                      : (hint?.width ?? "100%"),
                  aspectRatio: hint
                    ? hint.width + " / " + hint.height
                    : "16 / 9",
                }
              : undefined
          }
        >
          {loading && (
            <SkeletonGroup
              label={t("正在读取图片…")}
              className="asset-image-skeleton"
            >
              <Skeleton height="100%" />
            </SkeletonGroup>
          )}
          {url && !failed ? (
            <ImageMenu
              url={url}
              name={meta.name}
              onAddCaption={
                onCaptionChange && !caption
                  ? () => setEditingCaption(true)
                  : undefined
              }
              onReset={
                onImageResize && block.imageWidth !== undefined
                  ? () => onImageResize([{ id: block.id, width: null }])
                  : undefined
              }
            >
              <button
                type="button"
                ref={opener}
                className="asset-image-open"
                aria-pressed={imageLine ? selected : undefined}
                onKeyDown={(event) => {
                  if (
                    imageLine &&
                    selected &&
                    event.key === "Enter" &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    setSelected(false);
                    imageLine.onEnter();
                  }
                }}
                aria-label={t(
                  imageLine && !selected ? "选择图片 {0}" : "预览大图 {0}",
                  meta.name,
                )}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  event.currentTarget.focus();
                  if (imageLine && !selected) setSelected(true);
                  else if (!rotation) setPreview("view");
                }}
              >
                <img
                  draggable={false}
                  src={url}
                  width={size?.width}
                  height={size?.height}
                  alt={caption || meta.name}
                  onLoad={({ currentTarget }) =>
                    local.loaded(url, {
                      width: currentTarget.naturalWidth,
                      height: currentTarget.naturalHeight,
                    })
                  }
                  onError={() => setFailedUrl(url)}
                />
              </button>
            </ImageMenu>
          ) : failed ? (
            <FileCard meta={meta} url={url} failed />
          ) : null}
          {selected && imageLine && !preview && !failed && size && (
            <ImageToolbar
              anchor={opener}
              line={imageLine}
              dismiss={() => setSelected(false)}
              caption={caption}
              onCaption={
                onCaptionChange
                  ? () => {
                      setSelected(false);
                      setEditingCaption(true);
                      opener.current
                        ?.closest("figure")
                        ?.querySelector("textarea")
                        ?.focus();
                    }
                  : undefined
              }
              url={url}
              onDownload={() => download.current?.click()}
              rotating={!!rotation}
              onRotate={editable ? rotate : undefined}
              onCompress={editable ? () => openTool("compress") : undefined}
              onResize={editable ? () => openTool("resize") : undefined}
            />
          )}
          {size && !failed && onImageResize && !imageLine?.grouped && (
            <ImageResizeHandles save={onImageResize} />
          )}
          {url && !loading && (
            <a
              ref={download}
              className="asset-image-download"
              href={url}
              download={meta.name}
              aria-label={t("下载 {0}", meta.name)}
              title={t("下载图片")}
            >
              <Download size={15} />
            </a>
          )}
        </div>
        {onCaptionChange && (caption || editingCaption) ? (
          <figcaption>
            <Caption
              value={caption ?? ""}
              onChange={onCaptionChange}
              onFocus={() => setEditingCaption(true)}
              onBlur={() => {
                setEditingCaption(false);
                onCaptionBlur?.();
              }}
            />
          </figcaption>
        ) : caption ? (
          <figcaption>{caption}</figcaption>
        ) : null}
        {preview && url && blob && size && !failed && (
          <ImageLightbox
            key={meta.id}
            block={block}
            meta={meta}
            url={url}
            size={size}
            blob={blob}
            edit={edit}
            initialTool={preview === "view" ? undefined : preview}
            onToolStarted={() => setPreview("view")}
            onClose={() => setPreview(undefined)}
          />
        )}
      </figure>
    );
  }
  if (!failed && blob && meta.mime === "application/pdf")
    return (
      <Suspense
        fallback={
          <div className="canvas-asset-loading">{t("正在读取 PDF…")}</div>
        }
      >
        <PdfPreview
          blob={blob}
          name={meta.name}
          url={url}
          onError={() => setFailedUrl(url)}
        />
      </Suspense>
    );
  if (
    !failed &&
    blob &&
    meta.bytes <= 256 * 1024 &&
    ["text/plain", "text/markdown", "text/csv", "application/json"].includes(
      meta.mime,
    )
  )
    return <TextPreview blob={blob} meta={meta} url={url} />;
  return <FileCard meta={meta} url={url} failed={failed} />;
}
