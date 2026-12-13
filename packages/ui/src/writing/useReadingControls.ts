import { useEffect, type RefObject } from "react";

// Only the document pane can enter reading mode. Selection, outline navigation
// and editor focus can all scroll it without a reader gesture.
export function useReadingControls(
  ref: RefObject<HTMLDivElement | null>,
  noteId?: string,
) {
  useEffect(() => {
    const pane = ref.current;
    if (!pane || !noteId) return;
    let previous = pane.scrollTop;
    let travel = 0;
    let gestureUntil = 0;
    const controller = new AbortController();
    const options = { signal: controller.signal, passive: true };
    function reveal() {
      travel = 0;
      gestureUntil = 0;
      pane?.removeAttribute("data-reading");
    }
    function scrolling() {
      gestureUntil = performance.now() + 250;
    }
    pane.addEventListener("wheel", scrolling, options);
    pane.addEventListener("touchmove", scrolling, options);
    pane.addEventListener(
      "scroll",
      () => {
        const y = Math.max(
          0,
          Math.min(pane.scrollTop, pane.scrollHeight - pane.clientHeight),
        );
        const delta = y - previous;
        previous = y;
        if (y <= 2) return reveal();
        if (
          performance.now() > gestureUntil ||
          pane.hasAttribute("data-writing-dragging")
        )
          return;
        if (pane.hasAttribute("data-reading")) {
          travel = Math.min(0, travel + delta);
          if (travel <= -16) reveal();
        } else {
          travel = Math.max(0, travel + delta);
          if (travel >= 48) {
            travel = 0;
            pane.setAttribute("data-reading", "");
          }
        }
      },
      options,
    );
    window.addEventListener(
      "pointermove",
      (event) => {
        if (
          event.pointerType === "mouse" &&
          (event.movementX || event.movementY)
        )
          reveal();
      },
      options,
    );
    for (const event of ["pointerdown", "keydown", "focusin", "beforeinput"]) {
      window.addEventListener(event, reveal, { ...options, capture: true });
    }
    return () => {
      controller.abort();
      reveal();
    };
  }, [ref, noteId]);
}
