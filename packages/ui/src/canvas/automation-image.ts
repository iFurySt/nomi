import { isHeifAsset, resizeDimensions, type CanvasAsset } from "@nomi/core";
import type { ImageOperation } from "../../../core/src/automation/authoring";
import { recommendedImage } from "./imageQuality";
import { decodeHeic, runImageTool } from "./imageTools";
import type { EncodedImage } from "./imageCodec";
import { imageOutput } from "./imageOutput";

// Prepare bytes only. The host commits all selected blocks together after
// checking the snapshot again, even if encoding took several seconds.
export async function encodeAutomationImage(
  meta: CanvasAsset,
  bytes: Uint8Array,
  operation: ImageOperation,
) {
  const blob = new Blob([new Uint8Array(bytes)], { type: meta.mime });
  const heif = isHeifAsset(meta);
  const full = heif ? await decodeHeic(blob) : undefined;
  if (heif && !full) throw Error("INVALID_IMAGE: Cannot safely compress HEIC.");
  let size;
  if (full) size = full;
  else {
    const bitmap = await createImageBitmap(blob);
    size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
  }
  const resize =
    operation.type === "resize"
      ? resizeDimensions(size, operation.maxEdge)
      : undefined;
  if (operation.type === "resize" && !resize)
    throw Error(
      "INVALID_SIZE: maxEdge must be smaller than the current longest edge.",
    );
  const controller = new AbortController();
  const image = await new Promise<EncodedImage | null>((resolve, reject) => {
    let best: EncodedImage | undefined;
    const smart = operation.type === "compress" && !("format" in operation);
    runImageTool(
      full?.blob ?? blob,
      full?.blob.type ?? meta.mime,
      size,
      controller.signal,
      operation.type === "resize"
        ? { resize: resize! }
        : operation.type === "compress"
          ? "format" in operation
            ? { preset: operation }
            : "compress"
          : "rotate",
      smart
        ? (candidate) => {
            best = recommendedImage([best, candidate]);
          }
        : resolve,
      (message) => reject(Error(message)),
      () => resolve(best ?? null),
      full?.heicBytes,
    );
  });
  if (!image) return "NO_SMALLER_IMAGE" as const;
  const output = await imageOutput(meta, image);
  return {
    asset: output.asset,
    bytes: new Uint8Array(await output.blob.arrayBuffer()),
  };
}
