import { describe, it, expect, vi } from "vitest";
import {
  canvasAssetDigest,
  canvasImageMime,
  createCanvasRepository,
} from "./canvas";
describe("canvas attachment boundary", () => {
  it("hashes original bytes independently of filename or reported type", async () => {
    const blob = new Blob(["abc"], { type: "image/png" });
    expect(await canvasAssetDigest(blob)).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(await canvasImageMime(blob)).toBeUndefined();
  });
  it("reuses a verified desktop digest only for the exact returned blob", async () => {
    const bytes = new TextEncoder().encode("abc");
    const sha256 = await canvasAssetDigest(new Blob([bytes]));
    const requestDocuments = vi.fn(async () => ({
      ok: true,
      value: { bytes, mime: "image/jpeg", sha256 },
    }));
    vi.stubGlobal("window", { nomiDesktop: { requestDocuments } });
    const hash = vi.spyOn(crypto.subtle, "digest");
    try {
      const original = await createCanvasRepository("local").asset(
        "photo",
        sha256,
      );
      expect(requestDocuments).toHaveBeenCalledWith(
        "asset",
        expect.objectContaining({ id: "photo", expectedHash: sha256 }),
      );
      expect(await canvasAssetDigest(original!)).toBe(sha256);
      expect(hash).not.toHaveBeenCalled();
      expect(await canvasAssetDigest(original!.slice(0, 1))).not.toBe(sha256);
      expect(hash).toHaveBeenCalledTimes(1);
    } finally {
      hash.mockRestore();
      vi.unstubAllGlobals();
    }
  });
  it("recognizes raster headers and leaves active formats as attachments", async () => {
    expect(
      await canvasImageMime(
        new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])]),
      ),
    ).toBe("image/png");
    expect(await canvasImageMime(new Blob(["GIF89a"]))).toBe("image/gif");
    expect(
      await canvasImageMime(
        new Blob(['<svg onload="alert(1)"></svg>'], { type: "image/svg+xml" }),
      ),
    ).toBeUndefined();
    expect(
      await canvasImageMime(new Blob(["<html>"], { type: "image/png" })),
    ).toBeUndefined();
  });
  it("recognizes AVIF brands only within the file type box", async () => {
    const detect = (header: string) =>
      canvasImageMime(new Blob([header], { type: "image/avif" }));
    expect(await detect("\0\0\0\x10ftypavif0000")).toBe("image/avif");
    expect(await detect("\0\0\0\x14ftypavis0000msf1")).toBe("image/avif");
    expect(await detect("\0\0\0\x18ftypmif10000miafavif")).toBe("image/avif");
    for (const header of [
      "\0\0\0\x14ftypheic0000mif1avif",
      "\0\0\0\x14ftypisomavifav01",
      "\0\0\0\x18ftypavif0000",
      "\0\0\0\x10mdatavif0000",
    ])
      expect(await detect(header)).toBeUndefined();
  });
  it("only enables local HEIC imports with the native bridge", async () => {
    const file = new Blob(["\0\0\0\x18ftypmif10000miafheic"]);
    expect(await canvasImageMime(file)).toBeUndefined();
    vi.stubGlobal("window", { nomiPreview: { heic: vi.fn() } });
    try {
      expect(await canvasImageMime(file)).toBe("image/heic");
      expect(await canvasImageMime(new Blob(["\0\0\0\x10ftypheix0000"]))).toBe(
        "image/heic",
      );
      expect(
        await canvasImageMime(new Blob(["\0\0\0\x14ftypmif10000miaf"])),
      ).toBeUndefined();
      expect(
        await canvasImageMime(new Blob(["\0\0\0\x10ftypisom0000"])),
      ).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("rejects oversized originals before hashing", async () => {
    await expect(
      canvasAssetDigest(new Blob([new Uint8Array(20 * 1024 * 1024 + 1)])),
    ).rejects.toThrow(/20 MiB/);
  });
});
