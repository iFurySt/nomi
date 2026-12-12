import React, { memo, useMemo } from "react";
import { parseEmbeddedCanvasBlock } from "../../../packages/core/src/canvas/document";
import { CanvasScenePreview } from "../../../packages/ui/src/canvas/CanvasScenePreview";
import { CanvasShapeContent } from "../../../packages/ui/src/canvas/CanvasShapeContent";
import { Markdown } from "../../../packages/ui/src/canvas/Markdown";
import { DrawingSurface } from "../../../packages/ui/src/writing/DrawingSurface";
import { ContentLanguageProvider } from "../../../packages/ui/src/i18n/language";
import { BlockBoundary, InteractivePlayer } from "./interactiveSection";
import { ImageSection } from "./imageSection";
import "./canvasSection.css";

const english = document.documentElement.lang === "en";
const canvasLabel = english ? "Canvas" : "画布";

function SceneItem({ block, assets }) {
  switch (block.type) {
    case "shape":
      return <CanvasShapeContent block={block} />;
    case "drawing":
      return <DrawingSurface block={block} />;
    case "markdown":
      return <Markdown source={block.source} />;
    case "interactive":
      return (
        <div className="manuscript-interactive">
          <InteractivePlayer source={block.program} />
        </div>
      );
    case "note-reference":
      return <span>{block.title || (english ? "Untitled" : "无标题")}</span>;
    case "file":
    case "image": {
      const asset = assets.get(block.asset);
      // The native loader decides which file types can be served as images.
      if (block.type === "file" && !/^image\//i.test(asset.mime) &&
          !/\.(svg|apng|png|jpe?g|webp|gif|hei[cf]|avif|bmp|tiff?)$/i.test(asset.name))
        return <span>{asset.name}</span>;
      return <ImageSection asset={asset} caption={block.caption} />;
    }
  }
}

function Scene({ source }) {
  const { scene, preview } = useMemo(
    () => parseEmbeddedCanvasBlock(JSON.parse(source)),
    [source],
  );
  const blocks = new Map(scene.blocks.map((b) => [b.id, b]));
  const notes = new Map(scene.notes.map((n) => [n.id, n]));
  const assets = new Map(scene.assets.map((a) => [a.id, a]));
  const labels = scene.board.placements.map(({ content }) => {
    const item = blocks.get(content);
    return (
      notes.get(content)?.title ||
      item?.text ||
      item?.title ||
      item?.caption ||
      item?.source?.slice(0, 160) ||
      assets.get(item?.asset)?.name ||
      item?.program?.title
    );
  });
  return (
    <div
      role="img"
      aria-label={[
        canvasLabel,
        scene.title,
        ...labels,
        ...(scene.board.connectors ?? []).map((c) => c.label),
      ]
        .filter(Boolean)
        .join(" · ")}
    >
      <CanvasScenePreview
        scene={scene}
        viewportHeight={preview?.height}
        viewportWidth={preview?.width}
        content={(id) => (
          <div className="canvas-content">
            {(notes.get(id)?.blocks ?? [id]).map((key) => (
              <SceneItem key={key} block={blocks.get(key)} assets={assets} />
            ))}
          </div>
        )}
      />
    </div>
  );
}

export const CanvasSection = memo(function CanvasSection({ source }) {
  return (
    <aside className="manuscript-canvas">
      <ContentLanguageProvider language={english ? "en" : "zh-Hans"}>
        <BlockBoundary
          key={source}
          fallback={
            english ? "Unable to display this canvas." : "此画布暂时无法显示。"
          }
        >
          <Scene source={source} />
        </BlockBoundary>
      </ContentLanguageProvider>
    </aside>
  );
});
