import { useLanguage } from "../i18n/language";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { observeSections, revealHeadingHit } from "./headingFolds";
import { Pin, PinFilled } from "../components/icons";
import { Tooltip } from "../components/Tooltip";

type Heading = { element: HTMLElement; text: string; level: number };

// The wheel has leading space so even the first title can align with a tick.
// Keep the pin just above that title, including when the list scrolls by hand.
function positionPin(list: HTMLDivElement) {
  list.parentElement!.style.setProperty("--pin-scroll", list.scrollTop + "px");
}

export function WritingOutline({
  scroll,
  profile,
  documentId,
  noteId,
}: {
  scroll: RefObject<HTMLDivElement | null>;
  profile: string;
  documentId: string;
  noteId: string;
}) {
  const preference = JSON.stringify([
    "nomi.outline-pinned",
    profile,
    documentId,
    noteId,
  ]);
  // Reset the pin, hover and animation together when switching notes.
  return (
    <NoteOutline key={preference} preference={preference} scroll={scroll} />
  );
}

function NoteOutline({
  scroll,
  preference,
}: {
  scroll: RefObject<HTMLDivElement | null>;
  preference: string;
}) {
  const { t } = useLanguage();
  const root = useRef<HTMLElement>(null),
    nav = useRef<HTMLDivElement>(null);
  const [pinOrigin, setPinOrigin] = useState<DOMRect | null>(null);
  const [headings, setHeadings] = useState<Heading[]>([]),
    [active, setActive] = useState(0);
  const [open, setOpen] = useState(false),
    [preview, setPreview] = useState<number | null>(null),
    [anchor, setAnchor] = useState<{ index: number; tick: HTMLElement } | null>(
      null,
    ),
    [outlineLimit, setOutlineLimit] = useState(0),
    [paneHeight, setPaneHeight] = useState(0);
  const [pinned, setPinned] = useState(() => {
    try {
      return localStorage.getItem(preference) === "true";
    } catch {
      return false;
    }
  });
  const wide = outlineLimit >= 64;
  const fixed = pinned && wide,
    returning = !fixed && pinOrigin !== null,
    expanded = fixed || open || returning;
  // Hover previews a target without changing the document's reading position.
  const highlighted =
    !fixed && open && preview !== null && headings[preview] ? preview : active;
  const close = () => {
    setOpen(false);
    setPreview(null);
    setAnchor(null);
  };
  useEffect(() => {
    const pane = scroll.current;
    if (!pane) return;
    let frame = 0,
      entries: Heading[] = [],
      visible: number[] = [];
    const track = () => {
      if (!visible.length) return;
      const bounds = pane.getBoundingClientRect();
      const ceiling = bounds.top + 72;
      // Headings follow the article's vertical reading order. Probe only
      // log(n) positions, using live geometry as images/fonts settle.
      let lo = 0,
        hi = visible.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (
          entries[visible[mid]].element.getBoundingClientRect().top <= ceiling
        )
          lo = mid + 1;
        else hi = mid;
      }
      let index = Math.max(0, lo - 1);
      // The final section may be too short to reach the reading line.
      const last = entries[visible[visible.length - 1]];
      if (
        last &&
        pane.scrollTop > 0 &&
        pane.scrollHeight - pane.clientHeight - pane.scrollTop <= 2 &&
        last.element.getBoundingClientRect().top < bounds.bottom
      )
        index = visible.length - 1;
      setActive(visible[index]);
    };
    const scan = () => {
      entries = [
        ...pane.querySelectorAll<HTMLElement>(
          ":is(.tiptap,.writing-protected) :is(h1,h2,h3,h4,h5,h6)",
        ),
      ]
        .filter((heading) => heading.textContent?.trim())
        .map((element) => ({
          element,
          text: element.textContent!.trim(),
          level: Number(element.tagName[1]),
        }));
      visible = entries.flatMap(({ element }, index) =>
        element.closest(".section-hidden") ? [] : [index],
      );
      setHeadings((previous) =>
        previous.length === entries.length &&
        previous.every(
          (heading, i) =>
            heading.element === entries[i].element &&
            heading.text === entries[i].text &&
            heading.level === entries[i].level,
        )
          ? previous
          : entries,
      );
      track();
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(scan);
    };
    // File previews populate in several passes. Their content cannot add
    // outline entries. Track changes to their size after layout instead.
    const observer = new MutationObserver((records) => {
      if (
        records.some(({ target }) => {
          const element =
            target instanceof Element ? target : target.parentElement;
          return !element?.closest(
            ".writing-block-file,.writing-image-line,.writing-block-link",
          );
        })
      )
        schedule();
    });
    observer.observe(pane, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    const measure = () => {
      setPaneHeight(pane.clientHeight);
      const article = pane.querySelector<HTMLElement>(".writing-article");
      if (!article) return;
      // Measure the whole grid, even when the pinned column already takes space.
      const style = getComputedStyle(article);
      const width = (name: string) => parseFloat(style.getPropertyValue(name));
      const scrollbar = pane.offsetWidth - pane.clientWidth;
      const room =
        pane.parentElement!.clientWidth -
        scrollbar -
        width("--prose-width") -
        width("--outline-inset") -
        2 * width("--outline-gap");
      setOutlineLimit(Math.min(220, room));
      track();
    };
    const resize = new ResizeObserver(measure);
    resize.observe(pane.parentElement!);
    resize.observe(pane);
    const article = pane.querySelector<HTMLElement>(".writing-article");
    const stopFolds = article && observeSections(article);
    article?.addEventListener("section-visibility", schedule);
    if (article) resize.observe(article);
    measure();
    pane.addEventListener("scroll", track, { passive: true });
    scan();
    return () => {
      cancelAnimationFrame(frame);
      stopFolds?.();
      article?.removeEventListener("section-visibility", schedule);
      observer.disconnect();
      resize.disconnect();
      pane.removeEventListener("scroll", track);
    };
  }, [scroll]);
  // Hit targets align immediately. The wheel interpolates the shared offset
  // from its current visual position, even if the pointer reverses mid-turn.
  const target = !fixed && anchor ? anchor.index : active;
  useLayoutEffect(() => {
    const list = nav.current;
    if (!expanded || !list) return;
    const item = list.children[target] as HTMLElement | undefined;
    if (!item) return;
    if (!fixed) {
      // After unpinning, the active marker is the return destination.
      const tick =
        anchor?.tick ??
        root.current?.querySelector<HTMLElement>(
          ".writing-outline-rail [data-active]",
        );
      const center = tick
        ? tick.getBoundingClientRect().top +
          tick.offsetHeight / 2 -
          list.getBoundingClientRect().top
        : list.clientHeight / 2;
      list.scrollTop = item.offsetTop + item.offsetHeight / 2 - center;
      list.style.setProperty("--wheel-destination", list.scrollTop + "px");
      positionPin(list);
      return;
    }
    if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
    else if (
      item.offsetTop + item.offsetHeight >
      list.scrollTop + list.clientHeight
    )
      list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight;
  }, [target, expanded, fixed, anchor, paneHeight, headings.length]);
  useLayoutEffect(() => {
    if (!pinOrigin) return;
    const panel = nav.current?.parentElement;
    const pin = panel?.querySelector("header button");
    if (
      !panel ||
      !pin ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setPinOrigin(null);
      return;
    }

    // Move between the two centered layouts from the actual clicked position.
    // On return, keep the backdrop stationary so it never crosses the divider.
    const end = pin.getBoundingClientRect();
    const room = Math.max(0, (paneHeight - panel.offsetHeight) / 2);
    const headerTop = pin.parentElement!.getBoundingClientRect().top;
    const minY =
      Math.max(0, panel.getBoundingClientRect().top - headerTop) - room;
    const dy = Math.max(minY, Math.min(room, pinOrigin.top - end.top));
    const targets = fixed ? [panel] : Array.from(panel.children);
    const slides = targets.map((element) =>
      element.animate(
        [
          { translate: pinOrigin.left - end.left + "px " + dy + "px" },
          { translate: "0 0" },
        ],
        { duration: 180, easing: "ease-out" },
      ),
    );
    slides[0].onfinish = () => setPinOrigin(null);
    return () => {
      for (const slide of slides) slide.cancel();
    };
  }, [fixed, paneHeight, pinOrigin]);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  if (!headings.length) return null;
  const topLevel = Math.min(...headings.map((heading) => heading.level));
  const jump = (heading: Heading) => {
    const pane = scroll.current;
    if (!pane) return;
    revealHeadingHit(heading.element);
    pane.scrollTo({
      top:
        pane.scrollTop +
        heading.element.getBoundingClientRect().top -
        pane.getBoundingClientRect().top -
        48,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  };
  const first = Math.max(0, Math.min(active - 5, headings.length - 12));
  const pinLabel = fixed ? t("取消固定目录") : t("固定目录");
  return (
    <aside
      ref={root}
      className="writing-outline"
      aria-label={t("文稿目录")}
      data-expanded={expanded || undefined}
      data-pinned={fixed || undefined}
      data-returning={returning || undefined}
      style={
        {
          "--outline-limit": outlineLimit + "px",
          "--outline-viewport": paneHeight + "px",
          "--wheel-rows": Math.max(3, Math.min(9, headings.length * 2 - 1)),
        } as React.CSSProperties
      }
      onPointerEnter={(event) => event.pointerType !== "touch" && setOpen(true)}
      onPointerLeave={close}
      onFocusCapture={() => setOpen(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          if (!fixed)
            root.current
              ?.querySelector<HTMLButtonElement>(".writing-outline-rail")
              ?.focus();
          close();
        }
      }}
    >
      <button
        className="writing-outline-rail"
        aria-label={t("展开目录")}
        aria-expanded={expanded}
        onClick={(event) => {
          if (
            event.detail &&
            anchor?.tick === event.target &&
            headings[anchor.index]
          )
            jump(headings[anchor.index]);
          else setOpen(true);
        }}
      >
        {/* Fixed slots. Scrolling changes their attributes, never the rail DOM. */}
        {headings.slice(first, first + 12).map((heading, i) => (
          <span
            key={i}
            data-level={heading.level}
            data-depth={heading.level - topLevel}
            data-active={highlighted === first + i || undefined}
            onPointerEnter={(event) => {
              if (event.pointerType === "touch") return;
              setAnchor({ index: first + i, tick: event.currentTarget });
              setPreview(first + i);
            }}
          />
        ))}
      </button>
      {expanded && (
        <div className="writing-outline-panel">
          {wide && (
            <header>
              <Tooltip label={pinLabel} side="right">
                <button
                  type="button"
                  aria-label={pinLabel}
                  aria-pressed={fixed}
                  onClick={(event) => {
                    const value = !pinned;
                    setPinOrigin(event.currentTarget.getBoundingClientRect());
                    setAnchor(null);
                    setPreview(null);
                    setPinned(value);
                    try {
                      if (value) localStorage.setItem(preference, "true");
                      else localStorage.removeItem(preference);
                    } catch {
                      /* optional view preference */
                    }
                  }}
                >
                  {fixed ? <PinFilled size={14} /> : <Pin size={14} />}
                </button>
              </Tooltip>
            </header>
          )}
          <div
            ref={nav}
            onScroll={
              fixed ? undefined : (event) => positionPin(event.currentTarget)
            }
            role="navigation"
            aria-label={t("章节")}
            style={
              fixed
                ? undefined
                : ({ "--wheel-focus": highlighted } as React.CSSProperties)
            }
          >
            {headings.map((heading, index) => (
              <button
                key={index}
                title={fixed ? heading.text : undefined}
                data-level={heading.level}
                data-depth={heading.level - topLevel}
                aria-current={active === index ? "location" : undefined}
                data-highlighted={highlighted === index || undefined}
                onPointerEnter={(event) => {
                  if (!fixed && event.pointerType !== "touch")
                    setPreview(index);
                }}
                onFocus={(event) => {
                  if (!fixed && event.currentTarget.matches(":focus-visible"))
                    setPreview(index);
                }}
                onClick={() => jump(heading)}
              >
                <span
                  style={
                    fixed
                      ? undefined
                      : ({ "--wheel-index": index } as React.CSSProperties)
                  }
                >
                  {heading.text}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
