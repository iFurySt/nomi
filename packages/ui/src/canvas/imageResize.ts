import type { ImageSize } from "./imageDimensions";

// Scale the Lanczos window with the reduction ratio so even very thin strokes
// contribute. Normalize at the image edges instead of sampling transparent black.
function kernels(source: number, target: number) {
  const scale = source / target;
  return Array.from({ length: target }, (_, index) => {
    const center = (index + 0.5) * scale - 0.5;
    const start = Math.max(0, Math.ceil(center - 3 * scale));
    const end = Math.min(source, Math.floor(center + 3 * scale) + 1);
    const weights = new Float32Array(end - start);
    let sum = 0;
    for (let i = start; i < end; i++) {
      const x = (Math.PI * (i - center)) / scale;
      const weight =
        x === 0 ? 1 : (3 * Math.sin(x) * Math.sin(x / 3)) / (x * x);
      weights[i - start] = weight;
      sum += weight;
    }
    for (let i = 0; i < weights.length; i++) weights[i] /= sum;
    return { start, weights };
  });
}

// Keep only the rows needed for the current vertical window. Filter in
// premultiplied RGBA so transparent edges retain the foreground color.
export function resizeRows(
  source: ImageSize,
  { width, height }: ImageSize,
  read: (y: number) => Uint8ClampedArray,
  write: (y: number, row: Uint8ClampedArray) => void,
) {
  const horizontal = kernels(source.width, width);
  const vertical = kernels(source.height, height);
  const capacity = vertical.reduce((n, k) => Math.max(n, k.weights.length), 0);
  const rows = Array.from(
    { length: capacity },
    () => new Float32Array(width * 4),
  );
  const sum = new Float32Array(width * 4);
  const output = new Uint8ClampedArray(width * 4);
  let next = 0;
  for (let y = 0; y < height; y++) {
    const { start, weights } = vertical[y];
    sum.fill(0);
    for (let j = 0; j < weights.length; j++) {
      const sy = start + j;
      const row = rows[sy % capacity];
      if (sy >= next) {
        const pixels = read(sy);
        for (let x = 0; x < width; x++) {
          const kernel = horizontal[x];
          let r = 0,
            g = 0,
            b = 0,
            a = 0;
          for (let k = 0; k < kernel.weights.length; k++) {
            const i = (kernel.start + k) * 4;
            const alpha = pixels[i + 3] * kernel.weights[k];
            r += pixels[i] * alpha;
            g += pixels[i + 1] * alpha;
            b += pixels[i + 2] * alpha;
            a += alpha;
          }
          row[4 * x] = r;
          row[4 * x + 1] = g;
          row[4 * x + 2] = b;
          row[4 * x + 3] = a;
        }
        next = sy + 1;
      }
      for (let i = 0; i < sum.length; i++) sum[i] += row[i] * weights[j];
    }
    for (let i = 0; i < sum.length; i += 4) {
      const alpha = sum[i + 3];
      output[i + 3] = alpha;
      const scale = output[i + 3] ? 1 / alpha : 0;
      output[i] = sum[i] * scale;
      output[i + 1] = sum[i + 1] * scale;
      output[i + 2] = sum[i + 2] * scale;
    }
    write(y, output);
  }
}

export function resizeBitmap(bitmap: ImageBitmap, target: ImageSize) {
  // Read and write in strips to bound scratch memory on large originals.
  const { width, height } = bitmap;
  const strip = Math.min(height, 128);
  const src = new OffscreenCanvas(width, strip).getContext("2d", {
    willReadFrequently: true,
  });
  const dst = new OffscreenCanvas(target.width, target.height).getContext(
    "2d",
    { willReadFrequently: true },
  );
  if (!src || !dst) throw Error();
  src.globalCompositeOperation = "copy";
  let input: ImageData;
  const output = dst.createImageData(
    target.width,
    Math.min(strip, target.height),
  );
  resizeRows(
    bitmap,
    target,
    (y) => {
      const offset = y % strip;
      if (!offset) {
        src.drawImage(bitmap, 0, -y);
        input = src.getImageData(0, 0, width, strip);
      }
      return input.data.subarray(offset * width * 4, (offset + 1) * width * 4);
    },
    (y, row) => {
      const offset = y % strip;
      output.data.set(row, offset * row.length);
      if (offset === strip - 1 || y === target.height - 1)
        dst.putImageData(output, 0, y - offset);
    },
  );
  return dst.canvas;
}
