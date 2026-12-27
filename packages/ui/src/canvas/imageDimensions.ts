import type { CanvasAsset } from "@nomi/core";

export type ImageSize = { width: number; height: number };

// Match the Canvas import budget. Rotation and resampling have their own
// smaller budget because their working buffers differ from compression.
export function canCompressImage({ width, height }: ImageSize) {
  return (
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    width > 0 &&
    height > 0 &&
    width * height <= 64_000_000 &&
    Math.max(width, height) <= 32768
  );
}

export function canEncodeImage(size: ImageSize) {
  return canCompressImage(size) && size.width * size.height <= 40_000_000;
}

// Older imports often have no intrinsic dimensions. Keep layout hints only,
// without editing the manuscript or storing image bytes in localStorage.
const key = "nomi.imageDimensions.v1";
const limit = 256;
const sizes = new Map<string, ImageSize>();
let pending = false;
let initialized = false;

function valid(size: Partial<ImageSize>): size is ImageSize {
  return [size?.width, size?.height].every(
    (n) => typeof n === "number" && n > 0 && n <= 65536,
  );
}

export function imageDimensions(meta: CanvasAsset): ImageSize | undefined {
  if (valid(meta)) return meta;
  if (!initialized) {
    initialized = true;
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "[]");
      for (const [hash, size] of saved.slice(-limit)) {
        if (typeof hash === "string" && valid(size)) sizes.set(hash, size);
      }
    } catch {
      // Storage can be disabled.
    }
  }
  return sizes.get(meta.sha256);
}

export function rememberDimensions(meta: CanvasAsset, size: ImageSize) {
  const old = imageDimensions(meta);
  if (
    valid(meta) ||
    !valid(size) ||
    (old?.width === size.width && old?.height === size.height)
  )
    return;
  sizes.delete(meta.sha256);
  sizes.set(meta.sha256, size);
  if (sizes.size > limit) sizes.delete(sizes.keys().next().value!);
  if (pending) return;
  pending = true;
  setTimeout(() => {
    pending = false;
    try {
      localStorage.setItem(key, JSON.stringify([...sizes]));
    } catch {
      // The in-memory hints are still useful.
    }
  }, 100);
}
