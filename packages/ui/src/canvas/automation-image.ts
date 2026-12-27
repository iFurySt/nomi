import { resizeDimensions, type CanvasAsset } from "@nomi/core";
import type { ImageOperation } from "../../../core/src/automation/authoring";
import { recommendedImage } from "./imageQuality";
import { runImageTool } from "./imageTools";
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
  const bitmap = await createImageBitmap(blob);
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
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
      blob,
      meta.mime,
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
    );
  });
  if (!image) return "NO_SMALLER_IMAGE" as const;
  const output = await imageOutput(meta, image);
  return {
    asset: output.asset,
    bytes: new Uint8Array(await output.blob.arrayBuffer()),
  };
}
