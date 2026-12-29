import { useEffect, useState } from "react";
import { useBlobUrl } from "../canvas/useBlobUrl";
import { ChevronLeft, ChevronRight, X } from "../components/icons";
import { Modal } from "../components/primitives";
import { ImageViewport, ImageZoomControls } from "../canvas/ImageLightbox";
import { useImageZoom } from "../canvas/useImageZoom";
import { isHeifAsset } from "@nomi/core";
import { decodeHeic } from "../canvas/imageTools";
import { qualityLabel } from "../canvas/imageQuality";
import { formatBytes } from "../canvas/imageOutput";
import { useLanguage } from "../i18n/language";
import { presets, type CompressionRow } from "./noteCompression";

export function BatchImagePreview({
  rows,
  id,
  selection,
  choose,
  open,
  onClose,
}: {
  rows: CompressionRow[];
  id: string;
  selection: ReadonlyMap<string, number>;
  choose: (id: string, index: number) => void;
  open: (id: string) => void;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const available = rows.filter((row) => row.original);
  const index = available.findIndex((row) => row.meta.id === id);
  const row = available[index];
  const step = (direction: number) =>
    open(
      available[(index + direction + available.length) % available.length].meta
        .id,
    );
  useEffect(() => {
    if (!row) {
      onClose();
      return;
    }
    // A dragged divider may still have focus. In the batch viewer arrows browse images.
    const browse = (event: KeyboardEvent) => {
      if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey)
        return;
      const dir =
        event.key === "ArrowRight" || event.key === "ArrowDown"
          ? 1
          : event.key === "ArrowLeft" || event.key === "ArrowUp"
            ? -1
            : 0;
      if (!dir) return;
      event.preventDefault();
      event.stopPropagation();
      step(dir);
    };
    window.addEventListener("keydown", browse, true);
    return () => window.removeEventListener("keydown", browse, true);
  });
  if (!row) return null;
  return (
    <Modal
      open
      hideHeader
      title={row.meta.name}
      overlayClassName="image-veil batch-veil"
      className="asset-image-lightbox batch-lightbox"
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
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
      <Comparison
        key={id}
        row={row}
        selected={selection.get(id)}
        select={(i) => choose(id, i)}
        index={index}
        count={available.length}
        step={step}
      />
    </Modal>
  );
}

function Comparison({
  row,
  selected,
  select,
  index,
  count,
  step,
}: {
  row: CompressionRow;
  selected?: number;
  select: (i: number) => void;
  index: number;
  count: number;
  step: (direction: number) => void;
}) {
  const { t } = useLanguage();
  // Looking at an unselected row must never opt it into the batch.
  const [first] = useState(() => row.options.findIndex(Boolean));
  const current =
    selected !== undefined && row.options[selected] ? selected : first;
  const image = row.options[current]!;
  const zoom = useImageZoom(image);
  // Retain only the compressed source bytes in the table. Materialize
  // full-size pixels for the active comparison and release them on navigation.
  const heif = isHeifAsset(row.meta);
  const [full, setFull] = useState<Blob>();
  useEffect(() => {
    if (!heif || !row.original) return;
    let active = true;
    void decodeHeic(row.original).then(
      (result) => {
        if (active) setFull(result?.blob);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [heif, row.original]);
  const before = useBlobUrl(heif ? full : row.original);
  const after = useBlobUrl(image.blob);
  return (
    <>
      <div className="image-stage" ref={zoom.stage}>
        <ImageViewport
          zoom={zoom}
          initialSplit={50}
          original={
            before && (
              <img
                src={before || undefined}
                draggable={false}
                alt={t("原图")}
              />
            )
          }
        >
          <img src={after || undefined} draggable={false} alt={row.meta.name} />
        </ImageViewport>
      </div>
      <div className="image-tools" role="group" aria-label={t("图片操作")}>
        <button
          type="button"
          disabled={count < 2}
          aria-label={t("上一张图片")}
          onClick={() => step(-1)}
        >
          <ChevronLeft size={18} />
        </button>
        <span aria-live="polite">
          {index + 1} / {count}
        </span>
        <button
          type="button"
          disabled={count < 2}
          aria-label={t("下一张图片")}
          onClick={() => step(1)}
        >
          <ChevronRight size={18} />
        </button>
        <span className="image-tools-divider" />
        <ImageZoomControls zoom={zoom} />
        <span className="image-tools-divider" />
        {presets.map(
          ({ format, quality }, i) =>
            row.options[i] && (
              <button
                key={i}
                type="button"
                className="batch-choice"
                data-preset={i}
                aria-current={current === i}
                aria-pressed={selected === i}
                onClick={() => select(i)}
              >
                <span>
                  {format} · {t(qualityLabel[quality])}
                  <small>{formatBytes(row.options[i]!.blob.size)}</small>
                </span>
              </button>
            ),
        )}
      </div>
    </>
  );
}
