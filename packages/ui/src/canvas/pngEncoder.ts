import { indexedPng, repackPng } from "./largePng";
import UPNG from "upng-js";
import init, { optimise } from "@jsquash/oxipng/codec/pkg/squoosh_oxipng.js";
import wasm from "@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm?url&inline";

// The single-threaded build runs in the existing, cancellable image worker.
// Embed the WASM so packaged file:// pages don't need a network fetch.
export async function encodePng(
  context: OffscreenCanvasRenderingContext2D,
  source: Uint8Array<ArrayBuffer>,
  quality: "smart" | "lossless",
) {
  const { width, height } = context.canvas;
  if (quality === "smart" && source[24] > 8) return;
  // Switch codecs before full-frame quantisation or WASM scratch buffers
  // would dominate the working set. Both paths preserve the original size.
  if (width * height > 12_000_000)
    return quality === "smart"
      ? indexedPng(context, source.length)
      : repackPng(source);
  await init(wasm);
  const input =
    quality === "smart"
      ? new Uint8Array(
          UPNG.encode(
            [context.getImageData(0, 0, width, height).data.buffer],
            width,
            height,
            256,
          ),
        )
      : source;
  // Optimize the original file directly for lossless mode, preserving precision
  // and hidden RGB under transparency. Never trust a canvas PNG quality hint.
  const bytes = optimise(input, quality === "smart" ? 2 : 1, false, false);
  const best =
    quality === "smart" && input.length < bytes.length ? input : bytes;
  return new Blob([new Uint8Array(best)], { type: "image/png" });
}
