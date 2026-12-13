import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { useLanguage } from "../i18n/language";
import type { WritingRow } from "./writingRows";

export type ResizeImages = (
  sizes: { id: string; width: number | null }[],
) => void;

export function renderWritingRows(
  rows: WritingRow[],
  render: (row: WritingRow, line?: WritingRow[]) => ReactNode,
) {
  const result: ReactNode[] = [];
  for (let i = 0; i < rows.length; i++) {
    const { imageLine } = rows[i];
    if (!imageLine) {
      result.push(render(rows[i]));
      continue;
    }
    const group = [rows[i]];
    const first = rows[i].block;
    while (rows[i + 1]?.imageLine === imageLine) group.push(rows[++i]);
    result.push(
      <div
        className="writing-image-line"
        data-align={"imageAlign" in first ? first.imageAlign : undefined}
        key={"line:" + imageLine}
      >
        {group.map((row) => render(row, group))}
      </div>,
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
  const all = [...line.children] as HTMLElement[];
  const neighbor = all[all.indexOf(section) + side];
  const start = percent(
    section.querySelector<HTMLElement>(".asset-image-content")!,
  );
  const centered = !line.dataset.align;
  const max = neighbor
    ? start + percent(neighbor) - 10
    : 100 -
      all.reduce(
        (total, item) => total + (item === section ? 0 : percent(item)),
        0,
      );
  const total = neighbor ? Math.round(start + percent(neighbor)) : 0;
  const affected = neighbor ? [section, neighbor] : [section];

  let sizes: Parameters<ResizeImages>[0] = [];
  return {
    move(delta: number) {
      if (!delta && !sizes.length) return;
      const width = Math.max(
        10,
        Math.min(
          Math.round(max),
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

export function ImageResizeHandles({ save }: { save: ResizeImages }) {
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
  return ([-1, 1] as const).map((side) => (
    <button
      type="button"
      key={side}
      className="image-resize-handle"
      data-side={side === -1 ? "left" : "right"}
      aria-label={t(side === -1 ? "调整图片左边缘" : "调整图片右边缘")}
      onPointerDown={(e) => {
        if (e.button !== 0 || drag.current) return;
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
