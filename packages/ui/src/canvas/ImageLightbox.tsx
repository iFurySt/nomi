import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
} from "react";
import {
  Check,
  ChevronsLeftRight,
  ZoomIn,
  ZoomOut,
  RotateCwSquare,
  Scaling,
  ArrowRight,
  LoaderCircle,
} from "../components/icons";
import { CompressImageIcon } from "../components/CompressImageIcon";
import {
  heifMime,
  resizeDimensions,
  type CanvasAsset,
  type CanvasBlock,
  type ReplaceImage,
} from "@nomi/core";
import {
  filename,
  formatBytes,
  savings,
  imageFormats as formats,
} from "./imageOutput";
import { Tooltip } from "../components/Tooltip";
import { PreviewLightbox } from "./PreviewLightbox";
import { useLanguage } from "../i18n/language";
import type { CanvasDocumentData } from "./useCanvasDocument";
import type { ImageSize } from "./imageDimensions";
import { useImageZoom } from "./useImageZoom";
import { imageCropLayout } from "./imageCrop";
import { ImageMenu } from "./ImageMenu";
import { applyImage, decodeHeic, runImageTool } from "./imageTools";
import { qualityLabel } from "./imageQuality";
import type { EncodedImage } from "./imageCodec";

type Preview = EncodedImage & { url: string };
type Choice = Preview & { thumb: string };
export function ImageLightbox({
  block,
  meta,
  url: displayUrl,
  originalUrl,
  blob,
  size: displaySize,
  onClose,
  initialTool,
  onToolStarted,
  edit,
}: {
  block: Extract<CanvasBlock, { type: "image" | "file" }>;
  meta: CanvasAsset;
  url: string;
  originalUrl: string;
  blob: Blob;
  size: ImageSize;
  onClose: () => void;
  initialTool?: "compress" | "resize";
  onToolStarted?: () => void;
  edit?: CanvasDocumentData["edit"];
}) {
  const { t } = useLanguage();
  const [mode, setMode] = useState<ReplaceImage["operation"]>();
  const longest = Math.max(displaySize.width, displaySize.height);
  const [edge, setEdge] = useState(() =>
    String(longest > 1920 ? 1920 : Math.max(1, Math.round(longest / 2))),
  );
  const target = useMemo(
    () =>
      /^\d+$/.test(edge)
        ? resizeDimensions(displaySize, Number(edge))
        : undefined,
    [edge, displaySize],
  );
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [choices, setChoices] = useState<Choice[]>([]);
  const [preview, setPreview] = useState<Preview>();
  const [full, setFull] = useState<ImageSize & { url: string }>();
  const url = full?.url ?? displayUrl;
  const size = full ?? displaySize;
  // Pixel tools compare whole files. Ordinary viewing uses the block's visible bounds.
  const crop =
    mode === "compress" || mode === "resize" ? undefined : block.imageCrop;
  const layout = crop && imageCropLayout(size, crop);
  const zoom = useImageZoom(layout?.rect ?? size);
  const [applying, setApplying] = useState(false);
  const active = useRef<AbortController | null>(null);
  const caption = block.type === "image" ? block.caption : undefined;
  const history = block.type === "image" ? block.imageEdit : undefined;
  const heif = heifMime(meta);
  const tools =
    edit &&
    (heif
      ? !!window.nomiPreview?.heic
      : block.type === "image" && formats[meta.mime]);
  const comparing = mode === "compress";
  const resizing = mode === "resize";
  const busy = applying || (working && !comparing);
  function reset() {
    active.current?.abort();
    setApplying(false);
    setMode(undefined);
    setChoices([]);
    setFull(undefined);
    setPreview(undefined);
    setWorking(false);
    setError("");
  }
  useEffect(() => {
    if (initialTool) {
      toggle(initialTool);
      onToolStarted?.();
    }
    return () => active.current?.abort();
  }, []);
  async function apply(
    image: EncodedImage,
    operation: ReplaceImage["operation"],
    signal: AbortSignal,
  ) {
    if (!edit || signal.aborted || applying) return;
    setApplying(true);
    try {
      await applyImage({ id: block.id, meta, edit }, image, operation, signal);
    } catch {
      if (!signal.aborted) {
        reset();
        setError("未能替换图片，原图保持不变。");
      }
    }
  }
  function toggle(tool: "resize" | "compress") {
    if (tool === mode) return reset();
    if (tool === "compress") return start("compress");
    reset();
    setMode(tool);
  }

  // Each requested size owns its worker and its temporary preview URL.
  useEffect(() => {
    if (!resizing || !target) return;
    const job = (active.current = new AbortController());
    let url: string | undefined;
    const timer = setTimeout(() => {
      runImageTool(
        blob,
        meta.mime,
        size,
        job.signal,
        { resize: target },
        (image) => {
          url = URL.createObjectURL(image.blob);
          setPreview({ ...image, url });
        },
        setError,
      );
    }, 150);
    return () => {
      clearTimeout(timer);
      job.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [resizing, target, blob, meta.mime, size]);

  function confirmPreview() {
    if (preview && active.current && !busy)
      void apply(
        preview,
        resizing ? "resize" : "compress",
        active.current.signal,
      );
  }

  async function start(operation: "rotate" | "compress") {
    reset();
    setMode(operation);
    setWorking(true);
    const job = (active.current = new AbortController());
    const urls: string[] = [];
    job.signal.addEventListener(
      "abort",
      () => urls.forEach((u) => URL.revokeObjectURL(u)),
      { once: true },
    );
    const input = heif
      ? await decodeHeic(blob).catch(() => undefined)
      : undefined;
    if (job.signal.aborted) return;
    if (heif && !input) {
      reset();
      setError("这张 HEIC 图片无法安全压缩，已保留原图。");
      return;
    }
    if (input) {
      const url = URL.createObjectURL(input.blob);
      urls.push(url);
      setFull({ url, width: input.width, height: input.height });
    }
    runImageTool(
      input?.blob ?? blob,
      input?.blob.type ?? meta.mime,
      input ?? size,
      job.signal,
      operation,
      (data) => {
        if (operation !== "compress") {
          void apply(data, operation, job.signal);
          return;
        }
        const url = URL.createObjectURL(data.blob);
        const thumb = URL.createObjectURL(data.thumbnail ?? data.blob);
        urls.push(url, thumb);
        setChoices((prev) => [...prev, { ...data, url, thumb }]);
      },
      (message) => {
        reset();
        setError(message);
      },
      () => setWorking(false),
      input?.heicBytes,
    );
  }

  const current = formats[heif ?? meta.mime] + " · " + formatBytes(meta.bytes);
  const compressed = history?.compressed && !comparing && !resizing;
  const details = compressed
    ? `${formats[history.originalMime]} ${formatBytes(history.originalBytes)} → ${formats[meta.mime]} ${formatBytes(meta.bytes)}`
    : t("压缩图片");
  return (
    <PreviewLightbox
      variant="image"
      title={meta.name}
      description={t("图片大图预览")}
      onClose={onClose}
    >
      <div className="image-stage" ref={zoom.stage}>
        <ImageViewport
          zoom={zoom}
          initialSplit={resizing ? 50 : 8}
          comparisonLabel={
            resizing ? t("左侧原图，右侧调整尺寸后的图片") : undefined
          }
          original={
            preview && (
              <ImageMenu url={url} originalUrl={originalUrl} name={meta.name}>
                <img src={url} draggable={false} alt={t("原图")} />
              </ImageMenu>
            )
          }
        >
          <ImageMenu
            crop={crop}
            url={preview?.url ?? url}
            originalUrl={preview?.url ?? originalUrl}
            name={preview ? filename(meta.name, preview.blob.type) : meta.name}
          >
            {layout ? (
              <div
                className="image-preview-crop"
                style={{ aspectRatio: layout.aspectRatio }}
              >
                <img
                  src={url}
                  alt={caption || meta.name}
                  draggable={false}
                  style={layout.pixels}
                />
              </div>
            ) : (
              <img
                src={preview?.url ?? url}
                alt={caption || meta.name}
                draggable={false}
                style={{ aspectRatio: size.width / size.height }}
              />
            )}
          </ImageMenu>
        </ImageViewport>
      </div>
      {caption && !comparing && !resizing && (
        <p className="image-caption">{caption}</p>
      )}
      {error && (
        <p className="image-feedback" role="alert">
          {t(error)}
        </p>
      )}
      {resizing && (
        <section
          className="image-choices image-resize-options"
          aria-label={t("调整图片尺寸")}
        >
          <label>
            {t("最长边")}
            <span>
              <input
                type="text"
                inputMode="numeric"
                autoFocus
                value={edge}
                aria-label={t("最长边")}
                aria-invalid={!target}
                aria-describedby="image-resize-result"
                readOnly={busy}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  active.current?.abort();
                  setPreview(undefined);
                  setError("");
                  setEdge(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!e.repeat) confirmPreview();
                  }
                }}
              />
              px
            </span>
          </label>
          <output id="image-resize-result" aria-live="polite">
            {target ? (
              <>
                <span>
                  {size.width} × {size.height}
                  <small>{formatBytes(blob.size)}</small>
                </span>
                <ArrowRight size={14} aria-label="→" />
                <span>
                  <strong>
                    {target.width} × {target.height}
                  </strong>
                  <small>
                    {preview ? formatBytes(preview.blob.size) : "—"}
                  </small>
                </span>
              </>
            ) : (
              t("请输入小于 {0} 的正整数", longest)
            )}
          </output>
        </section>
      )}
      {comparing && (
        <section className="image-choices" aria-label={t("压缩图片")}>
          <header>
            <span>
              {size.width} × {size.height}
            </span>
            <span role="status">
              {working ? (
                <LoaderCircle className="image-spin" size={14} />
              ) : null}
              {!choices.length &&
                (working ? t("正在本机压缩…") : t("没有更小的候选图"))}
            </span>
          </header>
          <div className="image-options">
            <button
              type="button"
              className="image-original"
              aria-pressed={!preview}
              disabled={applying}
              onClick={() => setPreview(undefined)}
            >
              <img src={url} alt="" draggable={false} />
              <span>
                {t("原图")}
                <small>{current}</small>
              </span>
            </button>
            {choices.map((choice) => {
              const { blob, quality, url } = choice;

              return (
                <button
                  type="button"
                  key={url}
                  data-quality={quality}
                  data-mime={blob.type}
                  aria-pressed={preview === choice}
                  disabled={applying}
                  onClick={() => setPreview(choice)}
                >
                  <img src={choice.thumb} alt="" draggable={false} />
                  <span>
                    {formats[blob.type]} · {t(qualityLabel[quality])}
                    <small>
                      {formatBytes(blob.size)}{" "}
                      <em>{savings(meta.bytes, blob.size)}</em>
                    </small>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
      <div className="image-tools" role="group" aria-label={t("图片操作")}>
        <ImageZoomControls zoom={zoom} />
        {tools && (
          <>
            <span className="image-tools-divider" />
            {!heif && (
              <>
                <Tooltip label={t("顺时针旋转 90°")}>
                  <button
                    type="button"
                    className="image-rotate"
                    aria-label={t("顺时针旋转 90°")}
                    disabled={busy || !!preview}
                    onClick={() => start("rotate")}
                  >
                    {mode === "rotate" ? (
                      <LoaderCircle className="image-spin" size={17} />
                    ) : (
                      <RotateCwSquare size={18} />
                    )}
                  </button>
                </Tooltip>
                <Tooltip label={t("调整图片尺寸")}>
                  <button
                    type="button"
                    className="image-resize"
                    aria-label={t("调整图片尺寸")}
                    aria-expanded={resizing}
                    disabled={busy || longest <= 1}
                    onClick={() => toggle("resize")}
                  >
                    <Scaling size={17} />
                  </button>
                </Tooltip>
              </>
            )}
            <Tooltip label={details}>
              <button
                type="button"
                className="image-compress"
                aria-label={t("压缩图片")}
                aria-description={details}
                aria-expanded={comparing}
                disabled={busy}
                onClick={() => toggle("compress")}
              >
                <CompressImageIcon size={17} />
                {compressed && (
                  <span className="image-saved">
                    {history.originalBytes > meta.bytes
                      ? savings(history.originalBytes, meta.bytes)
                      : t("已压缩")}
                  </span>
                )}
              </button>
            </Tooltip>
            {(comparing || resizing) && (
              <button
                type="button"
                className="image-apply"
                aria-label={t("确认应用")}
                aria-description={t("应用后将替换原图，无法撤销")}
                title={t("应用后将替换原图，无法撤销")}
                disabled={busy || !preview}
                onClick={confirmPreview}
              >
                {busy || (resizing && target && !preview && !error) ? (
                  <LoaderCircle className="image-spin" size={16} />
                ) : (
                  <Check size={18} />
                )}
              </button>
            )}
          </>
        )}
      </div>
    </PreviewLightbox>
  );
}

// Isolate live comparison updates from the encoding jobs and thumbnail list.
export function ImageViewport({
  initialSplit = 8,
  comparisonLabel,
  zoom,
  original,
  children,
}: {
  zoom: ReturnType<typeof useImageZoom>;
  initialSplit?: number;
  comparisonLabel?: string;
  original?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  const [position, setSplit] = useState<number>();
  const split = position ?? initialSplit;
  const drag = useRef({ left: 0, width: 0 });
  const move = (value: number) => setSplit(Math.min(100, Math.max(0, value)));
  return (
    <div
      className="image-viewport"
      {...zoom.viewport}
      style={
        original ? ({ "--split": split + "%" } as CSSProperties) : undefined
      }
    >
      <div className="image-layer">{children}</div>
      {original && (
        <>
          <div className="image-layer image-before">{original}</div>
          <div
            className="image-compare"
            role="slider"
            tabIndex={0}
            aria-label={comparisonLabel ?? t("左侧原图，右侧压缩图")}
            aria-valuenow={Math.round(split)}
            onPointerDown={(event) => {
              event.stopPropagation();
              if (!event.isPrimary || event.button !== 0) return;
              const handle = event.currentTarget;
              const { width } = handle.parentElement!.getBoundingClientRect();
              drag.current = {
                left: event.clientX - (width * split) / 100,
                width,
              };
              handle.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId))
                return;
              move(
                (100 * (event.clientX - drag.current.left)) /
                  drag.current.width,
              );
            }}
            onKeyDown={(event) => {
              const step = event.shiftKey ? 10 : 1;
              switch (event.key) {
                case "ArrowRight":
                case "ArrowUp":
                  move(split + step);
                  break;
                case "ArrowLeft":
                case "ArrowDown":
                  move(split - step);
                  break;
                case "Home":
                  move(0);
                  break;
                case "End":
                  move(100);
                  break;
                default:
                  return;
              }
              event.preventDefault();
              event.stopPropagation();
            }}
          >
            <ChevronsLeftRight aria-hidden="true" size={18} />
          </div>
        </>
      )}
    </div>
  );
}

export function ImageZoomControls({
  zoom,
}: {
  zoom: ReturnType<typeof useImageZoom>;
}) {
  const { t } = useLanguage();
  return (
    <>
      {" "}
      <Tooltip label={t("缩小")}>
        <button
          type="button"
          className="image-zoom-out"
          aria-label={t("缩小")}
          onClick={() => zoom.step(0.8)}
        >
          <ZoomOut size={18} />
        </button>
      </Tooltip>
      <Tooltip label={t("适应窗口")}>
        <button
          type="button"
          className="image-fit"
          aria-label={t("适应窗口")}
          onClick={zoom.fit}
        >
          {zoom.percent}%
        </button>
      </Tooltip>
      <Tooltip label={t("放大")}>
        <button
          type="button"
          className="image-zoom-in"
          aria-label={t("放大")}
          onClick={() => zoom.step(1.25)}
        >
          <ZoomIn size={18} />
        </button>
      </Tooltip>
      <Tooltip label={t("实际大小")}>
        <button
          type="button"
          className="image-actual"
          aria-label={t("实际大小")}
          onClick={zoom.actual}
        >
          <span>1:1</span>
        </button>
      </Tooltip>
    </>
  );
}
