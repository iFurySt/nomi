import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** Keep slots for scrolling, but release decoded pages outside the reading window. */
export function PageStream({
  count,
  className,
  renderPage,
  ratio,
  busy,
}: {
  count: number;
  className: string;
  renderPage: (index: number) => ReactNode;
  ratio?: number;
  busy?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  // Allocate long documents in batches so an untrusted page count cannot
  // cause an unbounded initial render.
  const [limit, setLimit] = useState(512);
  const length = Math.min(count, limit);
  const [visible, setVisible] = useState<Set<number>>(() => new Set([0]));
  useLayoutEffect(() => {
    const el = root.current!;
    const observer = new IntersectionObserver(
      (entries) => {
        // Record actual extents before unmounting, including mixed-size pages.
        for (const { target, isIntersecting } of entries) {
          const slot = target as HTMLElement;
          if (
            isIntersecting &&
            length < count &&
            Number(slot.dataset.page) >= length - 16
          )
            setLimit(length + 512);
          if (!isIntersecting && slot.firstElementChild) {
            slot.style.setProperty("--page-height", slot.offsetHeight + "px");
            slot.style.setProperty(
              "--page-ratio",
              slot.clientWidth + " / " + Math.max(1, slot.clientHeight),
            );
          }
        }
        setVisible((prev) => {
          const next = new Set(prev);
          for (const { target, isIntersecting } of entries) {
            const index = Number((target as HTMLElement).dataset.page) - 1;
            if (isIntersecting) next.add(index);
            else next.delete(index);
          }
          return next;
        });
      },
      { root: el, rootMargin: "360px 0px" },
    );
    for (const slot of el.children) observer.observe(slot);
    return () => observer.disconnect();
  }, [count, length]);
  return (
    <div
      ref={root}
      className={"page-stream " + className}
      data-canvas-scroll
      aria-busy={busy}
    >
      {Array.from({ length }, (_, i) => (
        <div
          key={i}
          className="page-slot"
          data-page={i + 1}
          style={
            ratio
              ? { aspectRatio: "var(--page-ratio, " + ratio + ")" }
              : undefined
          }
        >
          {visible.has(i) ? renderPage(i) : null}
        </div>
      ))}
    </div>
  );
}
