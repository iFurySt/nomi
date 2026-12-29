import { useComposedText } from "../writing/useComposedText";
import { verticalDirection } from "../writing/verticalNavigation";
import { PreviewSkeleton } from "./PreviewSkeleton";
import { Skeleton, SkeletonGroup } from "../components/Skeleton";
import { imageCropLayout } from "./imageCrop";
import { imageDimensions } from "./imageDimensions";
import { useLanguage } from "../i18n/language";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
  useRef,
  useState,
} from "react";
import { Download } from "../components/icons";
import { ImageCropEditor } from "../writing/ImageCropEditor";
import {
  fullImage,
  type ImageCrop,
  isSvgAsset,
  isHeifAsset,
  type CanvasDocument,
  type CanvasBlock,
} from "@nomi/core";
import { ImageToolbar, type ImageLineActions } from "../writing/ImageToolbar";
import { WorkspaceContext } from "../workspace-context";
import { applyImage, runImageTool } from "./imageTools";
import { ImageMenu } from "./ImageMenu";
import { ImageResizeHandles, type ResizeImages } from "../writing/ImageLine";
import type { CanvasRepository } from "@nomi/platform";
import { assetPreview } from "./assetPreview";
import { Attachment, FileCard } from "./Attachment";
import { ImageLightbox } from "./ImageLightbox";
import type { CanvasDocumentData } from "./useCanvasDocument";
import "./assets.css";

// On macOS the first emoji can synchronously resolve multiple platform fonts
// during text insertion. Share one idle lookup across all image captions.
let captionFontScheduled = false;
function prepareCaptionFont() {
  if (
    captionFontScheduled ||
    document.documentElement.dataset.platform !== "darwin" ||
    !window.requestIdleCallback
  )
    return;
  captionFontScheduled = true;
  window.requestIdleCallback(() => {
    const input = document.querySelector(".asset-caption");
    // Avoid adding a cold font lookup to an ongoing edit.
    if (
      !input ||
      document.activeElement?.matches("textarea, input, [contenteditable=true]")
    ) {
      captionFontScheduled = false;
      return;
    }
    const context = document.createElement("canvas").getContext("2d");
    if (!context) return;
    const font = getComputedStyle(input);
    context.font = `${font.fontStyle} ${font.fontWeight} ${font.fontSize} ${font.fontFamily}`;
    context.measureText("😀");
  });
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
  const field = useComposedText(value, onChange, onBlur);
  useEffect(prepareCaptionFont, []);
  useLayoutEffect(() => {
    if (input.current) {
      input.current.style.height = "auto";
      input.current.style.height = `${input.current.scrollHeight}px`;
    }
  }, [field.value]);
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
      {...field}
    />
  );
}
export function AssetContent({
  block,
  document,
  repository,
  onImageResize: resize,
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
  const heif = isHeifAsset(meta) && !!window.nomiPreview?.heic;
  const [editingCaption, setEditingCaption] = useState(false);
  const [preview, setPreview] = useState<"view" | "compress" | "resize">();
  const [draft, setDraft] = useState<ImageCrop>();
  const [selected, setSelected] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const download = useRef<HTMLAnchorElement>(null);
  const workspace = useContext(WorkspaceContext);
  const [rotation, setRotation] = useState<AbortController>();
  useEffect(() => () => rotation?.abort(), [rotation]);
  const local = useMemo(
    () => assetPreview(repository, document.id, meta),
    [repository, document.id, meta.id, meta.bytes, meta.sha256, meta.mime, svg, heif],
  );
  const {
    url = "",
    originalUrl = url,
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
  if (block.type === "image" || svg || heif) {
    // Imported iOS file blocks support viewing, without writing image-only layout fields.
    const onImageResize = block.type === "file" && heif ? undefined : resize;
    const loading = !failed && !size;
    const editable =
      edit &&
      blob &&
      block.type === "image" &&
      ["image/png", "image/jpeg", "image/webp"].includes(meta.mime);
    const hint = size ?? imageDimensions(meta);
    const crop = !draft && !failed ? block.imageCrop : undefined;
    const layout = hint && crop && imageCropLayout(hint, crop);
    function finishCrop(result?: ImageCrop, dismiss = false) {
      setDraft(undefined);
      if (dismiss) setSelected(false);
      else opener.current?.focus({ preventScroll: true });
      if (!result) return;
      const previous = block.imageCrop ?? fullImage;
      const edges = ["left", "top", "right", "bottom"] as const;
      if (edges.some((edge) => result[edge] !== previous[edge])) {
        imageLine?.onCrop(
          edges.every((edge) => result[edge] === 0) ? null : result,
        );
      }
    }
    return (
      <figure className="canvas-image asset-image">
        <div
          className="asset-image-content"
          data-loading={loading || undefined}
          style={
            layout
              ? {
                  width: imageLine
                    ? `var(--preview-image-fill, var(--image-fill, ${layout.width}))`
                    : "100%",
                  aspectRatio: layout.aspectRatio,
                }
              : loading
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
              originalUrl={originalUrl}
              crop={crop}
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
                tabIndex={draft ? -1 : undefined}
                style={
                  layout
                    ? {
                        position: "absolute",
                        inset: 0,
                        width: "100%",
                        height: "100%",
                        overflow: "hidden",
                      }
                    : undefined
                }
                aria-pressed={imageLine ? selected : undefined}
                onKeyDown={(event) => {
                  if (
                    !imageLine ||
                    !selected ||
                    event.nativeEvent.isComposing ||
                    event.defaultPrevented
                  )
                    return;
                  const direction = verticalDirection(event.nativeEvent);
                  if (
                    direction &&
                    !draft &&
                    !preview &&
                    imageLine.onBoundary(direction)
                  ) {
                    event.preventDefault();
                    setSelected(false);
                    return;
                  }
                  if (
                    (event.key === "Backspace" || event.key === "Delete") &&
                    !event.metaKey &&
                    !event.ctrlKey &&
                    !event.altKey &&
                    !draft &&
                    !preview
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    if (!event.repeat) imageLine.onRemove();
                  } else if (event.key === "Enter") {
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
                  style={layout?.pixels}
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
            <FileCard meta={meta} url={originalUrl} failed />
          ) : null}
          {draft && imageLine && !failed && size && (
            <ImageCropEditor
              crop={draft}
              change={setDraft}
              dismiss={() => finishCrop(draft, true)}
              apply={() => finishCrop(draft)}
            />
          )}
          {selected && imageLine && !preview && !failed && size && (
            <ImageToolbar
              anchor={opener}
              line={imageLine}
              dismiss={() => finishCrop(draft, true)}
              crop={draft ?? block.imageCrop}
              onCrop={() => setDraft(block.imageCrop ?? fullImage)}
              onReset={
                block.imageCrop ? () => finishCrop(fullImage) : undefined
              }
              cropping={
                draft
                  ? {
                      apply: () => finishCrop(draft),
                      cancel: () => finishCrop(),
                    }
                  : undefined
              }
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
              onCompress={editable || (heif && edit && blob) ? () => openTool("compress") : undefined}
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
              href={originalUrl}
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
            originalUrl={originalUrl}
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
  if (!blob) return <PreviewSkeleton />;
  const storageKey = `nomi.attachment.view.${document.id}.${block.id}.${meta.id}`;
  return (
    <Attachment
      key={storageKey}
      meta={meta}
      url={url}
      blob={blob}
      storageKey={storageKey}
      failed={failed}
      onError={setFailedUrl}
    />
  );
}
