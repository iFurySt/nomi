import {
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from "react";

type ImageDrag = {
  start: () => void;
  move: (point: PointerEvent, drop: boolean) => boolean | undefined;
  end: () => void;
};

// Capture on the section only after crossing the threshold. A normal click
// still reaches the preview button, but releasing a drag can't open it.
export function useImageDrag(noteId?: string) {
  const cancel = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => cancel.current?.(), [noteId]);

  return (event: ReactPointerEvent<HTMLElement>, actions: ImageDrag) => {
    if (
      !event.isPrimary ||
      event.button !== 0 ||
      event.pointerType === "touch" ||
      event.ctrlKey
    )
      return;
    const target = event.target as HTMLElement;
    const grip = target.closest(".writing-block-gutter button[draggable]");
    if (!grip && !target.closest(".asset-image-open")) return;
    const section = event.currentTarget;
    const image = section.querySelector<HTMLImageElement>(
      ".asset-image-open img",
    );
    if (!image?.naturalWidth) return;
    if (grip) event.preventDefault(); // Don't start a second, native block drag.
    cancel.current?.();
    const { pointerId, clientX, clientY } = event;
    const controller = new AbortController();
    const options = { signal: controller.signal, capture: true };
    let preview: HTMLElement | undefined;
    let offsetX = 0,
      offsetY = 0;
    let frame = 0;
    let point: PointerEvent;
    const finish = () => {
      controller.abort();
      cancelAnimationFrame(frame);
      cancel.current = undefined;
      if (!preview) return;
      preview.remove();
      section.removeAttribute("data-image-drag");
      actions.end();
    };
    cancel.current = finish;
    function draw() {
      frame = 0;
      if (!preview) return;
      preview.style.transform = `translate3d(${point.clientX - offsetX}px,${point.clientY - offsetY}px,0)`;
      if (actions.move(point, false)) frame = requestAnimationFrame(draw);
    }
    window.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerId !== pointerId) return;
        if (!preview) {
          if (Math.hypot(e.clientX - clientX, e.clientY - clientY) < 5) return;
          section.setPointerCapture(pointerId);
          const rect = image.parentElement!.getBoundingClientRect();
          const scale = Math.min(
            1,
            (window.innerWidth * 0.55) / rect.width,
            (window.innerHeight * 0.55) / rect.height,
          );
          offsetX = grip ? 0 : (clientX - rect.left) * scale;
          offsetY = grip ? 0 : (clientY - rect.top) * scale;
          preview = document.createElement("div");
          preview.style.overflow = "hidden";
          const pixels = image.cloneNode(false) as HTMLImageElement;
          if (!pixels.style.position) {
            pixels.style.width = "100%";
            pixels.style.height = "100%";
          }
          preview.append(pixels);
          preview.setAttribute("aria-hidden", "true");
          preview.className = "writing-image-drag-preview";
          preview.style.width = rect.width * scale + "px";
          preview.style.height = rect.height * scale + "px";
          document.body.append(preview);
          section.dataset.imageDrag = "";
          actions.start();
        }
        point = e;
        if (!frame) frame = requestAnimationFrame(draw);
      },
      options,
    );
    window.addEventListener(
      "pointerup",
      (e) => {
        if (e.pointerId !== pointerId) return;
        try {
          if (preview) actions.move(e, true);
        } finally {
          finish();
        }
      },
      options,
    );
    window.addEventListener(
      "pointercancel",
      (e) => {
        if (e instanceof PointerEvent && e.pointerId === pointerId) finish();
      },
      options,
    );
    section.addEventListener(
      "lostpointercapture",
      (e) => {
        if (e instanceof PointerEvent && e.pointerId === pointerId) finish();
      },
      options,
    );
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape" && preview) {
          e.preventDefault();
          e.stopPropagation();
          finish();
        }
      },
      options,
    );
    window.addEventListener("blur", finish, { signal: controller.signal });
  };
}
