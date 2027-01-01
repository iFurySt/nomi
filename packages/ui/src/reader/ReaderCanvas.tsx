import { useMemo, useRef, useState, type ReactNode } from "react";
import { Maximize2, Minus, Plus } from "../components/icons";
import {
  parseEmbeddedCanvasBlock,
  type CanvasBlock,
  type CanvasDocument,
} from "@nomi/core";
import { CanvasScenePreview } from "../canvas/CanvasScenePreview";
import { CanvasShapeContent } from "../canvas/CanvasShapeContent";
import { Modal } from "../components/primitives";
import { useLanguage } from "../i18n/language";
import type { Block } from "./index";

export type PublicScene = Pick<CanvasDocument, "board" | "notes"> & {
  blocks: (
    | Extract<CanvasBlock, { type: "shape" }>
    | { id: string; type: Exclude<Block["type"], undefined>; body: Block }
  )[];
};

export function ReaderCanvas({
  data,
  preview,
  content,
}: {
  data: PublicScene;
  preview?: { width: number; height: number };
  content: (block: Block) => ReactNode;
}) {
  const { language } = useLanguage();
  const [full, setFull] = useState(false);
  // Only geometry, labels and shapes use the document validator. Media content
  // has public handles instead of private document assets.
  const scene = useMemo(
    () =>
      parseEmbeddedCanvasBlock({
        type: "canvas",
        id: "canvas",
        ...(preview ? { preview } : {}),
        scene: {
          ...data,
          id: "scene",
          title: "",
          schema: "nomi-document-ir/draft-1",
          revision: 1,
          assets: [],
          blocks: data.blocks.map((b) =>
            b.type === "shape" ? b : { type: "markdown", source: "", id: b.id },
          ),
        },
      }).scene,
    [data, preview],
  );
  const zh = language === "zh-Hans";
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | undefined>(undefined);
  const change = (factor: number) =>
    setView((v) => {
      const zoom = Math.max(0.5, Math.min(10, v.zoom * factor));
      return { zoom, x: (v.x * zoom) / v.zoom, y: (v.y * zoom) / v.zoom };
    });
  const picture = (
    <div
      className="reader-canvas"
      data-full={full}
      onPointerDown={(e) => {
        if (
          !e.isPrimary ||
          e.button !== 0 ||
          (e.target as HTMLElement).closest(
            "button,input,textarea,select,a,.reader-card",
          )
        )
          return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX - view.x, y: e.clientY - view.y };
      }}
      onLostPointerCapture={() => (drag.current = undefined)}
      onPointerMove={(e) => {
        const start = drag.current;
        if (start && e.currentTarget.hasPointerCapture(e.pointerId))
          setView({ ...view, x: e.clientX - start.x, y: e.clientY - start.y });
      }}
    >
      <CanvasScenePreview
        scene={scene}
        viewportHeight={
          full ? Math.max(180, innerHeight - 130) : preview?.height
        }
        viewportWidth={full ? undefined : preview?.width}
        zoom={view.zoom}
        offset={view}
        interactiveContent
        content={(id) => {
          const note = scene.notes.find((n) => n.id === id);
          return (
            <div className="canvas-content">
              {(note?.blocks ?? [id]).map((k) => {
                const b = data.blocks.find((child) => child.id === k)!;
                return b.type === "shape" ? (
                  <CanvasShapeContent key={k} block={b} />
                ) : (
                  <div
                    key={k}
                    className="reader-card"
                    data-selectable-content=""
                  >
                    {content(b.body)}
                  </div>
                );
              })}
            </div>
          );
        }}
      />
      <div className="reader-controls action-surface action-row">
        <button
          aria-label={zh ? "缩小" : "Zoom out"}
          onClick={() => change(0.8)}
        >
          <Minus size={16} />
        </button>
        <button
          aria-label={zh ? "重置视图" : "Reset view"}
          onClick={() => setView({ zoom: 1, x: 0, y: 0 })}
        >
          {Math.round(view.zoom * 100)}%
        </button>
        <button
          aria-label={zh ? "放大" : "Zoom in"}
          onClick={() => change(1.25)}
        >
          <Plus size={16} />
        </button>
        {!full && (
          <button
            aria-label={zh ? "全屏查看画布" : "Full screen canvas"}
            onClick={() => setFull(true)}
          >
            <Maximize2 size={16} />
          </button>
        )}
      </div>
    </div>
  );
  return full ? (
    <Modal
      open
      onOpenChange={setFull}
      title={zh ? "画布" : "Canvas"}
      className="reader-canvas-dialog"
    >
      {picture}
    </Modal>
  ) : (
    picture
  );
}
