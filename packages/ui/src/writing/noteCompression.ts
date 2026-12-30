import {
  CANVAS_ASSET_BYTES,
  isHeifAsset,
  type CanvasAsset,
  type CanvasDocument,
  type ReplaceImage,
} from "@nomi/core";
import { canvasAssetDigest, type CanvasAssetWrite } from "@nomi/platform";
import { assetPreview } from "../canvas/assetPreview";
import ImageWorker from "../canvas/image.worker?worker";
import type { EncodedImage, EncodingResult } from "../canvas/imageCodec";
import { canCompressImage, imageDimensions } from "../canvas/imageDimensions";
import { decodeHeic } from "../canvas/imageTools";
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
export type CompressionFailure = Source & { failed: true };
export type Estimate = {
  rows: (CompressionRow | CompressionHistory | CompressionFailure)[];
  total: number;
  failed: number;
};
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
    if (block?.type !== "image" && block?.type !== "file") continue;
    const meta = assets.get(block.asset);
    if (!meta) continue;
    const heif = isHeifAsset(meta) && !!globalThis.window?.nomiPreview?.heic;
    if (block.type === "file" && !heif) continue;
    total++;
    const history = compressed.get(block.asset);
    if (history) {
      groups.set(meta.id, { meta, history });
      continue;
    }
    if (others.has(id)) continue;
    const size = imageDimensions(meta);
    if (
      (!heif &&
        !["image/jpeg", "image/webp", "image/png"].includes(meta.mime)) ||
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

type Repository = Pick<CanvasDocumentData["repository"], "asset">;
type Input = { blob: Blob; heicBytes?: number };

async function encode(
  input: Input,
  signal: AbortSignal,
  offer: (image: EncodedImage) => void,
) {
  signal.throwIfAborted();
  const worker = new ImageWorker();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: (() => void) | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      const fail = () => reject(Error("Image worker failed"));
      // Large originals can take tens of seconds. Limit silence, not total time.
      const watch = () => {
        clearTimeout(timer);
        timer = setTimeout(fail, 120_000);
      };
      worker.onerror = worker.onmessageerror = fail;
      worker.onmessage = ({ data }: MessageEvent<EncodingResult>) => {
        if (signal.aborted) return;
        if (typeof data === "string") {
          if (data === "failed") fail();
          else resolve();
          return;
        }
        watch();
        offer(data);
      };
      watch();
      worker.postMessage({ ...input, batch: true, limit: CANVAS_ASSET_BYTES });
    });
  } finally {
    clearTimeout(timer);
    if (cancel) signal.removeEventListener("abort", cancel);
    worker.onmessage = null;
    worker.terminate();
  }
}

async function estimateOne(
  source: Source,
  documentId: string,
  repository: Repository,
  signal: AbortSignal,
  update: (row: CompressionRow) => void,
) {
  const { meta, ids } = source;
  let original = assetPreview(repository, documentId, meta).snapshot()?.blob;
  let input: Input | undefined;
  for (let attempt = 1; ; attempt++) {
    signal.throwIfAborted();
    let row: CompressionRow = { meta, ids, pending: true, options: [] };
    try {
      // Keep verified bytes across encoder retries. A failed read or invalid
      // cache entry must go back to the repository instead.
      if (!input) {
        const blob = original ?? (await repository.asset(meta.id, meta.sha256));
        original = undefined;
        if (
          !blob ||
          blob.size !== meta.bytes ||
          (await canvasAssetDigest(blob)) !== meta.sha256
        )
          throw Error("Image unavailable");
        signal.throwIfAborted();
        original =
          blob.type === meta.mime ? blob : blob.slice(0, blob.size, meta.mime);
        input = isHeifAsset(meta)
          ? await decodeHeic(original)
          : { blob: original };
        if (!input) throw Error("HEIC unavailable");
      }
      await encode(input, signal, (image) => {
        const i = presets.findIndex(
          (p) => p.mime === image.blob.type && p.quality === image.quality,
        );
        if (i < 0) return;
        const options = row.options.slice();
        options[i] = image;
        row = {
          ...row,
          original,
          thumbnail: row.thumbnail ?? image.thumbnail,
          options,
        };
        update(row);
      });
      signal.throwIfAborted();
      return { ...row, pending: false };
    } catch {
      signal.throwIfAborted();
      if (attempt === 2) return { meta, ids, failed: true as const };
      if (row.original) update({ meta, ids, pending: true, options: [] });
    }
  }
}

// Keep the failed row in place until the retry has a complete result.
// Never re-read or re-encode any other image when retrying from the table.
export async function retryImage(
  estimate: Estimate,
  source: CompressionFailure,
  documentId: string,
  repository: Repository,
  signal: AbortSignal,
): Promise<Estimate> {
  const result = await estimateOne(
    source,
    documentId,
    repository,
    signal,
    () => {},
  );
  if ("failed" in result) return estimate;
  const rows = estimate.rows.slice();
  const index = rows.indexOf(source);
  if (index < 0) return estimate;
  if (result.options.some(Boolean)) rows[index] = result;
  else rows.splice(index, 1);
  return { ...estimate, rows, failed: estimate.failed - source.ids.length };
}

const MiB = 1024 * 1024;

function compressionLimits() {
  const cores = globalThis.navigator?.hardwareConcurrency ?? 1;
  const memory = (
    globalThis.navigator as (Navigator & { deviceMemory?: number }) | undefined
  )?.deviceMemory;
  // Leave CPU headroom for the editor. Chromium reports a coarse RAM tier
  // in GiB, not free memory. Keep the two-worker fallback without that hint.
  const slots = Math.max(
    1,
    Math.min(8, Math.floor((cores * 2) / 3), memory ? Math.floor(memory) : 2),
  );
  const budget = (memory ? Math.min(16, memory) * 80 : 448) * MiB;
  return { slots, budget };
}

function compressionCost(
  meta: CanvasAsset,
  repository: Repository,
  documentId: string,
) {
  const size =
    assetPreview(repository, documentId, meta).snapshot()?.size ??
    imageDimensions(meta);
  if (!size || isHeifAsset(meta)) return Infinity;
  const pixels = size.width * size.height;
  const png = meta.mime === "image/png";
  // Keep the streaming PNG path and very large photos exclusive. Ordinary
  // 4032 x 3024 JPEGs can overlap without the PNG quantizer's scratch space.
  if (pixels > (png ? 12_000_000 : 24_000_000)) return Infinity;
  // Approximate live working bytes, not a limit on process RSS. PNG also
  // materializes quantizer buffers and the Oxipng WASM heap.
  return 12 * MiB + 2 * meta.bytes + pixels * (png ? 36 : 16);
}

export async function estimateImages(
  doc: CanvasDocument,
  noteId: string,
  repository: Repository,
  signal: AbortSignal,
  preview: (summary: Estimate) => void,
) {
  const { groups, total } = noteImages(doc, noteId);
  const rows: Estimate["rows"] = Array.from(groups.values(), (source) =>
    "history" in source ? source : { ...source, pending: true, options: [] },
  );
  let failed = 0;
  const snapshot = (): Estimate => ({
    rows: rows.filter(
      (row) => !("options" in row) || row.pending || row.options.some(Boolean),
    ),
    total,
    failed,
  });
  preview(snapshot());
  async function run(index: number, source: CompressionRow) {
    const update = (row: CompressionRow | CompressionFailure) => {
      rows[index] = row;
      preview(snapshot());
    };
    const result = await estimateOne(
      source,
      doc.id,
      repository,
      signal,
      update,
    );
    if ("failed" in result) failed += source.ids.length;
    update(result);
  }
  // Reserve space before reading each original, including its retry. A
  // single oversized job can always run alone. Results stay in note order.
  const { slots, budget } = compressionLimits();
  const active = new Set<Promise<void>>();
  let reserved = 0;
  for (const [index, row] of rows.entries()) {
    if (!("options" in row)) continue;
    const cost = Math.min(
      budget,
      compressionCost(row.meta, repository, doc.id),
    );
    while (active.size >= slots || (active.size && reserved + cost > budget))
      await Promise.race(active);
    signal.throwIfAborted();
    reserved += cost;
    const task = run(index, row).finally(() => {
      reserved -= cost;
      active.delete(task);
    });
    active.add(task);
  }
  await Promise.all(active);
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
