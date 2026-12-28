import { ListImage, type ListImages } from "./ListImage";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { useLanguage } from "../i18n/language";
import type { WritingRow } from "./writingRows";

export type ResizeImages = (
  sizes: { id: string; width: number | null }[],
) => void;

export function renderWritingRows(
  rows: WritingRow[],
  render: (row: WritingRow, line?: WritingRow[]) => ReactNode,
  registry?: ListImages,
) {
  const result: ReactNode[] = [];
  for (let i = 0; i < rows.length; i++) {
    const { imageLine, columns } = rows[i];
    if (columns) {
      const group = [rows[i]];
      while (rows[i + 1]?.columns === columns) group.push(rows[++i]);
      result.push(
        <div
          className="writing-columns"
          key={"columns:" + columns[0]}
          style={{ "--column-count": columns.length } as CSSProperties}
        >
          {group.map((row) =>
            row.imageLine ? (
              <div key={row.block.id} className="writing-image-line">
                {render(row, [row])}
              </div>
            ) : (
              render(row)
            ),
          )}
        </div>,
      );
      continue;
    }
    if (!imageLine) {
      result.push(render(rows[i]));
      continue;
    }
    const group = [rows[i]];
    const first = rows[i].block;
    while (rows[i + 1]?.imageLine === imageLine) group.push(rows[++i]);
    const line = (
      <div
        className="writing-image-line"
        data-align={"imageAlign" in first ? first.imageAlign : undefined}
        key={"line:" + imageLine}
      >
        {group.map((row) => render(row, group))}
      </div>
    );
    result.push(
      registry && "imageListItem" in first && first.imageListItem ? (
        <ListImage
          key={first.id}
          id={first.id}
          registry={registry}
          anchor={first.imageListItem}
        >
          {line}
        </ListImage>
      ) : (
        line
      ),
    );
  }
  return result;
}

export function imageStyle(width: number | undefined) {
  return width
    ? ({
        "--image-share": width / 100,
        "--image-fill": "100%",
      } as CSSProperties)
    : undefined;
}

function resizeSession(handle: HTMLElement, side: number, save: ResizeImages) {
  const section = handle.closest<HTMLElement>("[data-writing-block]")!;
  const line = section.parentElement!;
  const gap = parseFloat(getComputedStyle(line).columnGap);
  const unit = (line.clientWidth + gap) / 100;
  const percent = (element: HTMLElement) =>
    (element.getBoundingClientRect().width + gap) / unit;
  const neighbor = section.nextElementSibling as HTMLElement | null;
  const start = percent(
    neighbor
      ? section
      : section.querySelector<HTMLElement>(".asset-image-content")!,
  );
  const centered = !line.dataset.align;
  const total = neighbor ? Math.round(start + percent(neighbor)) : 100;
  const max = neighbor ? total - 10 : total;
  const affected = neighbor ? [section, neighbor] : [section];

  let sizes: Parameters<ResizeImages>[0] = [];
  return {
    move(delta: number) {
      if (!delta && !sizes.length) return;
      const width = Math.max(
        10,
        Math.min(
          max,
          Math.round(
            start + ((side * delta) / unit) * (neighbor || !centered ? 1 : 2),
          ),
        ),
      );
      sizes = affected.map((el, i) => {
        const value = i ? total - width : width;
        el.style.setProperty("--preview-image-share", String(value / 100));
        el.style.setProperty("--preview-image-fill", "100%");
        return { id: el.dataset.writingBlock!, width: value };
      });
    },
    finish(commit: boolean) {
      for (const el of affected) {
        el.style.removeProperty("--preview-image-share");
        el.style.removeProperty("--preview-image-fill");
      }
      if (commit && sizes.length) save(sizes);
    },
  };
}

export function ImageResizeHandles({
  save,
  divider = false,
}: {
  save: ResizeImages;
  divider?: boolean;
}) {
  const { t } = useLanguage();
  const drag = useRef<{
    id: number;
    x: number;
    listeners: AbortController;
    session: ReturnType<typeof resizeSession>;
  } | null>(null);
  function end(commit: boolean) {
    drag.current?.listeners.abort();
    drag.current?.session.finish(commit);
    drag.current = null;
  }
  useEffect(() => () => end(false), []);
  return (divider ? [1] : [-1, 1]).map((side) => (
    <button
      type="button"
      key={side}
      className="image-resize-handle"
      data-side={divider ? "divider" : side === -1 ? "left" : "right"}
      aria-label={
        divider
          ? t("调整相邻图片宽度")
          : t(side === -1 ? "调整图片左边缘" : "调整图片右边缘")
      }
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0 || drag.current) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        const listeners = new AbortController();
        const { signal } = listeners;
        window.addEventListener("blur", () => end(false), { signal });
        window.addEventListener(
          "keydown",
          (event) => {
            if (event.key === "Escape") end(false);
          },
          { signal },
        );
        drag.current = {
          listeners,
          id: e.pointerId,
          x: e.clientX,
          session: resizeSession(e.currentTarget, side, save),
        };
      }}
      onPointerMove={(e) => {
        if (drag.current?.id === e.pointerId)
          drag.current.session.move(e.clientX - drag.current.x);
      }}
      onPointerUp={(e) => {
        if (drag.current?.id === e.pointerId) end(true);
      }}
      onLostPointerCapture={() => end(false)}
      onPointerCancel={() => end(false)}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        e.stopPropagation();
        const session = resizeSession(e.currentTarget, side, save);
        session.move(e.key === "ArrowLeft" ? -10 : 10);
        session.finish(true);
      }}
    />
  ));
}
