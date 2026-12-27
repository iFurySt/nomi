import type { CSSProperties } from "react";
import { cropRect, type ImageCrop } from "../../../core/src/canvas/image-edit";
import type { ImageSize } from "./imageDimensions";

// Keep the same scale on intrinsic images. Explicit layout widths instead
// describe the visible frame, so a crop doesn't change the column widths.
export function imageCropLayout(size: ImageSize, crop: ImageCrop) {
  const rect = cropRect(size, crop);
  const fraction = cropRect({ width: 1, height: 1 }, crop);
  const pixels: CSSProperties = {
    position: "absolute",
    maxWidth: "none",
    borderRadius: 0,
    left: (-100 * fraction.x) / fraction.width + "%",
    top: (-100 * fraction.y) / fraction.height + "%",
    width: 100 / fraction.width + "%",
    height: 100 / fraction.height + "%",
  };
  return {
    rect,
    width: `min(${rect.width}px, ${fraction.width * 100}%)`,
    aspectRatio: rect.width + " / " + rect.height,
    pixels,
  };
}
