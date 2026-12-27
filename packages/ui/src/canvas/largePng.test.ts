import { crc32, deflateSync, inflateSync } from "node:zlib";
import { expect, it } from "vitest";
import { canCompressImage, canEncodeImage } from "./imageDimensions";
import { indexedPng, repackPng } from "./largePng";

function chunk(type: string, data: Buffer = Buffer.alloc(0)) {
  const bytes = Buffer.alloc(data.length + 12);
  bytes.writeUInt32BE(data.length);
  bytes.write(type, 4);
  data.copy(bytes, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
  return bytes;
}

async function decode(blob: Blob) {
  const bytes = Buffer.from(await blob.arrayBuffer());
  const chunks = new Map<string, Buffer>();
  for (let i = 8; i < bytes.length;) {
    const size = bytes.readUInt32BE(i);
    const type = bytes.toString("ascii", i + 4, i + 8);
    const part = bytes.subarray(i + 8, i + 8 + size);
    expect(chunk(type, part).equals(bytes.subarray(i, i + 12 + size))).toBe(
      true,
    );
    chunks.set(
      type,
      Buffer.concat([chunks.get(type) ?? Buffer.alloc(0), part]),
    );
    i += 12 + size;
  }
  expect(chunks.has("IEND")).toBe(true);
  return { chunks, rows: inflateSync(chunks.get("IDAT")!) };
}

it("admits 48 and 64 MP originals without lifting the transform or import limits", () => {
  const phone = { width: 8064, height: 6048 };
  expect(canCompressImage(phone)).toBe(true);
  expect(canEncodeImage(phone)).toBe(false);
  expect(canCompressImage({ width: 8000, height: 8000 })).toBe(true);
  expect(canCompressImage({ width: 8001, height: 8000 })).toBe(false);
  expect(canCompressImage({ width: 1, height: 32769 })).toBe(false);
});

it("repacks split IDATs without losing precision, hidden RGB or trailing metadata", async () => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2048);
  header.writeUInt32BE(2, 4);
  header.set([16, 6], 8);
  const raw = Buffer.alloc(2 * (2048 * 8 + 1));
  raw.set([0, 0xff, 0x01, 0x23, 0x45, 0x67, 0x89]);
  const compressed = deflateSync(raw, { level: 0 });
  const text = Buffer.from("Note\0Sample");
  const source = Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", compressed.subarray(0, 3)),
    chunk("IDAT", compressed.subarray(3)),
    chunk("tEXt", text),
    chunk("IEND"),
  ]);
  const output = await repackPng(source);
  expect(output!.size).toBeLessThan(source.length);
  const { chunks, rows } = await decode(output!);
  expect(chunks.get("IHDR")).toEqual(header);
  expect(chunks.get("tEXt")).toEqual(text);
  expect(rows.equals(raw)).toBe(true);
  expect(
    await repackPng(new Uint8Array(await output!.arrayBuffer())),
  ).toBeUndefined();
});

it("uses a single palette and bounded strips through the last partial row group", async () => {
  const width = 4032,
    height = 3024;
  const ctx = {
    canvas: { width, height },
    getImageData(x: number, y: number, w: number, h: number) {
      expect(x).toBe(0);
      expect(w * h).toBeLessThanOrEqual(256 * 1024);
      expect(y + h).toBeLessThanOrEqual(height);
      const data = new Uint8ClampedArray(w * h * 4);
      for (let row = 0; row < h; row++)
        if ((row + y) % 2) data.fill(255, row * w * 4, (row + 1) * w * 4);
      return { data };
    },
  } as unknown as OffscreenCanvasRenderingContext2D;
  const image = await indexedPng(ctx, 1_000_000);
  const { chunks, rows } = await decode(image!);
  expect(chunks.get("IHDR")!.readUInt32BE(0)).toBe(width);
  expect(chunks.get("IHDR")!.readUInt32BE(4)).toBe(height);
  expect(rows.length).toBe((width + 1) * height);
  const alpha = chunks.get("tRNS")!;
  for (let y = 0; y < height; y++)
    expect(alpha[rows[y * (width + 1) + width]]).toBe((y % 2) * 255);
});

it("discards partial results when a rare alpha value cannot be represented", async () => {
  const ctx = {
    canvas: { width: 1024, height: 1024 },
    getImageData(_: number, y: number, w: number, h: number) {
      const data = new Uint8ClampedArray(w * h * 4).fill(255);
      if (y === 768) data[7] = 120;
      return { data };
    },
  } as unknown as OffscreenCanvasRenderingContext2D;
  expect(await indexedPng(ctx, 1_000_000)).toBeUndefined();
});
