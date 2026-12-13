import { expect, it } from "vitest";
import { resizeRows } from "./imageResize";

it("preserves flat color through the frame edges and reads each scanline once", () => {
  const source = { width: 13, height: 521 };
  const target = { width: 4, height: 153 };
  const color = [56, 117, 101, 176];
  const line = new Uint8ClampedArray(Array(source.width).fill(color).flat());
  let reads = 0,
    writes = 0;
  resizeRows(
    source,
    target,
    (y) => {
      expect(y).toBe(reads++);
      return line;
    },
    (y, row) => {
      expect(y).toBe(writes++);
      expect([...row]).toEqual(Array(target.width).fill(color).flat());
    },
  );
  expect(reads).toBe(source.height);
  expect(writes).toBe(target.height);
});

it("avoids color bleed into translucent edges when reducing to one pixel", () => {
  resizeRows(
    { width: 2, height: 1 },
    { width: 1, height: 1 },
    () => new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 0]),
    (_, row) => expect([...row]).toEqual([255, 0, 0, 128]),
  );
});

it("suppresses aliasing of dense stripes while retaining an isolated stroke", () => {
  const pixels = new Uint8ClampedArray(224 * 4).fill(255);
  for (let x = 0; x < 112; x += 2) pixels.fill(0, x * 4, x * 4 + 3);
  pixels.fill(0, 169 * 4, 169 * 4 + 3);
  resizeRows(
    { width: 224, height: 1 },
    { width: 100, height: 1 },
    () => pixels,
    (_, row) => {
      for (let x = 4; x < 46; x++)
        expect(Math.abs(row[4 * x] - 127.5)).toBeLessThan(1);
      expect(row[75 * 4]).toBeLessThan(150);
      expect(row[74 * 4]).toBeGreaterThan(230);
    },
  );
});
