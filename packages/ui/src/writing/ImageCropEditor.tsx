import { useLayoutEffect, useRef } from "react";
import type { ImageCrop } from "@nomi/core";
import { useLanguage } from "../i18n/language";
import "./image-crop.css";

const handles = {
  nw: "裁剪左上角",
  n: "裁剪上边缘",
  ne: "裁剪右上角",
  w: "裁剪左边缘",
  move: "移动裁剪框",
  e: "裁剪右边缘",
  sw: "裁剪左下角",
  s: "裁剪下边缘",
  se: "裁剪右下角",
} as const;
type Handle = keyof typeof handles;

function adjust(
  crop: ImageCrop,
  handle: Handle,
  dx: number,
  dy: number,
  bounds: DOMRect,
) {
  const clamp = (v: number, min: number, max: number) =>
    Math.min(max, Math.max(min, v));
  const { left, top, right, bottom } = crop;
  const x = dx / bounds.width;
  const y = dy / bounds.height;
  if (handle === "move") {
    const mx = clamp(x, -left, right);
    const my = clamp(y, -top, bottom);
    return {
      left: left + mx,
      right: right - mx,
      top: top + my,
      bottom: bottom - my,
    };
  }
  // Reopening a small crop in a narrower column must not enlarge it on pointer down.
  const maxX = Math.max(left + right, 1 - 32 / bounds.width);
  const maxY = Math.max(top + bottom, 1 - 32 / bounds.height);
  return {
    left: handle.includes("w") ? clamp(left + x, 0, maxX - right) : left,
    right: handle.includes("e") ? clamp(right - x, 0, maxX - left) : right,
    top: handle.includes("n") ? clamp(top + y, 0, maxY - bottom) : top,
    bottom: handle.includes("s") ? clamp(bottom - y, 0, maxY - top) : bottom,
  };
}

export function ImageCropEditor({
  crop,
  change,
  dismiss,
  onDragChange,
  apply,
}: {
  crop: ImageCrop;
  change: (crop: ImageCrop) => void;
  dismiss?: () => void;
  onDragChange?: (active: boolean) => void;
  apply: () => void;
}) {
  const { t } = useLanguage();
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    id: number;
    handle: Handle;
    crop: ImageCrop;
    x: number;
    y: number;
  } | null>(null);
  const frame = useRef(0);
  useLayoutEffect(() => {
    root.current
      ?.querySelector<HTMLButtonElement>('[data-crop-handle="move"]')
      ?.focus({ preventScroll: true });
    return () => {
      cancelAnimationFrame(frame.current);
      if (drag.current) onDragChange?.(false);
    };
  }, []);
  // Keep the pointer in original-image coordinates while scrolling tall screenshots.
  function move(clientX: number, clientY: number) {
    cancelAnimationFrame(frame.current);
    const d = drag.current;
    const editor = root.current;
    if (!d || !editor) return;
    const rect = editor.getBoundingClientRect();
    change(
      adjust(
        d.crop,
        d.handle,
        clientX - rect.left - d.x,
        clientY - rect.top - d.y,
        rect,
      ),
    );
    const pane = editor.closest<HTMLElement>(".notes-scroll");
    if (!pane || d.handle === "e" || d.handle === "w") return;
    const bounds = pane.getBoundingClientRect();
    const previous = pane.scrollTop;
    if (clientY < bounds.top + 36 && rect.top < bounds.top)
      pane.scrollTop -= 12;
    else if (clientY > bounds.bottom - 36 && rect.bottom > bounds.bottom)
      pane.scrollTop += 12;
    if (pane.scrollTop !== previous)
      frame.current = requestAnimationFrame(() => move(clientX, clientY));
  }
  function cancelDrag() {
    if (!drag.current) return;
    change(drag.current.crop);
    onDragChange?.(false);
    drag.current = null;
  }
  return (
    <div
      ref={root}
      className="image-crop-editor"
      role="group"
      aria-label={t("裁剪图片")}
      onPointerMove={(event) => {
        if (drag.current?.id === event.pointerId)
          move(event.clientX, event.clientY);
      }}
      onPointerUp={(event) => {
        if (drag.current?.id !== event.pointerId) return;
        drag.current = null;
        onDragChange?.(false);
      }}
      onPointerCancel={cancelDrag}
      onLostPointerCapture={cancelDrag}
      onBlur={(event) => {
        // The popover handles focus moving to another element. A direct
        // blur can leave focus on the document with no new focus target.
        if (
          !event.relatedTarget &&
          event.currentTarget.ownerDocument.hasFocus()
        )
          dismiss?.();
      }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className="image-crop-box"
        style={{
          left: crop.left * 100 + "%",
          right: crop.right * 100 + "%",
          top: crop.top * 100 + "%",
          bottom: crop.bottom * 100 + "%",
        }}
      >
        {(Object.keys(handles) as Handle[]).map((handle) => (
          <button
            key={handle}
            type="button"
            data-crop-handle={handle}
            aria-label={t(handles[handle])}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0 || drag.current)
                return;
              event.preventDefault();
              event.stopPropagation();
              const rect = root.current!.getBoundingClientRect();
              drag.current = {
                id: event.pointerId,
                handle,
                crop,
                x: event.clientX - rect.left,
                y: event.clientY - rect.top,
              };
              event.currentTarget.setPointerCapture(event.pointerId);
              onDragChange?.(true);
            }}
            onKeyDown={(event) => {
              const step = event.shiftKey ? 10 : 1;
              const x =
                event.key === "ArrowLeft"
                  ? -step
                  : event.key === "ArrowRight"
                    ? step
                    : 0;
              const y =
                event.key === "ArrowUp"
                  ? -step
                  : event.key === "ArrowDown"
                    ? step
                    : 0;
              if (event.key !== "Enter" && !x && !y) return;
              event.preventDefault();
              event.stopPropagation();
              if (event.key === "Enter") apply();
              else
                change(
                  adjust(
                    crop,
                    handle,
                    x,
                    y,
                    root.current!.getBoundingClientRect(),
                  ),
                );
            }}
          />
        ))}
      </div>
    </div>
  );
}
