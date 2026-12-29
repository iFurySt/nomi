import { newCanvasId, type CanvasAsset } from "@nomi/core";
import { canvasAssetDigest } from "@nomi/platform";
import type { EncodedImage } from "./imageCodec";

export const imageFormats: Record<string, string> = {
  "image/jpeg": "JPEG",
  "image/heic": "HEIC",
  "image/heif": "HEIF",
  "image/png": "PNG",
  "image/webp": "WebP",
};

export function savings(before: number, after: number) {
  const percent = Math.floor(1000 * (1 - after / before)) / 10;
  return percent <= 0 ? "<0.1%" : "−" + percent + "%";
}
export function formatBytes(n: number) {
  return n < 1024
    ? n + " B"
    : n < 1048576
      ? (n / 1024).toFixed(1) + " KB"
      : (n / 1048576).toFixed(2) + " MB";
}
export function filename(name: string, mime: string) {
  const ext = mime === "image/jpeg" ? "jpg" : mime.slice(6);
  return name.replace(/\.[^.]+$/, "").slice(0, 250) + "." + ext;
}

export async function imageOutput(meta: CanvasAsset, image: EncodedImage) {
  const { blob, width, height } = image;
  const asset: CanvasAsset = {
    id: newCanvasId("asset"),
    name: filename(meta.name, blob.type),
    mime: blob.type,
    bytes: blob.size,
    width,
    height,
    sha256: await canvasAssetDigest(blob),
  };
  return { asset, blob };
}
