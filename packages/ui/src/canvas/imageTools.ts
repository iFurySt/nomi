import {
  CANVAS_ASSET_BYTES,
  type CanvasAsset,
  type ReplaceImage,
} from "@nomi/core";
import { heicPreviewBlob } from "@nomi/platform";
import ImageWorker from "./image.worker?worker";
import type {
  CompressionPreset,
  EncodedImage,
  EncodingResult,
} from "./imageCodec";
import {
  canCompressImage,
  canEncodeImage,
  type ImageSize,
} from "./imageDimensions";
import { imageOutput } from "./imageOutput";
import type { CanvasDocumentData } from "./useCanvasDocument";

export type ImageTarget = {
  id: string;
  meta: CanvasAsset;
  edit: CanvasDocumentData["edit"];
};

export async function applyImage(
  { id, meta, edit }: ImageTarget,
  image: EncodedImage,
  operation: ReplaceImage["operation"],
  signal: AbortSignal,
) {
  const output = await imageOutput(meta, image);
  if (signal.aborted) return;
  edit(
    [
      {
        type: "replace_image",
        id,
        previous: meta.id,
        asset: output.asset,
        operation,
      },
    ],
    undefined,
    [output],
  );
}

// Normal previews can be downsampled. Only accept the native decoder's
// oriented, full-size PNG as a compression input, never its display JPEG.
export async function decodeHeic(original: Blob) {
  const blob = await heicPreviewBlob(original, "compress");
  if (!blob) return;
  const header = new DataView(await blob.slice(0, 24).arrayBuffer());
  return {
    blob,
    width: header.getUint32(16),
    height: header.getUint32(20),
    heicBytes: original.size,
  };
}

// Single-image tools use the same encoder and limits in the note and preview.
export function runImageTool(
  blob: Blob,
  mime: string,
  size: ImageSize,
  signal: AbortSignal,
  operation:
    | "rotate"
    | "compress"
    | { resize: ImageSize }
    | { preset: CompressionPreset },
  receive: (image: EncodedImage) => void,
  fail: (message: string) => void,
  done?: () => void,
  heicBytes?: number,
) {
  const compression =
    operation === "compress" ||
    (typeof operation === "object" && "preset" in operation);
  if (!(compression ? canCompressImage(size) : canEncodeImage(size)))
    return fail("图片尺寸过大，无法安全处理。");
  let worker: Worker | undefined;
  const stop = () => {
    worker?.terminate();
    signal.removeEventListener("abort", stop);
  };
  const error = () => {
    stop();
    if (!signal.aborted)
      fail("图片处理器启动或通信失败，请重新打开应用后再试。原图保持不变。");
  };
  try {
    worker = new ImageWorker();
    signal.addEventListener("abort", stop, { once: true });
    worker.onerror = worker.onmessageerror = error;
    worker.onmessage = ({ data }: MessageEvent<EncodingResult>) => {
      if (signal.aborted) return;
      if (typeof data !== "string") {
        if (operation !== "compress") stop();
        receive(data);
        return;
      }
      stop();
      if (data === "done") done?.();
      else if (data === "unsupported")
        fail("仅支持静态 PNG、JPEG 和 WebP 图片。");
      else if (data === "tooLarge")
        fail(
          compression
            ? "图片尺寸过大，无法安全处理。"
            : typeof operation === "object" && "resize" in operation
              ? "调整后超出附件大小限制。"
              : "旋转后超出附件大小限制。",
        );
      else fail("未能处理图片，原图保持不变。");
    };
    worker.postMessage({
      blob: blob.type === mime ? blob : blob.slice(0, blob.size, mime),
      heicBytes,
      rotate: operation === "rotate",
      ...(typeof operation === "object" ? operation : {}),
      limit: CANVAS_ASSET_BYTES,
      width: size.width,
      height: size.height,
    });
  } catch {
    error();
  }
}
