import { useEffect, useState } from "react";

const EDGE = 10;
const OPEN_DELAY = 90;
const CLOSE_DELAY = 180;
const popup =
  '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]';

export function useSidebarPeek(enabled: boolean) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setVisible(false);
      return;
    }
    const wide = matchMedia("(width > 600px)");
    let open = false;
    let timer: number | undefined;
    function cancel() {
      window.clearTimeout(timer);
      timer = undefined;
    }
    function dismiss() {
      cancel();
      open = false;
      setVisible(false);
    }
    function leave() {
      if (!open) cancel();
      else timer ??= window.setTimeout(dismiss, CLOSE_DELAY);
    }
    // Observe the pointer without putting an invisible hit target over the
    // document outline or the canvas. A drag across the edge must pass through.
    function track(event: PointerEvent) {
      if (event.pointerType !== "mouse" || !wide.matches) return;
      if (event.buttons) {
        cancel();
        return;
      }
      if (!open) {
        if (event.type !== "pointermove" || event.clientX > EDGE) {
          if (timer !== undefined) cancel();
          return;
        }
        timer ??= window.setTimeout(() => {
          timer = undefined;
          if (
            !document.getElementById("notes-library") ||
            document.querySelector(popup)
          )
            return;
          open = true;
          setVisible(true);
        }, OPEN_DELAY);
        return;
      }
      // Keep the entire destination available while the panel slides in,
      // including the toolbar toggle and menus rendered outside the tree.
      const tree = document.getElementById("notes-library");
      const inMenu =
        event.target instanceof Element && event.target.closest(popup);
      if (inMenu || (tree && event.clientX <= tree.offsetWidth)) cancel();
      else leave();
    }
    function keydown(event: KeyboardEvent) {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !document.querySelector(popup)
      )
        dismiss();
    }
    const controller = new AbortController();
    const { signal } = controller;
    wide.addEventListener("change", dismiss, { signal });
    window.addEventListener("pointermove", track, { capture: true, signal });
    window.addEventListener("pointerdown", cancel, { capture: true, signal });
    window.addEventListener("pointerup", track, { capture: true, signal });
    document.addEventListener("pointerleave", leave, { signal });
    window.addEventListener("blur", dismiss, { signal });
    window.addEventListener("keydown", keydown, { signal });
    return () => {
      cancel();
      controller.abort();
    };
  }, [enabled]);
  return enabled && visible;
}
