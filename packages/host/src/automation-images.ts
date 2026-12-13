import {
  applyCanvasCommands,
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
  for (const id of p.blockIds) {
    const block = writable(d, id, p.allowShared);
    if (block.type !== "image")
      throw Error("INVALID_TYPE: Expected an image block.");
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
    const meta = d.assets.find((a) => a.id === previous)!;
    if (!["image/png", "image/webp", "image/jpeg"].includes(meta.mime))
      throw Error("INVALID_IMAGE: Expected still PNG, JPEG or WebP.");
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
  // Agent transactions are reversible. Keep retired originals in the library
  // so the normal image cleanup cannot invalidate Undo or revert_change.
  const document = {
    ...next,
    assets: [...d.assets, ...assets.map((a) => a.asset)],
  };
  return {
    document,
    assets,
    result: {
      skipped,
      images: commands.map((c) => ({
        blockIds: [c.id, ...(c.additionalIds ?? [])],
        asset: c.asset,
      })),
    },
  };
}
