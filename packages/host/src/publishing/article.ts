import { createHash } from "node:crypto";
import type { CanvasDocument } from "../../../core/src/canvas/document";
import type { DocumentStore } from "../document-store";
import type { Publication } from "../../../core/src/publishing";

import {
  publicationContent,
  PublishingError,
  type Article,
} from "../../../core/src/publication-content";
export { PublishingError, type Article };

export const digest = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");
export type Snapshot = Article & {
  images: Record<string, string>;
  date: string;
};
export type Store = Pick<DocumentStore, "load" | "status" | "asset">;

export function article(doc: CanvasDocument, noteId: string) {
  const { source, originals, bytes } = publicationContent(doc, noteId);
  return { source, originals, version: digest(bytes) };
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
