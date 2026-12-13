import {
  useEffect,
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
  X,
  LoaderCircle,
} from "lucide-react";
import { CompressImageIcon } from "../components/CompressImageIcon";
import { type CanvasAsset, type CanvasBlock } from "@nomi/core";
import {
  filename,
  formatBytes,
  savings,
  imageFormats as formats,
} from "./imageOutput";
import { Tooltip } from "../components/Tooltip";
import { Modal } from "../components/primitives";
import { useLanguage } from "../i18n/language";
import type { CanvasDocumentData } from "./useCanvasDocument";
import type { ImageSize } from "./imageDimensions";
import { useImageZoom } from "./useImageZoom";
import { ImageMenu } from "./ImageMenu";
import { applyImage, runImageTool } from "./imageTools";
import type { EncodedImage } from "./imageCodec";
import "./image-lightbox.css";

type Choice = EncodedImage & { url: string; thumb: string };
export function ImageLightbox({
  block,
  meta,
  url,
  blob,
  size,
  onClose,
  initialCompress,
  onCompressStarted,
  edit,
}: {
  block: Extract<CanvasBlock, { type: "image" | "file" }>;
  meta: CanvasAsset;
  url: string;
  blob: Blob;
  size: ImageSize;
  onClose: () => void;
  initialCompress?: boolean;
  onCompressStarted?: () => void;
  edit?: CanvasDocumentData["edit"];
}) {
  const { t } = useLanguage();
  const [mode, setMode] = useState<"rotate" | "compress">();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [choices, setChoices] = useState<Choice[]>([]);
  const [preview, setPreview] = useState<Choice>();
  const zoom = useImageZoom(size);
  const [applying, setApplying] = useState(false);
  const active = useRef<AbortController | null>(null);
  const caption = block.type === "image" ? block.caption : undefined;
  const history = block.type === "image" ? block.imageEdit : undefined;
  const tools = edit && block.type === "image" && formats[meta.mime];
  const comparing = mode === "compress";
  function reset() {
    active.current?.abort();
    setApplying(false);
    setMode(undefined);
    setChoices([]);
    setPreview(undefined);
    setWorking(false);
    setError("");
  }
  useEffect(() => {
    if (initialCompress) {
      start("compress");
      onCompressStarted?.();
    }
    return () => active.current?.abort();
  }, []);
  async function apply(
    image: EncodedImage,
    operation: "compress" | "rotate",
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
  function start(operation: "rotate" | "compress") {
    reset();
    if (comparing && operation === "compress") return;
    setMode(operation);
    setWorking(true);
    const job = (active.current = new AbortController());
    const urls: string[] = [];
    job.signal.addEventListener(
      "abort",
      () => urls.forEach((u) => URL.revokeObjectURL(u)),
      { once: true },
    );
    runImageTool(
      blob,
      meta.mime,
      size,
      job.signal,
      operation,
      (data) => {
        if (operation === "rotate") {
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
    );
  }

  const current = formats[meta.mime] + " · " + formatBytes(meta.bytes);
  const compressed = history?.compressed && !comparing;
  const details = compressed
    ? `${formats[history.originalMime]} ${formatBytes(history.originalBytes)} → ${formats[meta.mime]} ${formatBytes(meta.bytes)}`
    : t("压缩图片");
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      hideHeader
      title={meta.name}
      description={t("图片大图预览")}
      overlayClassName="image-veil"
      className="asset-image-lightbox"
    >
      <div className="image-dismiss" aria-hidden="true" onClick={onClose} />
      <button
        type="button"
        data-close
        className="image-close"
        aria-label={t("Close dialog")}
        onClick={onClose}
      >
        <X size={17} />
      </button>
      <div className="image-stage" ref={zoom.stage}>
        <ImageViewport
          zoom={zoom}
          original={
            preview && (
              <ImageMenu url={url} name={meta.name}>
                <img src={url} draggable={false} alt={t("原图")} />
              </ImageMenu>
            )
          }
        >
          <ImageMenu
            url={preview?.url ?? url}
            name={preview ? filename(meta.name, preview.blob.type) : meta.name}
          >
            <img
              src={preview?.url ?? url}
              alt={caption || meta.name}
              draggable={false}
              style={{ aspectRatio: size.width / size.height }}
            />
          </ImageMenu>
        </ImageViewport>
      </div>
      {caption && !comparing && <p className="image-caption">{caption}</p>}
      {error && (
        <p className="image-feedback" role="alert">
          {t(error)}
        </p>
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
                    {formats[blob.type]} ·{" "}
                    {t(quality === "high" ? "高画质" : "均衡")}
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
            <Tooltip label={t("顺时针旋转 90°")}>
              <button
                type="button"
                className="image-rotate"
                aria-label={t("顺时针旋转 90°")}
                disabled={mode === "rotate" || applying || !!preview}
                onClick={() => start("rotate")}
              >
                {mode === "rotate" ? (
                  <LoaderCircle className="image-spin" size={17} />
                ) : (
                  <RotateCwSquare size={18} />
                )}
              </button>
            </Tooltip>
            <Tooltip label={details}>
              <button
                type="button"
                className="image-compress"
                aria-label={t("压缩图片")}
                aria-description={details}
                aria-expanded={comparing}
                disabled={mode === "rotate" || applying}
                onClick={() => start("compress")}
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
            {comparing && (
              <button
                type="button"
                className="image-apply"
                aria-label={t("确认应用")}
                aria-description={t("应用后将替换原图，无法撤销")}
                disabled={!preview || applying}
                onClick={() => {
                  if (preview && active.current)
                    void apply(preview, "compress", active.current.signal);
                }}
              >
                {applying ? (
                  <LoaderCircle className="image-spin" size={16} />
                ) : (
                  <Check size={18} />
                )}
              </button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

// Isolate live comparison updates from the encoding jobs and thumbnail list.
export function ImageViewport({
  initialSplit = 8,
  zoom,
  original,
  children,
}: {
  zoom: ReturnType<typeof useImageZoom>;
  initialSplit?: number;
  original?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  const [split, setSplit] = useState(initialSplit);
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
            aria-label={t("左侧原图，右侧压缩图")}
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
