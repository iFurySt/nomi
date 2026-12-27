import type { EncodedImage } from "./imageCodec";

export const qualityLabel = {
  high: "高画质",
  balanced: "均衡",
  smart: "智能压缩",
  lossless: "无损",
};

// Only compare candidates that were checked against the original. A missing
// result means keep the original, even if manual encodings are available.
export function recommendedImage<T extends EncodedImage>(
  choices: readonly (T | undefined)[],
): T | undefined {
  let best: T | undefined;
  for (const image of choices)
    if (image?.qualified && (!best || image.blob.size < best.blob.size))
      best = image;
  return best;
}

// Compare decoded sRGB pixels in 32px tiles. A large blank background must
// never average away the damage to a small label. Weight RGB by coverage,
// but never accept an alpha change. The thresholds are conservative heuristics.
export function checkStrip(
  source: Uint8ClampedArray,
  result: Uint8ClampedArray,
  width: number,
  exact: boolean,
) {
  let total = 0;
  let qualified = true;
  const stride = width * 4;
  for (let x = 0; x < stride; x += 128) {
    const end = Math.min(x + 128, stride);
    let sum = 0;
    for (let y = 0; y < source.length; y += stride) {
      for (let i = y + x; i < y + end; i += 4) {
        const alpha = source[i + 3];
        if (result[i + 3] !== alpha) return;
        for (let c = i; c < i + 3; c++) {
          const delta = (source[c] - result[c]) * (alpha / 255);
          if (exact && delta !== 0) return;
          if (Math.abs(delta) > 64) qualified = false;
          sum += delta * delta;
        }
      }
    }
    const channels = ((end - x) / 4) * (source.length / stride) * 3;
    if (sum > 6 ** 2 * channels) qualified = false;
    total += sum;
  }
  return { total, qualified };
}

export async function checkCandidate(
  original: OffscreenCanvasRenderingContext2D,
  blob: Blob,
  quality: EncodedImage["quality"],
) {
  const { width, height } = original.canvas;
  const decoded = await createImageBitmap(blob);
  try {
    if (decoded.width !== width || decoded.height !== height) return;
    const strip = new OffscreenCanvas(width, Math.min(32, height));
    const ctx = strip.getContext("2d", {
      willReadFrequently: true,
      alpha: true,
    });
    if (!ctx) return;
    ctx.globalCompositeOperation = "copy";
    let total = 0;
    let qualified = true;
    for (let y = 0; y < height; y += strip.height) {
      const h = Math.min(strip.height, height - y);
      ctx.drawImage(decoded, 0, y, width, h, 0, 0, width, h);
      const tile = checkStrip(
        original.getImageData(0, y, width, h).data,
        ctx.getImageData(0, 0, width, h).data,
        width,
        quality === "lossless",
      );
      if (!tile) return;
      total += tile.total;
      qualified &&= tile.qualified;
    }
    // Tighter limit for indexed colour to avoid flattening continuous tones.
    const rmsLimit = quality === "smart" ? 1.5 : 3;
    return qualified && total <= rmsLimit ** 2 * width * height * 3;
  } finally {
    decoded.close();
  }
}
