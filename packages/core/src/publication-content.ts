import { portableTableMarkdown } from "./canvas/table-markdown";
import type { CanvasDocument } from "./canvas/document";

export class PublishingError extends Error {
  constructor(
    message: string,
    readonly uncertain = false,
    readonly code?: number,
  ) {
    super(message);
  }
}
export type Article = {
  title: string;
  parts: (
    { markdown: string } | { hash: string; mime: string; caption: string }
  )[];
};

export function publicationContent(doc: CanvasDocument, noteId: string) {
  const note = doc.notes.find((n) => n.id === noteId);
  if (!note?.title.trim())
    throw new PublishingError("Add a title before sending.");
  const blocks = new Map(doc.blocks.map((b) => [b.id, b]));
  const assets = new Map(doc.assets.map((a) => [a.id, a]));
  const originals = new Map<string, string>();
  let size = 0;
  // Filter before computing the version and snapshot shared by all channels.
  const parts: Article["parts"] = [];
  for (const id of note.blocks) {
    const block = blocks.get(id);
    if (block?.type === "markdown") {
      parts.push({ markdown: portableTableMarkdown(block.source) });
      continue;
    }
    // A cropped image must never fall back to its uncropped original.
    if (block?.type !== "image" || block.imageCrop) continue;
    const asset = assets.get(block.asset);
    if (!asset)
      throw new PublishingError("Check the original images and try again.");
    if (!/^image\/(jpeg|png|gif)$/.test(asset.mime)) continue;
    if (!originals.has(asset.sha256)) size += asset.bytes;
    originals.set(asset.sha256, asset.id);
    parts.push({
      hash: asset.sha256,
      mime: asset.mime,
      caption: block.caption ?? "",
    });
  }
  if (!parts.some((p) => !("markdown" in p) || p.markdown.trim()))
    throw new PublishingError("Add content before sending.");
  const source = { title: note.title.trim(), parts };
  const bytes = new TextEncoder().encode(JSON.stringify(source));
  if (size > 20 * 1024 * 1024 || bytes.byteLength > 2 * 1024 * 1024)
    throw new PublishingError("Limit text to 2 MB and images to 20 MB.");
  return { source, originals, bytes };
}

// Only for displaying current-version receipts. The host independently
// rebuilds and verifies the saved content before sending anything.
export async function publicationPreview(doc: CanvasDocument, noteId: string) {
  try {
    const { bytes } = publicationContent(doc, noteId);
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return {
      version: Array.from(new Uint8Array(hash), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join(""),
    };
  } catch (error) {
    if (!(error instanceof PublishingError)) throw error;
    return { issue: error.message };
  }
}
