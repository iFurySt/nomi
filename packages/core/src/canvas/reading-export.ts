import {
  requireNoteBlock,
  isSvgAsset,
  type CanvasDocument,
  type NoteBlock,
  type CanvasAsset,
} from "./document";
import { assetExtension, isHeifMime } from "./raster";

export const readingFormats = ["html", "pdf", "epub", "md"] as const;
export type ReadingFormat = (typeof readingFormats)[number];
export type ReadingOptions = {
  format: ReadingFormat;
  includeOriginals?: boolean;
};
export type ReadingRequest = ReadingOptions & {
  profile: string;
  documentId: string;
  noteId: string;
  revision: number;
};
export type ReadingReply =
  { ok: true; canceled?: boolean } | { ok: false; issue: string };

function safeName(name: string, fallback: string) {
  const clean = name
    .normalize("NFC")
    .replace(/[\x00-\x1f\x7f/\\:*?"<>|\u202a-\u202e\u2066-\u2069]/g, "_")
    .replace(/^[. ]+|[. ]+$/g, "");
  // Leave room for the extension and the atomic save suffix on disk.
  return Array.from(clean).slice(0, 50).join("") || fallback;
}

export function readingContent(doc: CanvasDocument, noteId: string) {
  const note = doc.notes.find((n) => n.id === noteId);
  if (!note) throw Error("Note not found.");
  const index = new Map(doc.blocks.map((b) => [b.id, b]));
  const blocks = note.blocks.map((id) => requireNoteBlock(index.get(id)!));
  const assets = new Map(doc.assets.map((a) => [a.id, a]));
  const images = new Map<NoteBlock, string>(),
    files = new Map<string, string>();
  const paths = new Set<string>();
  let staticBlocks = 0;
  function visit(block: NoteBlock) {
    if (block.type === "interactive" || block.type === "canvas") staticBlocks++;
    if (block.type === "canvas") {
      const placed = new Set(
        block.scene.board.placements.map((p) => p.content),
      );
      for (const child of block.scene.blocks)
        if (placed.has(child.id) && child.type !== "shape") visit(child);
    }
    if (block.type !== "image" && block.type !== "file") return;
    const asset = assets.get(block.asset);
    if (!asset) throw Error("Original attachment unavailable.");
    const image = block.type === "image" || isSvgAsset(asset);
    if (image ? images.has(block) : files.has(asset.id)) return;
    const ext = image
      ? imageExtension(asset, !!block.imageCrop)
      : asset.name.match(/\.([a-zA-Z0-9]{1,16})$/)?.[1];
    const base = safeName(
      ext ? asset.name.replace(/\.[a-zA-Z0-9]{1,16}$/, "") : asset.name,
      image ? "image" : "file",
    );
    let path = "",
      i = 0;
    do {
      path =
        (image ? "assets/" : "files/") +
        base +
        (i ? "-" + (i + 1) : "") +
        (ext ? "." + ext : "");
      i++;
    } while (paths.has(path.toLowerCase()));
    paths.add(path.toLowerCase());
    if (image) images.set(block, path);
    else files.set(asset.id, path);
  }
  for (const b of blocks) visit(b);
  return {
    title: note.title.trim() || "Untitled",
    blocks,
    assets,
    images,
    files,
    staticBlocks,
  };
}
function imageExtension(asset: CanvasAsset, cropped: boolean) {
  return cropped ||
    isSvgAsset(asset) ||
    isHeifMime(asset.mime) ||
    asset.mime === "image/avif"
    ? "png"
    : (assetExtension(asset.mime) ?? "png");
}
export type ReadingContent = ReturnType<typeof readingContent>;
export function readingPlan(
  content: ReadingContent,
  { format, includeOriginals }: ReadingOptions,
) {
  const originals =
    content.files.size > 0 &&
    (includeOriginals ?? (format === "md" || format === "html"));
  const externalImages = format === "md" || (format === "html" && originals);
  const zip = originals || (externalImages && content.images.size > 0);
  const stem = safeName(content.title, "Untitled");
  const filename = stem + "." + format;
  return {
    originals,
    externalImages,
    zip,
    filename,
    name: zip ? stem + ".zip" : filename,
    paths: [
      filename,
      ...(externalImages ? [...content.images.values()] : []),
      ...(originals ? [...content.files.values()] : []),
    ],
  };
}
