import { describe, expect, it } from "vitest";
import { checkStrip, recommendedImage } from "./imageQuality";

describe("compression quality gate", () => {
  const original = new Uint8ClampedArray(1024 * 32 * 4).fill(255);

  it("checks a small damaged region independently from a large white background", () => {
    const pixels = original.slice();
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) pixels[(y * 1024 + x) * 4] -= 15;
    expect(checkStrip(original, pixels, 1024, false)?.qualified).toBe(false);
    expect(checkStrip(original, original, 1024, true)).toEqual({
      qualified: true,
      total: 0,
    });
  });

  it("rejects any alpha change and any visible change to a lossless result, including partial tiles", () => {
    const pixels = original.slice();
    pixels[4092] -= 1;
    expect(checkStrip(original, pixels, 1024, true)).toBeUndefined();
    expect(checkStrip(original, pixels, 1024, false)?.qualified).toBe(true);
    pixels[pixels.length - 1]--;
    expect(checkStrip(original, pixels, 1024, false)).toBeUndefined();
    const edge = new Uint8ClampedArray(33 * 4).fill(255);
    const damaged = edge.slice();
    damaged[128] = 0;
    expect(checkStrip(edge, damaged, 33, false)?.qualified).toBe(false);
  });

  it("keeps the source if only manual options are available", () => {
    expect(
      recommendedImage([
        undefined,
        {
          blob: new Blob(["x"]),
          width: 1,
          height: 1,
          quality: "high",
          qualified: false,
        },
      ]),
    ).toBeUndefined();
  });
});
