import { it, expect } from "vitest";
import { rotateJpeg, stillFormat } from "./imageCodec";
it("composes four JPEG quarter turns without recompressing the payload", async () => {
  const original = new Uint8Array([
    255, 216, 255, 218, 0, 2, 4, 5, 6, 7, 255, 217,
  ]);
  let data = original;
  for (const orientation of [6, 3, 8, 1]) {
    data = new Uint8Array(await rotateJpeg(data)!.arrayBuffer());
    expect(data.length).toBe(original.length + 36);
    expect(data[31]).toBe(orientation);
    expect(data.slice(38)).toEqual(original.slice(2));
  }
});
it("does not flatten animated PNG, GIF, or WebP", () => {
  const png = Buffer.from(
    "89504e470d0a1a0a000000006163544c00000000000000004944415400000000",
    "hex",
  );
  expect(stillFormat(png)).toBeUndefined();
  png.write("tEXt", 12);
  expect(stillFormat(png)).toBe("image/png");
  expect(stillFormat(Buffer.from("GIF89a0000000000"))).toBeUndefined();
  expect(stillFormat(Buffer.from("RIFF0000WEBPANIM0000"))).toBeUndefined();
  expect(stillFormat(Buffer.from("RIFF0000WEBPVP8X0000\x02"))).toBeUndefined();
});
