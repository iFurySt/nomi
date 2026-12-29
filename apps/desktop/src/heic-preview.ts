import { createRequire } from "node:module";
import { join } from "node:path";
import { CANVAS_ASSET_BYTES } from "../../../packages/core/src/canvas/document";
import {
  isHeifMime,
  rasterMime,
} from "../../../packages/core/src/canvas/raster";

// Limit parallel ImageIO allocations even when an entire photo row mounts.
let queue = Promise.resolve();
export function heicPreview(bytes: ArrayBuffer, full = false) {
  if (
    process.platform !== "darwin" ||
    !(bytes instanceof ArrayBuffer) ||
    bytes.byteLength > CANVAS_ASSET_BYTES ||
    !isHeifMime(rasterMime(new Uint8Array(bytes)))
  )
    return null;
  const result = queue.then(async () => {
    const native = createRequire(__filename)(join(__dirname, "selection.node"));
    const data: Buffer | null = await native.heicPreview(bytes, full);
    return data;
  });
  queue = result.then(
    () => {},
    () => {},
  );
  return result;
}
