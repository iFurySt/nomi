import { useLayoutEffect, useState, type RefObject } from "react";
import { flushSync } from "react-dom";

// Each mounted menu listens to document keydown, even when closed. Limit
// the number of live rows while keeping the full hierarchy for navigation.
export function useNoteTreeWindow(
  nav: RefObject<HTMLElement | null>,
  count: number,
) {
  const windowed = count > 80;
  const [view, setView] = useState({
    start: 0,
    end: 48,
    stride: 37,
    gap: 3,
    pinned: [] as string[],
  });
  useLayoutEffect(() => {
    const tree = nav.current;
    const mac = window.nomiDesktop?.platform === "darwin";
    const list = tree?.querySelector<HTMLElement>('[role="tree"]');
    if (!tree || !list || (!windowed && !mac)) return;
    const update = () => {
      const row = tree.querySelector<HTMLElement>("[data-note-row]");
      if (!row || !tree.clientHeight) return;
      // The first row starts below Canvas, the Notes header and any conflicts.
      const offset = list.offsetTop;
      const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
      const stride = row.getBoundingClientRect().height + gap;
      if (!stride) return;
      // Exclude the end drop target itself so resizing it can't change the result.
      if (mac) {
        const rowsHeight = count * stride - gap;
        tree.toggleAttribute(
          "data-rows-fit",
          offset + rowsHeight <= tree.clientHeight,
        );
      }
      if (!windowed) return;
      // Keep the drag source and any open menu or keyboard target mounted
      // even when scrolling a long way past the original viewport.
      const pinned = [
        ...tree.querySelectorAll<HTMLElement>(
          "[data-note-row]:is([data-note-dragging],:focus-within,[data-actions-visible])",
        ),
      ].map((r) => r.dataset.noteRow!);
      const top = tree.scrollTop - offset;
      const start = Math.max(0, Math.floor(top / stride) - 10);
      const end = Math.ceil((top + tree.clientHeight) / stride) + 10;
      setView((old) =>
        old.start === start &&
        old.end === end &&
        old.stride === stride &&
        old.gap === gap &&
        old.pinned.join("/") === pinned.join("/")
          ? old
          : { start, end, stride, gap, pinned },
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(tree);
    observer.observe(list);
    if (windowed) tree.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      tree.removeEventListener("scroll", update);
    };
  }, [nav, windowed, count]);
  const focus = (id?: string) => {
    if (!id) return;
    if (windowed) flushSync(() => setView((old) => ({ ...old, pinned: [id] })));
    const target = [
      ...(nav.current?.querySelectorAll<HTMLElement>("[data-note-row]") || []),
    ].find((row) => row.dataset.noteRow === id);
    target?.querySelector<HTMLButtonElement>(".notes-list-select")?.focus();
  };
  return { focus, view: windowed ? view : undefined };
}
