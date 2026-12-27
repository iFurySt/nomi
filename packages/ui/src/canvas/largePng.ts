import UPNG from "upng-js";

type Bytes = Uint8Array<ArrayBuffer>;

// Keep the compressed chunks and one strip at a time. Avoid concatenating all
// the scanlines or reserving a worst-case output buffer for the entire file.
function chunk(tag: string, data: Bytes) {
  const bytes = new Uint8Array(12 + data.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  bytes.set(new TextEncoder().encode(tag), 4);
  bytes.set(data, 8);
  view.setUint32(8 + data.length, UPNG.crc.crc(bytes, 4, data.length + 4));
  return bytes;
}

async function compress(
  rows: ReadableStream<Bytes>,
  prefix: Bytes[],
  suffix: Bytes,
  limit: number,
) {
  const reader = rows.pipeThrough(new CompressionStream("deflate")).getReader();
  let size = prefix.reduce((n, part) => n + part.length, suffix.length);
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value.length) continue;
      size += value.length + 12;
      if (size >= limit) return;
      prefix.push(chunk("IDAT", value));
    }
    return new Blob([...prefix, suffix], { type: "image/png" });
  } finally {
    await reader.cancel();
  }
}

// Preserve original filtered bytes (including 16-bit colour, interlacing and
// invisible RGB). Only replace the contiguous IDAT stream. Small input slices
// bound the output of even a highly compressible individual inflate call.
export function repackPng(source: Bytes) {
  const view = new DataView(source.buffer, source.byteOffset, source.length);
  let start = 8;
  const idat = (offset: number) => view.getUint32(offset + 4) === 0x49444154;
  while (!idat(start)) start += view.getUint32(start) + 12;
  let cursor = start;
  while (idat(cursor)) cursor += view.getUint32(cursor) + 12;
  const end = cursor;
  cursor = start;
  let offset = 0;
  const data = new ReadableStream<Bytes>({
    pull(controller) {
      if (cursor === end) return controller.close();
      const length = view.getUint32(cursor);
      const n = Math.min(8192, length - offset);
      const i = cursor + 8 + offset;
      controller.enqueue(source.subarray(i, i + n));
      offset += n;
      if (offset === length) {
        cursor += length + 12;
        offset = 0;
      }
    },
  });
  // Even an Adam7 image has at most seven filter bytes and seven
  // partially filled bytes per row. Bound malformed streams too.
  let remaining = (view.getUint32(16) * 8 + 14) * view.getUint32(20);
  const rows = data.pipeThrough(new DecompressionStream("deflate")).pipeThrough(
    new TransformStream<Bytes, Bytes>({
      transform(part, controller) {
        remaining -= part.length;
        if (remaining < 0) throw Error("Oversized PNG stream");
        controller.enqueue(part);
      },
    }),
  );
  return compress(
    rows,
    [source.subarray(0, start)],
    source.subarray(end),
    source.length,
  );
}

const stripPixels = 256 * 1024;
function* strips(ctx: OffscreenCanvasRenderingContext2D) {
  const { width, height } = ctx.canvas;
  const rows = Math.max(1, Math.floor(stripPixels / width));
  for (let y = 0; y < height; y += rows)
    yield ctx.getImageData(0, y, width, Math.min(rows, height - y)).data;
}

// Sample actual pixels across all rows. Downscaling the image to learn a
// palette would invent colours and miss narrow strokes. Use a fixed seed to
// avoid aligning the sample with periodic grid lines or halftones.
function palette(ctx: OffscreenCanvasRenderingContext2D) {
  const { width, height } = ctx.canvas;
  const count = Math.min(stripPixels, width * height);
  const samples = new Uint8Array(count * 4);
  const step = (width * height) / count;
  let seed = 1,
    base = 0,
    pos = 0;
  for (const pixels of strips(ctx)) {
    const end = base + pixels.length / 4;
    while (pos < count && Math.floor((pos + seed / 2 ** 32) * step) < end) {
      const index = Math.floor((pos + seed / 2 ** 32) * step) - base;
      samples.set(pixels.subarray(index * 4, index * 4 + 4), pos++ * 4);
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    }
    base = end;
  }
  return UPNG.quantize([samples.buffer], 256, false).plte.map(
    ({ est }) => est.rgba,
  );
}

export async function indexedPng(
  ctx: OffscreenCanvasRenderingContext2D,
  limit: number,
) {
  const { width, height } = ctx.canvas;
  const colors = palette(ctx);
  const rgb = new Uint8Array(colors.length * 3);
  const alpha = new Uint8Array(colors.length);
  colors.forEach((color, i) => {
    rgb.set([color, color >>> 8, color >>> 16], i * 3);
    alpha[i] = color >>> 24;
  });
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 3], 8);
  const prefix = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("PLTE", rgb),
  ];
  if (alpha.some((a) => a !== 255)) prefix.push(chunk("tRNS", alpha));

  // Bound the exact-colour lookup cache. A photographic source with too many
  // distinct colours is better served by the other candidates.
  const cache = new Map<number, number>();
  function nearest(r: number, g: number, b: number, a: number) {
    const key = r | (g << 8) | (b << 16) | (a << 24);
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    let best = -1,
      distance = Infinity;
    for (let i = 0; i < colors.length; i++) {
      if (alpha[i] !== a) continue;
      const d =
        (rgb[i * 3] - r) ** 2 +
        (rgb[i * 3 + 1] - g) ** 2 +
        (rgb[i * 3 + 2] - b) ** 2;
      if (d < distance) {
        best = i;
        distance = d;
      }
    }
    if (best < 0 || cache.size >= 65536) return -1;
    cache.set(key, best);
    return best;
  }
  let unsuitable = false;
  const iterator = strips(ctx);
  const rows = new ReadableStream<Bytes>({
    pull(controller) {
      const next = iterator.next();
      if (next.done) return controller.close();
      const pixels = next.value;
      const indices = new Uint8Array(
        (pixels.length / (width * 4)) * (width + 1),
      );
      let i = 0,
        j = 0;
      while (i < pixels.length) {
        j++; // PNG filter 0, one byte before each scanline.
        for (let x = 0; x < width; x++, i += 4) {
          const index = nearest(
            pixels[i],
            pixels[i + 1],
            pixels[i + 2],
            pixels[i + 3],
          );
          if (index < 0) {
            unsuitable = true;
            return controller.close();
          }
          indices[j++] = index;
        }
      }
      controller.enqueue(indices);
    },
  });
  const output = await compress(
    rows,
    prefix,
    chunk("IEND", new Uint8Array()),
    limit,
  );
  if (!unsuitable) return output;
}
