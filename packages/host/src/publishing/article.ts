import { createHash } from "node:crypto";
import { portableTableMarkdown } from "../../../core/src/canvas/table-markdown";
import type { CanvasDocument } from "../../../core/src/canvas/document";
import type { DocumentStore } from "../document-store";
import type { Publication } from "../../../core/src/publishing";

export class PublishingError extends Error {
  constructor(
    message: string,
    readonly uncertain = false,
    readonly code?: number,
  ) {
    super(message);
  }
}
export const digest = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");
export type Article = {
  title: string;
  parts: (
    { markdown: string } | { hash: string; mime: string; caption: string }
  )[];
};
export type Snapshot = Article & {
  images: Record<string, string>;
  date: string;
};
export type Store = Pick<DocumentStore, "load" | "status" | "asset">;

export function article(doc: CanvasDocument, noteId: string) {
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
  const json = JSON.stringify(source);
  if (size > 20 * 1024 * 1024 || Buffer.byteLength(json) > 2 * 1024 * 1024)
    throw new PublishingError("Limit text to 2 MB and images to 20 MB.");
  return { source, originals, version: digest(json) };
}

export async function snapshot(
  store: Store,
  request: Publication,
  selected: ReturnType<typeof article>,
): Promise<Snapshot> {
  const images: Record<string, string> = {};
  for (const [hash, id] of selected.originals) {
    const asset = await store.asset(
      request.profile,
      request.documentId,
      id,
      hash,
    );
    if (!asset || digest(asset.bytes) !== hash)
      throw new PublishingError("Check the original images and try again.");
    images[hash] = Buffer.from(asset.bytes).toString("base64");
  }
  const now = new Date();
  return {
    ...selected.source,
    images,
    date: new Date(now.getTime() - now.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10),
  };
}
