import { heifMime, isHeifAsset } from "./raster";
import type { CanvasAsset, CanvasDocument } from "./document";
import { blockAssetIds } from "./embedded-canvas";

/** Insets as fractions of the complete, currently oriented asset. */
export interface ImageCrop {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const fullImage: ImageCrop = { left: 0, top: 0, right: 0, bottom: 0 };

export function cropRect({ width, height }: ImageSize, crop: ImageCrop) {
  return {
    x: width * crop.left,
    y: height * crop.top,
    width: width * (1 - crop.left - crop.right),
    height: height * (1 - crop.top - crop.bottom),
  };
}

type ImageSize = { width: number; height: number };

// The cap is in image pixels, independent of the manuscript column width.
export function resizeDimensions(
  { width, height }: ImageSize,
  maxEdge: number,
): ImageSize | undefined {
  const longest = Math.max(width, height);
  if (!Number.isInteger(maxEdge) || maxEdge < 1 || maxEdge >= longest) return;
  const scale = (side: number) =>
    Math.max(1, Math.round((side * maxEdge) / longest));
  return { width: scale(width), height: scale(height) };
}

function validResize(source: CanvasAsset, asset: CanvasAsset) {
  const { width, height } = asset;
  if (
    asset.mime !== source.mime ||
    !width ||
    !height ||
    width < 1 ||
    height < 1 ||
    !Number.isInteger(width) ||
    !Number.isInteger(height)
  )
    return false;
  // Older imports omit dimensions. The worker checks the decoded source size.
  if (!source.width || !source.height) return true;
  const target = resizeDimensions(
    { width: source.width, height: source.height },
    Math.max(width, height),
  );
  return target?.width === width && target.height === height;
}

export interface ReplaceImage {
  type: "replace_image";
  id: string;
  additionalIds?: string[];
  previous: string;
  asset: CanvasAsset;
  operation: "rotate" | "compress" | "resize";
}

// One command and one asset per source, even for hundreds of repeated blocks.
// Undo snapshots may contain only a subset of the targets.
export function imageTargets(changes: ReplaceImage[]) {
  const targets = new Map<string, ReplaceImage>();
  for (const { additionalIds = [], ...change } of changes) {
    for (const id of [change.id, ...additionalIds]) {
      if (targets.has(id)) throw Error("图片重复。");
      targets.set(id, { ...change, id });
    }
  }
  return targets;
}

// One pass for both the current manuscript and each undo snapshot. Images
// repeated in a note can share one encoded output without duplicating bytes.
export function replaceImages(
  doc: CanvasDocument,
  changes: ReplaceImage[],
): CanvasDocument {
  const inputs = new Map(doc.assets.map((a) => [a.id, a]));
  const pending = imageTargets(changes);
  const outputs = new Map<string, CanvasAsset>();
  const retired = new Set<string>();
  const blocks = doc.blocks.map((block) => {
    const change = pending.get(block.id);
    if (!change) return block;
    const { previous, asset, operation } = change;
    const source = inputs.get(previous);
    const output = outputs.get(asset.id);
    const heif = source && heifMime(source);
    if (
      (block.type !== "image" && !(block.type === "file" && heif)) ||
      block.asset !== previous ||
      !source
    )
      throw Error("图片已更改，请重新打开。");
    if (
      (heif && (operation !== "compress" || asset.mime === "image/png")) ||
      inputs.has(asset.id) ||
      (output &&
        (output.sha256 !== asset.sha256 ||
          output.bytes !== asset.bytes ||
          output.name !== asset.name ||
          output.mime !== asset.mime ||
          output.width !== asset.width ||
          output.height !== asset.height)) ||
      !["rotate", "compress", "resize"].includes(operation) ||
      (operation === "resize" && !validResize(source, asset)) ||
      !["image/png", "image/webp", "image/jpeg"].includes(asset.mime) ||
      (operation === "compress" && asset.bytes >= source.bytes)
    )
      throw Error("替换图片无效。");
    pending.delete(block.id);
    retired.add(previous);
    if (!output) outputs.set(asset.id, { ...asset });
    const history = block.type === "image" ? block.imageEdit : undefined;
    return {
      ...block,
      type: "image" as const,
      asset: asset.id,
      ...(operation === "rotate" &&
        block.imageCrop && {
          imageCrop: {
            left: block.imageCrop.bottom,
            top: block.imageCrop.left,
            right: block.imageCrop.top,
            bottom: block.imageCrop.right,
          },
        }),
      imageEdit: {
        originalBytes: history?.originalBytes ?? source.bytes,
        originalMime: history?.originalMime ?? heif ?? source.mime,
        compressed: operation === "compress" || !!history?.compressed,
      },
    };
  });
  if (pending.size) throw Error("图片已更改，请重新打开。");
  for (const n of doc.notes)
    if (n.icon?.type === "image") retired.delete(n.icon.asset);
  for (const block of blocks)
    for (const id of blockAssetIds(block)) retired.delete(id);
  return {
    ...doc,
    blocks,
    assets: [
      ...doc.assets.filter((a) => !retired.has(a.id)),
      ...outputs.values(),
    ],
  };
}

export function replaceImage(doc: CanvasDocument, change: ReplaceImage) {
  return replaceImages(doc, [change]);
}

// Never collect arbitrary deletions (undo), or assets still listed by any user.
export function replacedImages(before: CanvasDocument, after: CanvasDocument) {
  const edits = new Map(
    after.blocks.flatMap((b) =>
      b.type === "image" && b.imageEdit ? [[b.id, b.asset] as const] : [],
    ),
  );
  if (!edits.size) return [];
  const live = new Set(after.assets.map((a) => a.id));
  const heif = new Set(before.assets.filter(isHeifAsset).map((a) => a.id));
  const retired = new Set(
    before.blocks.flatMap((b) =>
      (b.type === "image" || (b.type === "file" && heif.has(b.asset))) &&
      edits.has(b.id) &&
      !live.has(b.asset)
        ? [b.asset]
        : [],
    ),
  );
  return before.assets.filter((a) => retired.has(a.id));
}
