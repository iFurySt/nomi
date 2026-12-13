import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import type { ImageSize } from "./imageDimensions";

function bound(offset: number, extent: number, viewport: number) {
  const limit = Math.max(0, (extent - viewport) / 2);
  return Math.max(-limit, Math.min(limit, offset));
}

// Keep the camera independent of the current compression candidate. Panning
// only updates the transform, without re-rendering the toolbar or thumbnails.
export function useImageZoom({ width, height }: ImageSize) {
  // Radix mounts the dialog portal after its parent. Bind once the stage exists.
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const view = useRef({ scale: 1, fit: 1, x: 0, y: 0, w: 0, h: 0 });
  const [percent, setPercent] = useState(100);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);

  function paint(x: number, y: number) {
    const frame = viewport.current!;
    const v = view.current;
    v.x = bound(x, width * v.scale, v.w);
    v.y = bound(y, height * v.scale, v.h);
    frame.style.setProperty(
      "--image-transform",
      `translate3d(${v.x}px, ${v.y}px, 0) scale(${v.scale / v.fit})`,
    );
    frame.toggleAttribute("data-zoom", v.scale > v.fit + 1e-6);
  }

  function zoomTo(scale: number, x = 0, y = 0) {
    const v = view.current;
    const next = Math.min(
      Math.max(8, v.fit * 4),
      Math.max(Math.min(0.1, v.fit / 2), scale),
    );
    const factor = next / v.scale;
    v.scale = next;
    // The divider spans only visible pixels, even when panning a larger image.
    viewport.current!.style.width = Math.min(v.w, width * next) + "px";
    viewport.current!.style.height = Math.min(v.h, height * next) + "px";
    paint(x + (v.x - x) * factor, y + (v.y - y) * factor);
    setPercent(Math.max(1, Math.round(next * 100)));
  }

  useLayoutEffect(() => {
    if (!stage) return;
    const el = stage;
    const dialog = el.closest(".asset-image-lightbox") as HTMLElement;
    function resize() {
      const v = view.current;
      const fitted = v.scale === v.fit;
      v.w = el.clientWidth;
      v.h = el.clientHeight;
      if (!v.w || !v.h) return;
      v.fit = Math.min(v.w / width, v.h / height);
      viewport.current!.style.setProperty(
        "--image-width",
        width * v.fit + "px",
      );
      zoomTo(fitted ? v.fit : v.scale);
    }
    function wheel(event: WheelEvent) {
      if (
        (event.target as Element).closest(
          ".image-choices, .image-tools, .image-caption",
        )
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      const rect = el.getBoundingClientRect();
      const units =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1;
      const delta = event.deltaY * units * (event.ctrlKey ? 0.01 : 0.0025);
      zoomTo(
        view.current.scale * Math.exp(-Math.max(-1, Math.min(1, delta))),
        event.clientX - rect.x - rect.width / 2,
        event.clientY - rect.y - rect.height / 2,
      );
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    dialog.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect();
      dialog.removeEventListener("wheel", wheel);
    };
  }, [stage, width, height]);

  function end(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    delete event.currentTarget.dataset.panning;
  }

  return {
    stage: setStage,
    percent,
    fit: () => zoomTo(view.current.fit),
    actual: () => zoomTo(1),
    step: (factor: number) => zoomTo(view.current.scale * factor),
    viewport: {
      ref: viewport,
      onPointerDown(event: PointerEvent<HTMLDivElement>) {
        const v = view.current;
        if (!event.isPrimary || event.button !== 0 || v.scale <= v.fit) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.dataset.panning = "";
        drag.current = {
          id: event.pointerId,
          x: event.clientX - v.x,
          y: event.clientY - v.y,
        };
      },
      onPointerMove(event: PointerEvent<HTMLDivElement>) {
        const start = drag.current;
        if (start?.id !== event.pointerId) return;
        paint(event.clientX - start.x, event.clientY - start.y);
      },
      onPointerUp: end,
      onPointerCancel: end,
      onLostPointerCapture: end,
    },
  };
}
