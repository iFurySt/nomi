import { createHash } from "node:crypto";
import { strToU8, zipSync } from "fflate";
import {
  readingContent,
  readingPlan,
  assetExtension,
  rasterMime,
  isHeifMime,
  isSvgAsset,
  portableTableMarkdown,
  recordTable,
  type CanvasAsset,
  type CanvasDocument,
  type NoteBlock,
  type ImageCrop,
  type ReadingOptions,
} from "../../../core/src/canvas/index";
import { epub, inline, standalone, type Figure, type Fonts } from "./book";
import {
  href,
  interactiveSummary,
  label,
  publicText,
  readingMarkup,
  xml,
} from "./markup";

export type ReadingIO = {
  asset: (a: CanvasAsset) => Promise<Uint8Array>;
  fonts: () => Promise<Fonts>;
  print: (html: string) => Promise<Uint8Array>;
  convert: (
    bytes: Uint8Array,
    crop?: ImageCrop,
    svg?: boolean,
  ) => Promise<Uint8Array>;
};
export async function exportReading(
  doc: CanvasDocument,
  noteId: string,
  options: ReadingOptions,
  io: ReadingIO,
) {
  const { format } = options;
  const content = readingContent(doc, noteId);
  const { title, assets } = content;
  const plan = readingPlan(content, options);
  const archive: Record<string, Uint8Array> = Object.create(null);
  const illustrations = new Map<string, Figure>();
  const md = format === "md";
  const { chapters, render } = readingMarkup();
  const output: string[] = [];
  async function read(asset: CanvasAsset) {
    const bytes = await io.asset(asset);
    if (
      bytes.length !== asset.bytes ||
      createHash("sha256").update(bytes).digest("hex") !== asset.sha256
    )
      throw Error("Attachment verification failed.");
    return bytes;
  }
  function prose(source: string) {
    const text = publicText(portableTableMarkdown(source));
    output.push(md ? text : render(text));
  }
  if (plan.originals) {
    for (const [id, path] of content.files)
      archive[path] = await read(assets.get(id)!);
  }
  async function write(blocks: NoteBlock[]) {
    let figures: string[] = [],
      used = 0,
      align = "center";
    function flush() {
      if (!figures.length) return;
      output.push(
        `<div class="row" style="text-align:${align}">${figures.join("")}</div>`,
      );
      figures = [];
      used = 0;
    }
    for (const b of blocks) {
      if (!content.images.has(b)) flush();
      if (b.type === "markdown") {
        // Linked rows must never copy properties from other notes.
        const source = b.records
          ? recordTable({
              ...b.records,
              rows: b.records.rows.filter((row) => !("noteId" in row)),
            })
          : b.source;
        prose(source);
      } else if (b.type === "note-reference") {
        output.push(md ? label(b.title) : `<p>${xml(b.title)}</p>`);
      } else if (b.type === "interactive") {
        prose(interactiveSummary(b.program));
      } else if (b.type === "canvas") {
        const placed = new Map(b.scene.blocks.map((item) => [item.id, item]));
        output.push(
          md
            ? "**画布 · 静态摘要**"
            : "<p><strong>画布 · 静态摘要</strong></p>",
        );
        const shown = new Set<string>();
        for (const p of [...b.scene.board.placements].sort(
          (a, b) => a.y - b.y || a.x - b.x,
        )) {
          const child = placed.get(p.content);
          if (!child || shown.has(child.id)) continue;
          shown.add(child.id);
          if (child.type === "shape") prose(label(child.text || child.shape));
          else await write([child]);
        }
      } else if (b.type === "file" && !content.images.has(b)) {
        const path = content.files.get(b.asset)!;
        const name = assets.get(b.asset)!.name;
        const link = plan.originals && (format === "html" || md);
        if (md)
          output.push(link ? `[${label(name)}](${href(path)})` : label(name));
        else
          output.push(
            `<p>${link ? `<a download="" href="${xml(href(path))}">${xml(name)}</a>` : xml(name)}</p>`,
          );
      } else {
        const asset = assets.get(b.asset)!;
        let bytes = await read(asset);
        const svg = isSvgAsset(asset);
        let mime = rasterMime(bytes);
        if (
          !svg &&
          (!mime ||
            (mime !== asset.mime &&
              !(isHeifMime(mime) && isHeifMime(asset.mime))))
        )
          throw Error("Invalid image.");
        if (svg || b.imageCrop || isHeifMime(mime) || mime === "image/avif") {
          bytes = await io.convert(bytes, b.imageCrop, svg);
          mime = rasterMime(bytes);
          if (mime !== "image/png") throw Error("Invalid image.");
        }
        if (!mime) throw Error("Invalid image.");
        const path = content.images.get(b)!;
        const caption = b.type === "image" ? (b.caption ?? "") : "";
        let src = href(path);
        if (plan.externalImages) archive[path] = bytes;
        else if (format === "epub") {
          src = `images/fig${illustrations.size + 1}.${assetExtension(mime)}`;
          illustrations.set(src, { mime, bytes });
        } else src = inline(mime, bytes);
        if (md) {
          output.push(
            `![${label(caption || asset.name)}](${src})` +
              (caption ? `\n\n*${label(caption)}*` : ""),
          );
        } else {
          const width = b.imageWidth ?? 100;
          if (used + width > 100 || b.imageListItem) flush();
          if (!used) align = b.imageAlign ?? "center";
          figures.push(
            `<figure style="width:${width}%"><img src="${xml(src)}" alt="${xml(caption || asset.name)}"/>${caption ? `<figcaption>${xml(caption)}</figcaption>` : ""}</figure>`,
          );
          used += width;
          if (b.imageListItem) flush();
        }
      }
    }
    flush();
  }
  await write(content.blocks);
  let bytes: Uint8Array;
  if (md) bytes = strToU8(`# ${label(title)}\n\n${output.join("\n\n")}\n`);
  else {
    const fonts = await io.fonts();
    const body = `<article id="start"><h1>${xml(title)}</h1>${output.join("\n")}</article>`;
    if (format === "epub")
      bytes = epub(title, body, chapters, fonts, illustrations);
    else {
      const html = standalone(title, body, fonts);
      bytes = format === "pdf" ? await io.print(html) : strToU8(html);
    }
  }
  if (plan.zip) {
    archive[plan.filename] = bytes;
    bytes = zipSync(archive, { level: 0 });
  }
  return {
    name: plan.name,
    bytes,
    warnings: content.staticBlocks
      ? ["Interactive blocks and canvases use static summaries."]
      : [],
  };
}
