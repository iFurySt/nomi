import { normalizeMathMarkdown } from "./mathDelimiters";
import { remarkCodeMetadata } from "./codeMetadata";
import { createRoot } from "react-dom/client";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { remarkAlignment } from "./remarkAlignment";
import { remarkMathAlignment } from "./mathSource";
import { remarkTableBreaks } from "./tableMarkdown";
import "./math.css";
import { MarkdownCodeBlock } from "./CodeContent";
import { CanvasShapeContent } from "../canvas/CanvasShapeContent";
import { CanvasScenePreview } from "../canvas/CanvasScenePreview";
import {
  parseCanvasDocument,
  noteAssetFile,
  noteFileId,
  type CanvasDocument,
  type NoteBlock,
  requireNoteBlock,
} from "@nomi/core";
import { DilPlayer as Experiment } from "../dil/DilPlayer";
import "katex/dist/katex.min.css";
import "./article-runtime.css";
function PublishedBlock({
  block,
  doc,
}: {
  block: NoteBlock;
  doc: CanvasDocument;
}) {
  return (
    <>
      {block.type === "markdown" ? (
        <ReactMarkdown
          remarkPlugins={[
            remarkGfm,
            remarkMath,
            remarkMathAlignment,
            remarkAlignment,
            remarkTableBreaks,
            remarkCodeMetadata,
          ]}
          rehypePlugins={[rehypeKatex]}
          components={{
            pre: MarkdownCodeBlock,
            img: ({ alt }) => <span>{alt}（图片请查看原文附件）</span>,
            a: ({ href, children }) => (
              <a href={href} rel="noreferrer">
                {children}
              </a>
            ),
          }}
        >
          {normalizeMathMarkdown(block.source)}
        </ReactMarkdown>
      ) : block.type === "canvas" ? (
        <CanvasScenePreview
          viewportHeight={block.preview?.height}
          viewportWidth={block.preview?.width}
          scene={block.scene}
          content={(id) => {
            const note = block.scene.notes.find((n) => n.id === id);
            return (
              <div className="canvas-content">
                {(note?.blocks ?? [id]).map((id) => {
                  const child = block.scene.blocks.find((b) => b.id === id)!;
                  return child.type === "shape" ? (
                    <CanvasShapeContent key={id} block={child} />
                  ) : (
                    <PublishedBlock key={id} block={child} doc={block.scene} />
                  );
                })}
              </div>
            );
          }}
        />
      ) : block.type === "interactive" ? (
        <Experiment program={block.program} />
      ) : block.type === "note-reference" ? (
        <p>{block.title || "未命名文稿"}（文稿引用，请在 Nomi 中打开）</p>
      ) : (
        <>
          {block.type === "image" ? (
            <figure className="article-image">
              <img
                alt={doc.assets.find((a) => a.id === block.asset)!.name}
                src={noteAssetFile(
                  doc.assets.find((a) => a.id === block.asset)!,
                )}
              />
              {block.caption && <figcaption>{block.caption}</figcaption>}
            </figure>
          ) : (
            <a
              download
              href={noteAssetFile(
                doc.assets.find((a) => a.id === block.asset)!,
              )}
            >
              {doc.assets.find((a) => a.id === block.asset)!.name}
            </a>
          )}
        </>
      )}
    </>
  );
}

try {
  const payload = JSON.parse(
    document.getElementById("nomi-article")!.textContent!,
  );
  const doc = parseCanvasDocument(payload.document);
  const note = doc.notes[0];
  const blocks = note.blocks
    .filter((id) => !payload.block || id === payload.block)
    .map((id) => requireNoteBlock(doc.blocks.find((b) => b.id === id)!));
  createRoot(document.getElementById("root")!).render(
    <article className="published-note">
      {!payload.block && <h1>{note.title}</h1>}
      {blocks.map((block) => (
        <section key={block.id} id={noteFileId(block.id)}>
          <PublishedBlock block={block} doc={doc} />
        </section>
      ))}
    </article>,
  );
} catch {
  document.getElementById("root")!.textContent = "无法打开此文稿。";
}
