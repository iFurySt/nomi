import {
  CANVAS_ASSET_BYTES,
  type CanvasAsset,
  type CanvasDocument,
  type ReplaceImage,
} from "@nomi/core";
import { canvasAssetDigest, type CanvasAssetWrite } from "@nomi/platform";
import { assetPreview } from "../canvas/assetPreview";
import ImageWorker from "../canvas/image.worker?worker";
import type { EncodedImage, EncodingResult } from "../canvas/imageCodec";
import { canCompressImage, imageDimensions } from "../canvas/imageDimensions";
import { recommendedImage } from "../canvas/imageQuality";
import { imageOutput } from "../canvas/imageOutput";
import type { CanvasDocumentData } from "../canvas/useCanvasDocument";

type Source = { meta: CanvasAsset; ids: string[] };
export type CompressionHistory = {
  meta: CanvasAsset;
  history: { originalMime: string; originalBytes: number };
};
type Candidate = Source & { image: EncodedImage };
export const presets = [
  { format: "JPG", mime: "image/jpeg", quality: "high" },
  { format: "JPG", mime: "image/jpeg", quality: "balanced" },
  { format: "WebP", mime: "image/webp", quality: "high" },
  { format: "WebP", mime: "image/webp", quality: "balanced" },
  { format: "PNG", mime: "image/png", quality: "smart" },
  { format: "PNG", mime: "image/png", quality: "lossless" },
] as const;
export type CompressionRow = Source & {
  pending: boolean;
  original?: Blob;
  thumbnail?: Blob;
  options: (EncodedImage | undefined)[];
};
export type Estimate = {
  rows: (CompressionRow | CompressionHistory)[];
  total: number;
  failed: number;
};
// Missing override follows the recommendation. Explicit "original" and manual
// choices survive later cells arriving, including column changes during a scan.
export function resolveSelection(
  rows: CompressionRow[],
  overrides: ReadonlyMap<string, number | "original">,
) {
  const selection = new Map<string, number>();
  for (const { meta, options, pending } of rows) {
    const chosen = overrides.get(meta.id);
    if (typeof chosen === "number") selection.set(meta.id, chosen);
    else if (chosen === undefined && !pending) {
      const best = recommendedImage(options);
      if (best) selection.set(meta.id, options.indexOf(best));
    }
  }
  return selection;
}

export function compressionSelection(
  rows: CompressionRow[],
  selection: ReadonlyMap<string, number>,
) {
  const candidates: Candidate[] = [];
  let before = 0,
    after = 0;
  for (const { meta, ids, options } of rows) {
    const chosen = selection.get(meta.id);
    const image = chosen === undefined ? undefined : options[chosen];
    if (image) candidates.push({ meta, ids, image });
    before += meta.bytes;
    after += image?.blob.size ?? meta.bytes;
  }
  return { candidates, before, after };
}

// Shared blocks are one editable object. Separate blocks that merely share an
// asset can be redirected without modifying the other note or its original.
export function noteImages(doc: CanvasDocument, noteId: string) {
  const note = doc.notes.find((n) => n.id === noteId);
  const others = new Set(doc.board.placements.map((p) => p.content));
  for (const n of doc.notes) {
    if (n.id !== noteId) for (const id of n.blocks) others.add(id);
  }
  const blocks = new Map(doc.blocks.map((b) => [b.id, b]));
  const assets = new Map(doc.assets.map((a) => [a.id, a]));
  const groups = new Map<string, Source | CompressionHistory>();
  const compressed = new Map<string, CompressionHistory["history"]>();
  for (const b of doc.blocks)
    if (b.type === "image" && b.imageEdit?.compressed)
      compressed.set(b.asset, b.imageEdit);
  let total = 0;
  for (const id of new Set(note?.blocks)) {
    const block = blocks.get(id);
    if (block?.type !== "image") continue;
    total++;
    const meta = assets.get(block.asset);
    if (!meta) continue;
    const history = compressed.get(block.asset);
    if (history) {
      groups.set(meta.id, { meta, history });
      continue;
    }
    if (others.has(id)) continue;
    const size = imageDimensions(meta);
    if (
      !["image/jpeg", "image/webp", "image/png"].includes(meta.mime) ||
      (size && !canCompressImage(size))
    ) {
      continue;
    }
    const group = groups.get(meta.id);
    if (!group) groups.set(meta.id, { meta, ids: [id] });
    else if ("ids" in group) group.ids.push(id);
  }
  return { groups, total };
}

class WorkerFailure extends Error {}

function encode(
  worker: Worker,
  blob: Blob,
  signal: AbortSignal,
  offer: (image: EncodedImage) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const cancel = () => reject(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
    worker.onerror = worker.onmessageerror = () => {
      signal.removeEventListener("abort", cancel);
      reject(new WorkerFailure("Image worker failed"));
    };
    worker.onmessage = ({ data }: MessageEvent<EncodingResult>) => {
      if (typeof data !== "string") {
        if (!signal.aborted) offer(data);
        return;
      }
      signal.removeEventListener("abort", cancel);
      if (data === "failed") reject(Error("Image encoding failed"));
      else resolve();
    };
    worker.postMessage({ blob, batch: true, limit: CANVAS_ASSET_BYTES });
  });
}

export async function estimateImages(
  doc: CanvasDocument,
  noteId: string,
  repository: Pick<CanvasDocumentData["repository"], "asset">,
  signal: AbortSignal,
  preview: (summary: Estimate) => void,
) {
  const { groups, total } = noteImages(doc, noteId);
  const rows: Estimate["rows"] = Array.from(groups.values(), (source) =>
    "history" in source ? source : { ...source, pending: true, options: [] },
  );
  let failed = 0;
  // Keep unchanged row identities stable as the worker returns individual cells.
  const snapshot = (): Estimate => ({
    rows: rows.filter(
      (row) => "history" in row || row.pending || row.options.some(Boolean),
    ),
    total,
    failed,
  });
  preview(snapshot());
  for (const [index, source] of rows.entries()) {
    if ("history" in source) continue;
    const { meta } = source;
    let row = source;
    let worker: Worker | undefined;
    try {
      signal.throwIfAborted();
      const original =
        assetPreview(repository, doc.id, meta).snapshot()?.blob ??
        (await repository.asset(meta.id, meta.sha256));
      if (
        !original ||
        original.size !== meta.bytes ||
        (await canvasAssetDigest(original)) !== meta.sha256
      )
        throw Error("Image unavailable");
      signal.throwIfAborted();
      const blob =
        original.type === meta.mime
          ? original
          : original.slice(0, original.size, meta.mime);
      worker = new ImageWorker();
      await encode(worker, blob, signal, (image) => {
        const i = presets.findIndex(
          (p) => p.mime === image.blob.type && p.quality === image.quality,
        );
        if (i < 0) return;
        const options = row.options.slice();
        options[i] = image;
        row = {
          ...row,
          original: blob,
          thumbnail: row.thumbnail ?? image.thumbnail,
          options,
        };
        rows[index] = row;
        preview(snapshot());
      });
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof WorkerFailure) throw error;
      failed += source.ids.length;
      row = source;
    } finally {
      // Drop decoded surfaces and the WASM heap before the next image.
      worker?.terminate();
    }
    signal.throwIfAborted();
    rows[index] = { ...row, pending: false };
    preview(snapshot());
  }
  return snapshot();
}

// Keep each IPC transfer bounded. Flush before staging another batch so
// originals remain available to the host until their replacement commits.
export async function applyImages(
  data: Pick<CanvasDocumentData, "current" | "edit" | "flush">,
  noteId: string,
  documentId: string,
  candidates: Candidate[],
  progress: (count: number) => void,
) {
  let count = 0;
  let batch: (Source & { output: CanvasAssetWrite })[] = [];
  let bytes = 0;
  async function commit(last: boolean) {
    const current = data.current.current;
    if (!current || current.id !== documentId) throw Error();
    const { groups } = noteImages(current, noteId);
    for (const item of batch) {
      const group = groups.get(item.meta.id);
      if (
        !group ||
        "history" in group ||
        group.meta.sha256 !== item.meta.sha256 ||
        group.ids.length !== item.ids.length ||
        group.ids.some((id, i) => item.ids[i] !== id)
      )
        throw Error();
    }
    const changes: ReplaceImage[] = batch.map(({ ids, meta, output }) => ({
      type: "replace_image",
      id: ids[0],
      additionalIds: ids.slice(1),
      previous: meta.id,
      asset: output.asset,
      operation: "compress",
    }));
    data.edit(
      changes,
      undefined,
      batch.map((item) => item.output),
    );
    // edit() immediately installs the new images and queues a non-mergeable
    // save. Leave the last write to the normal note status and retry UI.
    if (last) return;
    if (!(await data.flush())) throw Error();
    count += batch.reduce((sum, item) => sum + item.ids.length, 0);
    progress(count);
    bytes = 0;
    batch = [];
  }
  if (!(await data.flush())) throw Error();
  for (const item of candidates) {
    const { meta, ids, image } = item;
    if (
      batch.length &&
      (bytes + image.blob.size > 32 * 1024 * 1024 || batch.length >= 600)
    )
      await commit(false);
    batch.push({ meta, ids, output: await imageOutput(meta, image) });
    bytes += image.blob.size;
  }
  if (batch.length) await commit(true);
}
