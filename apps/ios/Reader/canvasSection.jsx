import React, { memo, useMemo } from "react";
import { parseEmbeddedCanvasBlock } from "../../../packages/core/src/canvas/document";
import { CanvasScenePreview } from "../../../packages/ui/src/canvas/CanvasScenePreview";
import { CanvasShapeContent } from "../../../packages/ui/src/canvas/CanvasShapeContent";
import { Markdown } from "../../../packages/ui/src/canvas/Markdown";
import { ContentLanguageProvider } from "../../../packages/ui/src/i18n/language";
import { BlockBoundary, InteractivePlayer } from "./interactiveSection";
import { AttachmentSection } from "./attachmentSection";
import { ImageSection } from "./imageSection";
import "./canvasSection.css";

const english = document.documentElement.lang === "en";
const canvasLabel = english ? "Canvas" : "画布";

function SceneItem({ block, assets, files, blockKey, notify }) {
  switch (block.type) {
    case "shape":
      return <CanvasShapeContent block={block} />;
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
      if (
        block.type === "file" &&
        !/^image\//i.test(asset.mime) &&
        !/\.(svg|apng|png|jpe?g|webp|gif|hei[cf]|avif|bmp|tiff?)$/i.test(
          asset.name,
        )
      ) {
        const file = files?.[block.id];
        if (!file || file.digest !== asset.sha256)
          return <span>{asset.name}</span>;
        return (
          <AttachmentSection
            key={JSON.stringify([blockKey, block.id, file.digest, file.name])}
            section={{
              key: blockKey,
              item: block.id,
              attachment: file,
              fileMode: "preview",
            }}
            notify={notify}
          />
        );
      }
      return (
        <ImageSection
          asset={asset}
          caption={block.caption}
          crop={block.imageCrop}
        />
      );
    }
  }
}

function Scene({ source, files, blockKey, notify }) {
  const { scene, preview } = useMemo(
    () => parseEmbeddedCanvasBlock(JSON.parse(source)),
    [source],
  );
  const blocks = new Map(scene.blocks.map((b) => [b.id, b]));
  const notes = new Map(scene.notes.map((n) => [n.id, n]));
  const assets = new Map(scene.assets.map((a) => [a.id, a]));
  const hasFiles = !!files && Object.keys(files).length > 0;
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
      role={hasFiles ? "group" : "img"}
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
        interactiveContent={hasFiles}
        viewportHeight={preview?.height}
        viewportWidth={preview?.width}
        content={(id) => (
          <div className="canvas-content">
            {(notes.get(id)?.blocks ?? [id]).map((key) => {
              const item = (
                <SceneItem
                  key={key}
                  block={blocks.get(key)}
                  assets={assets}
                  files={files}
                  blockKey={blockKey}
                  notify={notify}
                />
              );
              return hasFiles && !files[key] ? (
                <div key={key} inert style={{ display: "contents" }}>
                  {item}
                </div>
              ) : (
                item
              );
            })}
          </div>
        )}
      />
    </div>
  );
}

export const CanvasSection = memo(function CanvasSection({
  source,
  files,
  blockKey,
  notify,
}) {
  return (
    <aside className="manuscript-canvas">
      <ContentLanguageProvider language={english ? "en" : "zh-Hans"}>
        <BlockBoundary
          key={source}
          fallback={
            english ? "Unable to display this canvas." : "此画布暂时无法显示。"
          }
        >
          <Scene
            source={source}
            files={files}
            blockKey={blockKey}
            notify={notify}
          />
        </BlockBoundary>
      </ContentLanguageProvider>
    </aside>
  );
});
