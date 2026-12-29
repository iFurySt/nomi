import {
  applyCanvasCommands,
  isHeifAsset,
  CANVAS_ASSET_BYTES,
  type CanvasDocument,
  type ReplaceImage,
} from "../../core/src/canvas/index";
import { writable } from "../../core/src/automation/document";
import type { imageEdit } from "../../core/src/automation/authoring";
import type { DocumentAssetBytes } from "../../core/src/document-storage";
import type { AutomationSession } from "./automation-service";

export async function editImages(
  d: CanvasDocument,
  p: ReturnType<typeof imageEdit.parse>,
  session: AutomationSession,
) {
  if (!session.encodeImage) throw Error("IMAGE_UNAVAILABLE");
  const groups = new Map<string, string[]>();
  if (new Set(p.blockIds).size !== p.blockIds.length)
    throw Error("DUPLICATE_REFERENCE: Repeated image block.");
  const originals = new Map(d.assets.map((a) => [a.id, a]));
  for (const id of p.blockIds) {
    const block = writable(d, id, p.allowShared);
    if (block.type !== "image" && block.type !== "file")
      throw Error("INVALID_TYPE: Expected an image block.");
    const meta = originals.get(block.asset)!;
    if (isHeifAsset(meta)) {
      if (
        p.operation.type !== "compress" ||
        !("format" in p.operation) ||
        p.operation.format === "png"
      )
        throw Error("INVALID_IMAGE: HEIC compression requires jpeg or webp.");
    } else if (block.type !== "image") {
      throw Error("INVALID_TYPE: Expected an image block.");
    } else if (!["image/png", "image/webp", "image/jpeg"].includes(meta.mime)) {
      throw Error("INVALID_IMAGE: Expected still PNG, JPEG or WebP.");
    }
    const ids = groups.get(block.asset) ?? [];
    ids.push(id);
    groups.set(block.asset, ids);
  }
  const assets: DocumentAssetBytes[] = [];
  const commands: ReplaceImage[] = [];
  const skipped: {
    blockIds: string[];
    assetId: string;
    reason: "NO_SMALLER_IMAGE";
  }[] = [];
  let total = 0;
  for (const [previous, [id, ...additionalIds]] of groups) {
    const meta = originals.get(previous)!;
    const output = await session.encodeImage(meta, p.operation);
    if (output === "NO_SMALLER_IMAGE") {
      if (p.operation.type !== "compress")
        throw Error("INVALID_IMAGE: Missing image output.");
      skipped.push({
        blockIds: [id, ...additionalIds],
        assetId: previous,
        reason: output,
      });
      continue;
    }
    total += output.bytes.byteLength;
    if (total > CANVAS_ASSET_BYTES)
      throw Error("BATCH_TOO_LARGE: Split image edits into smaller requests.");
    assets.push(output);
    commands.push({
      type: "replace_image",
      id,
      additionalIds,
      previous,
      asset: output.asset,
      operation: p.operation.type,
    });
  }
  if (!commands.length)
    return { document: d, assets, result: { images: [], skipped } };
  const next = applyCanvasCommands(d, d.revision, commands);
  // Compression uses the desktop replacement path, including its Undo policy.
  // Other agent image edits still need their source bytes for revert_change.
  const compression = p.operation.type === "compress" ? commands : undefined;
  return {
    document: compression
      ? next
      : {
          ...next,
          assets: [...d.assets, ...assets.map((a) => a.asset)],
        },
    compression,
    assets,
    result: {
      skipped,
      images: commands.map((c) => ({
        blockIds: [c.id, ...(c.additionalIds ?? [])],
        ...(compression && {
          previousAsset: d.assets.find((a) => a.id === c.previous)!,
        }),
        asset: c.asset,
      })),
    },
  };
}
