import { useLanguage } from "../i18n/language";
import { SetSidebarCollapsed } from "../workspace-context";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

const DEFAULT_WIDTH = 260;
const MIN_WIDTH = 160;
const MAC_MIN_WIDTH = 240;
const COLLAPSE_OVERSHOOT = 24;
const MAX_WIDTH = 480;
export function ResizableNotesLayout({
  profile,
  children,
}: {
  profile: string;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  const setCollapsed = useContext(SetSidebarCollapsed);
  const mac = window.nomiDesktop?.platform === "darwin";
  const minimum = mac ? MAC_MIN_WIDTH : MIN_WIDTH;
  const key = `nomi:notes:${profile}:library-width`;
  const [width, setWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(key));
      return Number.isFinite(saved) && saved >= MIN_WIDTH
        ? Math.max(minimum, Math.min(MAX_WIDTH, saved))
        : DEFAULT_WIDTH;
    } catch {
      return DEFAULT_WIDTH;
    }
  });
  const [available, setAvailable] = useState(MAX_WIDTH);
  const [resizing, setResizing] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<
    | {
        x: number;
        width: number;
        preference: number;
        currentWidth: number;
        collapsed: boolean;
      }
    | undefined
  >(undefined);
  const clamp = (value: number) =>
    Math.round(Math.max(minimum, Math.min(MAX_WIDTH, available, value)));
  const save = (value: number) => {
    try {
      localStorage.setItem(key, String(value));
    } catch {
      /* Layout remains usable without storage. */
    }
  };
  // Persist the view as it changes as well as on release: focus loss or app
  // shutdown must not discard an already visible width. Cancellation restores
  // the original preference through the same state path.
  useEffect(() => {
    save(width);
  }, [key, width]);
  useEffect(() => {
    const element = frame.current!;
    const resize = new ResizeObserver(() =>
      setAvailable(Math.max(minimum, element.clientWidth - 360)),
    );
    resize.observe(element);
    return () => resize.disconnect();
  }, [minimum]);
  useEffect(() => {
    if (!resizing) return;
    // The window may lose focus before Chromium delivers the release.
    const finish = () => {
      drag.current = undefined;
      setResizing(false);
    };
    window.addEventListener("blur", finish);
    return () => window.removeEventListener("blur", finish);
  }, [resizing]);
  const shown = clamp(width);
  const resizeTo = (clientX: number) => {
    const active = drag.current;
    if (!active) return;
    const requested = active.width + clientX - active.x;
    // Allow a little overtravel at the minimum. Once closed, require a
    // deliberate drag back to the open edge before revealing the library.
    if (mac && setCollapsed) {
      const collapsed = active.collapsed
        ? requested < minimum
        : requested <= minimum - COLLAPSE_OVERSHOOT;
      if (collapsed !== active.collapsed) {
        active.collapsed = collapsed;
        setCollapsed(collapsed);
      }
    }
    active.currentWidth = clamp(requested);
    setWidth(active.currentWidth);
  };
  const cancelResize = () => {
    if (!drag.current) return;
    if (drag.current.collapsed) setCollapsed?.(false);
    setWidth(drag.current.preference);
    drag.current = undefined;
    setResizing(false);
  };
  const narrow = shown < 208;
  // The window toolbar and document grid share the same clamped divider.
  useLayoutEffect(() => {
    const element = frame.current!;
    const host = element.closest<HTMLElement>(".app-shell") ?? element;
    host.style.setProperty("--notes-library-width", `${shown}px`);
    // A descendant :has() on the shell invalidates the entire editor on
    // textarea updates. Publish the same width condition with the width.
    host.toggleAttribute("data-wide-library", !narrow);
    return () => {
      host.removeAttribute("data-wide-library");
      host.style.removeProperty("--notes-library-width");
    };
  }, [shown, narrow]);
  return (
    <div
      ref={frame}
      className="notes-workspace"
      data-narrow={narrow || undefined}
      data-resizing={resizing || undefined}
    >
      {children}
      <div
        role="separator"
        aria-label={t("调整文稿列表宽度")}
        aria-orientation="vertical"
        tabIndex={0}
        aria-valuemin={minimum}
        aria-valuemax={Math.min(MAX_WIDTH, available)}
        aria-valuenow={shown}
        className="notes-library-resizer"
        onDoubleClick={() => {
          setWidth(DEFAULT_WIDTH);
          save(DEFAULT_WIDTH);
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          drag.current = {
            collapsed: false,
            x: event.clientX,
            width: shown,
            preference: width,
            currentWidth: shown,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
          setResizing(true);
        }}
        onPointerMove={(event) => resizeTo(event.clientX)}
        onPointerUp={(event) => {
          if (!drag.current) return;
          resizeTo(event.clientX);
          save(drag.current.currentWidth);
          drag.current = undefined;
          setResizing(false);
          event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={cancelResize}
        onLostPointerCapture={() => {
          if (drag.current) {
            setWidth(drag.current.currentWidth);
            save(drag.current.currentWidth);
          }
          drag.current = undefined;
          setResizing(false);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && drag.current) {
            cancelResize();
            event.preventDefault();
            return;
          }
          const next =
            event.key === "ArrowLeft"
              ? shown - 16
              : event.key === "ArrowRight"
                ? shown + 16
                : event.key === "Home"
                  ? minimum
                  : event.key === "End"
                    ? available
                    : undefined;
          if (next !== undefined) {
            event.preventDefault();
            setWidth(clamp(next));
            save(clamp(next));
          }
        }}
      />
    </div>
  );
}
