import { describe, expect, it, vi } from "vitest";
import { canvasAssetDigest } from "@nomi/platform";
import { assetPreview, clearAssetPreviews } from "./assetPreview";

const blob = new Blob(["<svg/>"], { type: "image/svg+xml" });
async function metadata() {
  return {
    id: "photo",
    name: "photo.svg",
    mime: blob.type,
    bytes: blob.size,
    sha256: await canvasAssetDigest(blob),
  };
}

function waitForPreview(view: ReturnType<typeof assetPreview>) {
  return new Promise<() => void>((resolve) => {
    const release = view.subscribe(() => resolve(release));
  });
}

describe("local asset previews", () => {
  it("hands off pending and verified originals, releasing unrendered URLs", async () => {
    const meta = await metadata();
    const repo = { asset: vi.fn(async () => blob) };
    const first = assetPreview(repo, "home", meta);
    const stop = first.subscribe(() => {});
    stop();
    const next = assetPreview(repo, "home", meta);
    const leave = await waitForPreview(next);
    expect(repo.asset).toHaveBeenCalledTimes(1);
    const url = next.snapshot()!.url;
    expect(url).toMatch(/^blob:/);
    leave();
    const moved = assetPreview(repo, "home", meta);
    expect(moved.snapshot()?.url).toBe(url);
    const release = moved.subscribe(() => {});
    await Promise.resolve();
    expect(repo.asset).toHaveBeenCalledTimes(1);
    expect(moved.snapshot()?.url).toBe(url);
    release();
    await Promise.resolve();
    expect(moved.snapshot()).toBeUndefined();
    await expect(fetch(url)).rejects.toThrow();
  });
  it("reuses a decoded image after navigation and releases it after idle expiry", async () => {
    const meta = await metadata();
    const repo = { asset: vi.fn(async () => blob) };
    const view = assetPreview(repo, "home", meta);
    const leave = await waitForPreview(view);
    const url = view.snapshot()!.url;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      view.loaded(url, { width: 600, height: 300 });
      leave();
      await Promise.resolve();
      vi.advanceTimersByTime(60_000);
      const back = assetPreview(repo, "home", meta);
      expect(back.snapshot()?.size).toEqual({ width: 600, height: 300 });
      const stop = back.subscribe(() => {});
      vi.advanceTimersByTime(300_000);
      expect(back.snapshot()?.url).toBe(url);
      expect(repo.asset).toHaveBeenCalledTimes(1);
      stop();
      await Promise.resolve();
      vi.advanceTimersByTime(300_000);
      expect(view.snapshot()).toBeUndefined();
      await expect(fetch(url)).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });
  it("bounds idle images and clears the repository on disposal", async () => {
    const meta = await metadata();
    const repo = { asset: async () => blob };
    const view = (id: string) =>
      assetPreview(repo, "home", { ...meta, id, width: 1, height: 1 });
    for (let i = 0; i < 65; i++) {
      const item = view(String(i));
      const leave = await waitForPreview(item);
      item.loaded(item.snapshot()!.url, { width: 1, height: 1 });
      leave();
      await Promise.resolve();
    }
    expect(view("0").snapshot()).toBeUndefined();
    expect(view("1").snapshot()?.url).toBeTruthy();
    clearAssetPreviews(repo);
    expect(view("1").snapshot()).toBeUndefined();
  });
  it("isolates HEIC originals from cached display pixels and releases both URLs", async () => {
    const original = new Blob(["original"]);
    const meta = {
      ...(await metadata()),
      name: "camera.HEIC",
      mime: "application/octet-stream",
      bytes: original.size,
      sha256: await canvasAssetDigest(original),
    };
    const repo = { asset: async () => original };
    const heic = vi.fn(async () => new Uint8Array([255, 216, 255, 1]));
    vi.stubGlobal("window", { nomiPreview: { heic } });
    try {
      const wrong = assetPreview(repo, "home", {
        ...meta,
        sha256: "0".repeat(64),
      });
      const stop = await waitForPreview(wrong);
      expect(heic).not.toHaveBeenCalled();
      stop();
      const view = assetPreview(repo, "home", meta);
      const leave = await waitForPreview(view);
      const { url, originalUrl, blob } = view.snapshot()!;
      expect(blob).toBe(original);
      expect((await fetch(url)).headers.get("content-type")).toBe("image/jpeg");
      expect(await (await fetch(originalUrl!)).text()).toBe("original");
      view.loaded(url, { width: 90, height: 56 });
      leave();
      await Promise.resolve();
      const back = assetPreview(repo, "home", meta);
      expect(back.snapshot()?.url).toEqual(url);
      expect(heic).toHaveBeenCalledOnce();
      clearAssetPreviews(repo);
      await expect(fetch(url)).rejects.toThrow();
      await expect(fetch(originalUrl!)).rejects.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("isolates libraries and versions, and never displays mismatched bytes", async () => {
    const meta = await metadata();
    const repo = { asset: vi.fn(async () => blob) };
    const view = assetPreview(repo, "home", meta);
    const leave = await waitForPreview(view);
    expect(view.snapshot()?.blob).toBe(blob);
    expect(assetPreview({ ...repo }, "home", meta).snapshot()).toBeUndefined();
    expect(assetPreview(repo, "other", meta).snapshot()).toBeUndefined();
    const changed = assetPreview(repo, "home", {
      ...meta,
      sha256: "0".repeat(64),
    });
    expect(changed.snapshot()).toBeUndefined();
    const stop = await waitForPreview(changed);
    expect(changed.snapshot()?.error).toContain("校验");
    expect(changed.snapshot()?.url).toBe("");
    stop();
    leave();
  });
});
