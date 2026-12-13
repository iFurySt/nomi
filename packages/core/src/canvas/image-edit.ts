import type { CanvasAsset, CanvasDocument } from "./document";
import { blockAssetIds } from "./embedded-canvas";

export interface ReplaceImage {
  type: "replace_image";
  id: string;
  additionalIds?: string[];
  previous: string;
  asset: CanvasAsset;
  operation: "rotate" | "compress";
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
    if (block.type !== "image" || block.asset !== previous || !source)
      throw Error("图片已更改，请重新打开。");
    if (
      inputs.has(asset.id) ||
      (output &&
        (output.sha256 !== asset.sha256 ||
          output.bytes !== asset.bytes ||
          output.name !== asset.name ||
          output.mime !== asset.mime ||
          output.width !== asset.width ||
          output.height !== asset.height)) ||
      !["rotate", "compress"].includes(operation) ||
      !["image/png", "image/webp", "image/jpeg"].includes(asset.mime) ||
      (operation === "compress" && asset.bytes >= source.bytes)
    )
      throw Error("替换图片无效。");
    pending.delete(block.id);
    retired.add(previous);
    if (!output) outputs.set(asset.id, { ...asset });
    return {
      ...block,
      asset: asset.id,
      imageEdit: {
        originalBytes: block.imageEdit?.originalBytes ?? source.bytes,
        originalMime: block.imageEdit?.originalMime ?? source.mime,
        compressed: operation === "compress" || !!block.imageEdit?.compressed,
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
  const retired = new Set(
    before.blocks.flatMap((b) =>
      b.type === "image" && edits.has(b.id) && !live.has(b.asset)
        ? [b.asset]
        : [],
    ),
  );
  return before.assets.filter((a) => retired.has(a.id));
}
