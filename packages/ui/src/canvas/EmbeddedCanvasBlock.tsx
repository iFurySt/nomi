import { HintButton } from "../components/Tooltip";
import { useLanguage } from "../i18n/language";
import {
  lazy,
  Suspense,
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  type PointerEvent,
} from "react";
import type { EmbeddedCanvasBlock as Block } from "@nomi/core";
import { CanvasDocumentScope, useCanvasDocument } from "./useCanvasDocument";
import { useEmbeddedCanvas } from "./useEmbeddedCanvas";
import { CanvasScenePreview } from "./CanvasScenePreview";
import { CanvasContent } from "./CanvasContent";
import { Pencil, ZoomIn, ZoomOut, Scan, Download } from "../components/icons";
import { Modal } from "../components/primitives";
let openCanvasWindows = 0;
const Editor = lazy(() =>
  import("../pages/Canvas").then((m) => ({ default: m.CanvasWorkspace })),
);

export function NotePageCanvas({
  profile,
  block,
}: {
  profile: string;
  block: Block;
}) {
  const { t } = useLanguage();
  const parent = useCanvasDocument(profile);
  const data = useEmbeddedCanvas(parent, block);
  const scope = `${profile}:page:${parent.document?.id}:${block.id}`;
  return (
    <CanvasDocumentScope value={data}>
      <Suspense
        fallback={
          <div className="embedded-canvas-loading">{t("正在打开画布…")}</div>
        }
      >
        <Editor profile={scope} pageCanvas />
      </Suspense>
    </CanvasDocumentScope>
  );
}

export function EmbeddedCanvasBlock({
  block,
  profile,
  autoOpen = false,
  noteId,
  onAutoOpened,
  onRemove,
  onInsertParagraph,
}: {
  block: Block;
  profile: string;
  autoOpen?: boolean;
  noteId?: string;
  onAutoOpened?: () => void;
  onRemove?: () => void;
  onInsertParagraph?: () => void;
}) {
  const { t } = useLanguage();
  const parent = useCanvasDocument(profile);
  const data = useEmbeddedCanvas(parent, block);
  const routeOpen = () =>
    !!noteId &&
    location.hash.split("?")[0] === "#/notes" &&
    new URLSearchParams(location.hash.split("?")[1]).get("note") === noteId &&
    new URLSearchParams(location.hash.split("?")[1]).get("canvas") === block.id;
  const [open, setOpen] = useState(routeOpen);
  // A root :has() selector made unrelated editor mutations restyle the whole page.
  useLayoutEffect(() => {
    if (!open) return;
    openCanvasWindows++;
    document.documentElement.dataset.embeddedCanvasOpen = "true";
    return () => {
      if (--openCanvasWindows === 0)
        delete document.documentElement.dataset.embeddedCanvasOpen;
    };
  }, [open]);
  const show = () => {
    if (noteId && !routeOpen()) {
      const base = `#/notes?note=${encodeURIComponent(noteId)}`;
      // Canonicalize the parent entry so Back returns to this exact note.
      history.replaceState(history.state, "", base);
      history.pushState(
        { nomiCanvasReturn: base },
        "",
        `${base}&canvas=${encodeURIComponent(block.id)}`,
      );
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    }
    setOpen(true);
  };
  useEffect(() => {
    if (!noteId) return;
    const changed = () => setOpen(routeOpen());
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, [noteId, block.id]);
  useEffect(() => {
    if (!autoOpen) return;
    show();
    onAutoOpened?.();
  }, [autoOpen, onAutoOpened]);
  const host = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Block["preview"]>();
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const { zoom } = view;
  const setZoom = (value: number) =>
    setView({ zoom: Math.max(0.25, Math.min(3, value)), x: 0, y: 0 });
  useEffect(() => {
    const node = host.current?.querySelector<HTMLElement>(
      ".embedded-canvas-preview",
    );
    if (!node) return;
    // Chromium reports trackpad pinch as Ctrl+wheel. A non-passive listener
    // keeps the gesture local instead of zooming/scrolling the document.
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      event.stopPropagation();
      host.current?.focus({ preventScroll: true });
      window.getSelection()?.removeAllRanges();
      if (
        !block.scene.board.placements.length &&
        !block.scene.board.connectors?.length
      )
        return;
      const rect = node.getBoundingClientRect();
      const x = event.clientX - rect.left - rect.width / 2;
      const y = event.clientY - rect.top - rect.height / 2;
      const delta =
        event.deltaY *
        (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
      setView((before) => {
        const next = Math.max(
          0.25,
          Math.min(
            3,
            before.zoom *
              Math.exp(-Math.max(-100, Math.min(100, delta)) * 0.01),
          ),
        );
        const ratio = next / before.zoom;
        return {
          zoom: next,
          x: x - (x - before.x) * ratio,
          y: y - (y - before.y) * ratio,
        };
      });
    };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  }, [
    block.scene.board.placements.length,
    block.scene.board.connectors?.length,
  ]);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const resize = useRef<{
    pointer: number;
    x: number;
    y: number;
    width: number;
    height: number;
    available: number;
    side: string;
    next?: Block["preview"];
  } | null>(null);
  const preview = draft ?? block.preview;
  const savePreview = (value: Block["preview"]) => {
    const latest = parent.current.current?.blocks.find(
      (b) => b.id === block.id,
    );
    if (latest?.type !== "canvas") return;
    if (JSON.stringify(latest.preview) === JSON.stringify(value)) return;
    parent.endGroup();
    const next = { ...latest };
    if (value) next.preview = value;
    else delete next.preview;
    parent.edit([{ type: "set_canvas", block: next }]);
    parent.endGroup();
  };
  const beginResize = (
    event: PointerEvent<HTMLButtonElement>,
    side: string,
  ) => {
    if (event.button !== 0 || !host.current) return;
    event.preventDefault();
    event.stopPropagation();
    host.current.focus({ preventScroll: true });
    const rect = host.current.getBoundingClientRect();
    resize.current = {
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      width: rect.width,
      height: rect.height - 2,
      available: host.current.parentElement!.clientWidth,
      side,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDraft({ width: block.preview?.width ?? 100, height: rect.height - 2 });
  };
  const moveResize = (event: PointerEvent<HTMLButtonElement>) => {
    const r = resize.current;
    if (!r || r.pointer !== event.pointerId) return;
    const dx = event.clientX - r.x,
      dy = event.clientY - r.y;
    const width = Math.max(
      20,
      Math.min(
        100,
        ((r.width +
          (r.side.includes("e")
            ? dx * 2
            : r.side.includes("w")
              ? -dx * 2
              : 0)) /
          r.available) *
          100,
      ),
    );
    const height = Math.max(
      160,
      Math.min(
        1200,
        r.height + (r.side.includes("s") ? dy : r.side.includes("n") ? -dy : 0),
      ),
    );
    r.next = { width, height };
    setDraft(r.next);
  };
  const finishResize = (commit: boolean) => {
    const next = resize.current?.next;
    resize.current = null;
    setDraft(undefined);
    if (commit && next) savePreview(next);
  };
  const download = async () => {
    setDownloading(true);
    setError("");
    try {
      const document = {
        ...block.scene,
        notes: [
          { id: "note.export", title: block.scene.title, blocks: [block.id] },
        ],
        blocks: [block],
        board: { id: "board.export", placements: [], connectors: [] },
      };
      // The offline reader embeds its own runtime and fonts. Load it on export only.
      const { createNoteArchive, downloadFile } =
        await import("../writing/exportNote");
      const archive = await createNoteArchive(
        document,
        "note.export",
        {
          format: "markdown",
          slug: "canvas",
          date: new Date().toISOString().slice(0, 10),
          lang: "zh",
          tags: [],
        },
        parent.repository,
      );
      downloadFile(archive.bytes, `${block.scene.title || t("画布")}.zip`);
    } catch {
      setError(t("下载失败，请重试"));
    } finally {
      setDownloading(false);
    }
  };
  const close = () => {
    parent.endGroup();
    void parent.flush();
    if (noteId && routeOpen()) {
      const base = `#/notes?note=${encodeURIComponent(noteId)}`;
      if (history.state?.nomiCanvasReturn === base) history.back();
      else location.hash = base;
    }
    setOpen(false);
  };
  const scope = `${profile}:canvas:${parent.document?.id}:${block.id}`;
  return (
    <>
      <div
        ref={host}
        className={`embedded-canvas-block${draft ? " is-resizing" : ""}`}
        style={{ width: `${preview?.width ?? 100}%` }}
        data-embedded-canvas={block.id}
        tabIndex={0}
        role="group"
        aria-label={t("画布，双击编辑")}
        onPointerDown={(event) => {
          if (
            event.button !== 0 ||
            !(event.target instanceof Element) ||
            !event.target.closest(".embedded-canvas-preview")
          )
            return;
          event.preventDefault();
          event.currentTarget.focus({ preventScroll: true });
          window.getSelection()?.removeAllRanges();
        }}
        onDoubleClick={(event) => {
          event.stopPropagation();
          show();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && resize.current) {
            event.preventDefault();
            event.stopPropagation();
            finishResize(false);
            return;
          }
          if (event.target !== event.currentTarget) return;
          if (
            event.nativeEvent.isComposing ||
            event.metaKey ||
            event.ctrlKey ||
            event.altKey
          )
            return;
          if (
            (event.key === "Backspace" || event.key === "Delete") &&
            onRemove
          ) {
            event.preventDefault();
            event.stopPropagation();
            onRemove();
          } else if (event.key === "Enter" && onInsertParagraph) {
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) onInsertParagraph();
          } else if (event.key === " ") {
            event.preventDefault();
            event.stopPropagation();
            show();
          }
        }}
      >
        <div
          className="embedded-canvas-controls"
          onDoubleClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            className="embedded-canvas-toolbar action-surface action-row"
            role="toolbar"
            aria-label={t("画布预览操作")}
          >
            <HintButton type="button" aria-label={t("编辑画布")} onClick={show}>
              <Pencil size={16} />
              <span>{t("编辑")}</span>
            </HintButton>
            <HintButton
              type="button"
              aria-label={t("下载画布")}
              title={t("下载画布")}
              disabled={downloading}
              onClick={() => void download()}
            >
              <Download size={16} />
            </HintButton>
            <span className="embedded-canvas-separator action-divider" />
            <HintButton
              type="button"
              aria-label={t("缩小画布预览")}
              title={t("缩小")}
              disabled={
                zoom <= 0.25 ||
                (!block.scene.board.placements.length &&
                  !block.scene.board.connectors?.length)
              }
              onClick={() => setZoom(zoom - 0.25)}
            >
              <ZoomOut size={17} />
            </HintButton>
            <HintButton
              type="button"
              className="embedded-canvas-zoom"
              aria-label={t("适应画布预览")}
              title={t("适应画布")}
              onClick={() => setZoom(1)}
            >
              {Math.round(zoom * 100)}%
            </HintButton>
            <HintButton
              type="button"
              aria-label={t("放大画布预览")}
              title={t("放大")}
              disabled={
                zoom >= 3 ||
                (!block.scene.board.placements.length &&
                  !block.scene.board.connectors?.length)
              }
              onClick={() => setZoom(zoom + 0.25)}
            >
              <ZoomIn size={17} />
            </HintButton>
            <span className="embedded-canvas-separator action-divider" />
            <HintButton
              type="button"
              aria-label={t("恢复画布自动尺寸")}
              title={t("自动尺寸")}
              onClick={() => {
                setZoom(1);
                savePreview(undefined);
              }}
            >
              <Scan size={17} />
            </HintButton>
          </div>
          {error && (
            <span role="alert" className="embedded-canvas-error">
              {error}
            </span>
          )}
        </div>
        {["nw", "n", "ne", "e", "se", "s", "sw", "w"].map((side) => (
          <button
            key={side}
            type="button"
            className={`embedded-canvas-resize resize-${side}`}
            data-resize={side}
            aria-label={t("调整画布尺寸 {0}", side)}
            tabIndex={-1}
            onDoubleClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => beginResize(e, side)}
            onPointerMove={moveResize}
            onPointerUp={(e) => {
              e.stopPropagation();
              finishResize(true);
            }}
            onPointerCancel={() => finishResize(false)}
            onLostPointerCapture={() => finishResize(false)}
          />
        ))}
        <CanvasScenePreview
          viewportHeight={preview?.height}
          zoom={zoom}
          offset={view}
          scene={block.scene}
          content={(id) => (
            <CanvasContent
              document={block.scene}
              contentId={id}
              profile={scope}
              repository={parent.repository}
              editing={false}
              onEdit={() => {}}
              onAttach={() => {}}
              onInteractive={() => {}}
              endGroup={() => {}}
            />
          )}
        />
      </div>
      {open && (
        <Modal
          open
          title={block.scene.title}
          className="embedded-canvas-modal"
          overlayClassName="embedded-canvas-overlay"
          keepEscape
          hideHeader
          initialFocus=".canvas-viewport"
          onOpenChange={(value) => {
            if (!value) close();
          }}
        >
          <div className="embedded-canvas-window-drag" aria-hidden="true" />
          <CanvasDocumentScope value={data}>
            <Suspense
              fallback={
                <div className="embedded-canvas-loading">
                  {t("正在打开画布…")}
                </div>
              }
            >
              <Editor profile={scope} embedded onClose={close} />
            </Suspense>
          </CanvasDocumentScope>
        </Modal>
      )}
    </>
  );
}
