import { createCanvasDocument } from "@nomi/core";
import { canvasAssetDigest } from "@nomi/platform";
import { describe, expect, it, vi } from "vitest";
import ImageWorker from "../canvas/image.worker?worker";
import {
  compressionSelection,
  applyImages,
  estimateImages,
  retryImage,
  noteImages,
} from "./noteCompression";

vi.mock("../canvas/image.worker?worker", () => ({ default: vi.fn() }));

async function batchFixture(extra = 0) {
  const { doc, note, item } = fixture();
  const blob = new Blob(["original"], { type: item.meta.mime });
  item.meta.bytes = blob.size;
  item.meta.sha256 = await canvasAssetDigest(blob);
  const more = Array.from({ length: extra }, (_, i) => "extra." + i);
  for (const id of ["middle", "last", ...more]) {
    doc.assets.push({ ...item.meta, id });
    doc.blocks.push({ id, type: "image", asset: id });
    note.blocks.push(id);
  }
  const asset = vi.fn(async () => blob);
  const controller = new AbortController();
  const stop = vi.fn();
  const worker = vi.mocked(ImageWorker).mockReset();
  const attempts: (
    | "done"
    | "error"
    | "messageerror"
    | "abort"
    | "failed"
    | "silent"
    | "unsupported"
  )[] = [];
  class TestWorker {
    terminate = stop;
    onmessage?: (event: { data: unknown }) => void;
    onerror?: () => void;
    onmessageerror?: () => void;
    postMessage() {
      const result = attempts.shift() ?? "done";
      if (result === "silent") return;
      if (result !== "done" && result !== "unsupported")
        this.onmessage?.({ data: item.image });
      if (result === "error") return this.onerror?.();
      if (result === "messageerror") return this.onmessageerror?.();
      if (result === "abort") return controller.abort();
      if (result === "done")
        this.onmessage?.({ data: { ...item.image, quality: "balanced" } });
      this.onmessage?.({ data: result });
    }
  }
  worker.mockImplementation(TestWorker as unknown as typeof ImageWorker);
  const run = () =>
    estimateImages(doc, note.id, { asset }, controller.signal, vi.fn());
  return { run, asset, worker, stop, attempts, doc, blob, controller };
}

function fixture() {
  const doc = createCanvasDocument();
  const note = doc.notes[0];
  const meta = {
    id: "source",
    name: "one.png",
    mime: "image/png",
    bytes: 100,
    sha256: "1".repeat(64),
  };
  doc.assets.push(meta);
  const ids = ["one", "two"];
  for (const id of ids) {
    doc.blocks.push({ id, type: "image", asset: meta.id });
    note.blocks.push(id);
  }
  const image = {
    width: 100,
    height: 50,
    quality: "high" as const,
    blob: new Blob(["a"], { type: "image/webp" }),
  };
  const item = { ids, meta, image };
  const data = {
    current: { current: doc },
    edit: vi.fn(),
    flush: vi.fn(async () => true),
  };
  return { doc, note, item, data };
}

describe("current note image compression", () => {
  it("retries a broken worker once with the same original and discards partial offers", async () => {
    const { run, attempts, asset, stop } = await batchFixture();
    attempts.push("done", "error", "done");
    const result = await run();
    expect(result.failed).toBe(0);
    expect(result.rows).toHaveLength(3);
    const row = result.rows[1];
    expect("options" in row && row.options.filter(Boolean)).toMatchObject([
      { quality: "balanced" },
    ]);
    expect(asset).toHaveBeenCalledTimes(3);
    expect(stop).toHaveBeenCalledTimes(4);
  });

  it("keeps earlier and later images when both attempts fail mid-batch", async () => {
    const { run, attempts, stop } = await batchFixture();
    attempts.push("done", "messageerror", "error");
    const result = await run();
    expect(result.failed).toBe(1);
    expect(result.rows.map((row) => row.meta.id)).toEqual([
      "source",
      "middle",
      "last",
    ]);
    expect(result.rows[1]).toMatchObject({ failed: true });
    expect(result.rows[1]).not.toHaveProperty("options");
    expect(stop).toHaveBeenCalledTimes(4);
  });

  it("retries codec failures once and counts repeated references only after both failures", async () => {
    const { run, attempts, stop } = await batchFixture();
    attempts.push("failed", "failed", "failed", "done");
    const result = await run();
    expect(result.failed).toBe(2);
    expect(result.rows[0]).toMatchObject({ failed: true, ids: ["one", "two"] });
    expect(result.rows[1]).toMatchObject({ pending: false });
    expect(stop).toHaveBeenCalledTimes(5);
  });

  it("manually retries only the failed row and keeps other candidates intact", async () => {
    const { run, attempts, asset, doc } = await batchFixture();
    attempts.push("done", "failed", "failed");
    const result = await run();
    const failed = result.rows[1];
    if (!("failed" in failed)) throw Error("Expected failed row");
    const retry = () =>
      retryImage(
        result,
        failed,
        doc.id,
        { asset },
        new AbortController().signal,
      );
    asset.mockClear();
    attempts.push("failed", "failed");
    expect(await retry()).toBe(result);
    const recovered = await retry();
    expect(recovered.failed).toBe(0);
    expect(recovered.rows[0]).toBe(result.rows[0]);
    expect(recovered.rows[2]).toBe(result.rows[2]);
    expect(recovered.rows[1]).toMatchObject({
      pending: false,
      meta: { id: "middle" },
    });
    expect(asset.mock.calls).toEqual([
      [failed.meta.id, failed.meta.sha256],
      [failed.meta.id, failed.meta.sha256],
    ]);
  });

  it("recovers from a read error and rejects an invalid original before retrying", async () => {
    const { run, asset, blob, stop } = await batchFixture();
    asset
      .mockRejectedValueOnce(Error("read"))
      .mockResolvedValueOnce(blob)
      .mockResolvedValueOnce(new Blob(["tampered"]));
    const result = await run();
    expect(result.failed).toBe(0);
    expect(result.rows).toHaveLength(3);
    expect(asset).toHaveBeenCalledTimes(5);
    expect(stop).toHaveBeenCalledTimes(3);
  });

  it("terminates a silent worker, retries, and leaves no active timeout", async () => {
    const { run, attempts, stop, worker } = await batchFixture();
    attempts.push("silent");
    vi.useFakeTimers();
    try {
      const job = run();
      await vi.waitFor(() => expect(worker).toHaveBeenCalledOnce());
      await vi.advanceTimersByTimeAsync(120_000);
      expect((await job).failed).toBe(0);
      expect(stop).toHaveBeenCalledTimes(4);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("skips unsupported inputs without retrying", async () => {
    const { run, attempts, stop } = await batchFixture();
    attempts.push("unsupported");
    const result = await run();
    expect(result.failed).toBe(0);
    expect(result.rows).toHaveLength(2);
    expect(stop).toHaveBeenCalledTimes(3);
  });

  it.each([
    // Logical processors, RAM tier (GiB), format, height, concurrent reads.
    [2, 16, "png", 1000, 1],
    [4, 16, "png", 1000, 2],
    [12, undefined, "png", 2000, 2],
    [12, 4, "png", 2000, 1],
    [12, 8, "png", 2000, 2],
    [12, 16, "png", 2000, 5],
    [12, 16, "jpeg", 2000, 8],
    [24, 32, "webp", 1000, 8],
    [12, 16, "jpeg", 4100, 6],
    [12, 16, "png", 4100, 1],
    [12, 16, "jpeg", 8100, 1],
    [12, 16, "png", undefined, 1],
  ])(
    "schedules %i cores / %s GiB / %s / height %s at %i concurrent reads",
    async (hardwareConcurrency, deviceMemory, format, height, expected) => {
      const { run, asset, doc } = await batchFixture(7);
      vi.stubGlobal("navigator", { hardwareConcurrency, deviceMemory });
      try {
        for (const meta of doc.assets)
          Object.assign(meta, { width: 3000, height, mime: "image/" + format });
        const job = run();
        expect(asset).toHaveBeenCalledTimes(expected);
        expect((await job).rows.map((row) => row.meta.id)).toEqual(
          doc.assets.map((meta) => meta.id),
        );
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it("accounts for original bytes as well as pixels in the active set", async () => {
    const { run, asset, doc } = await batchFixture();
    vi.stubGlobal("navigator", { hardwareConcurrency: 8, deviceMemory: 4 });
    try {
      // Three 5 MP JPEGs fit unless their compressed inputs are large.
      for (const meta of doc.assets)
        Object.assign(meta, { width: 2500, height: 2000, mime: "image/jpeg" });
      const small = run();
      expect(asset).toHaveBeenCalledTimes(3);
      await small;
      asset.mockClear();
      for (const meta of doc.assets) meta.bytes = 16 * 1024 * 1024;
      const large = run();
      expect(asset).toHaveBeenCalledTimes(2);
      // The mock returns the original small blob. Its length must still be checked.
      expect((await large).failed).toBe(4);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("refills a free slot before a slow neighbor finishes without reordering rows", async () => {
    const { run, asset, doc, blob } = await batchFixture();
    vi.stubGlobal("navigator", { hardwareConcurrency: 4, deviceMemory: 8 });
    let release!: (value: Blob) => void;
    const slow = new Promise<Blob>((resolve) => {
      release = resolve;
    });
    asset.mockReturnValueOnce(slow);
    try {
      for (const meta of doc.assets)
        Object.assign(meta, { width: 320, height: 240 });
      const job = run();
      expect(asset).toHaveBeenCalledTimes(2);
      await vi.waitFor(() => expect(asset).toHaveBeenCalledTimes(3));
      release(blob);
      expect((await job).rows.map((row) => row.meta.id)).toEqual([
        "source",
        "middle",
        "last",
      ]);
    } finally {
      release(blob);
      vi.unstubAllGlobals();
    }
  });

  it("aborts all active workers without starting the queued images", async () => {
    const { run, asset, doc, stop, worker, attempts, controller } =
      await batchFixture(4);
    vi.stubGlobal("navigator", { hardwareConcurrency: 6, deviceMemory: 8 });
    try {
      for (const meta of doc.assets)
        Object.assign(meta, { width: 320, height: 240 });
      attempts.push("silent", "silent", "silent", "silent");
      const job = run();
      await vi.waitFor(() => expect(worker).toHaveBeenCalledTimes(4));
      controller.abort();
      await expect(job).rejects.toMatchObject({ name: "AbortError" });
      expect(stop).toHaveBeenCalledTimes(4);
      expect(asset).toHaveBeenCalledTimes(4);
    } finally {
      controller.abort();
      vi.unstubAllGlobals();
    }
  });

  it("stops the current worker and never retries cancellation", async () => {
    const { run, attempts, stop } = await batchFixture();
    attempts.push("abort");
    await expect(run()).rejects.toMatchObject({ name: "AbortError" });
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("includes a 48 MP photo once and skips assets beyond the import budget", () => {
    const { doc, note, item } = fixture();
    Object.assign(item.meta, { mime: "image/jpeg", width: 8064, height: 6048 });
    expect([...noteImages(doc, note.id).groups.keys()]).toEqual([item.meta.id]);
    Object.assign(item.meta, { width: 8001, height: 8000 });
    expect(noteImages(doc, note.id).groups.size).toBe(0);
  });
  it("keeps originals until selected and applies pending column choices only when available", () => {
    const { item } = fixture();
    const rows = ["a", "b"].map((id) => ({
      meta: { ...item.meta, id },
      ids: [id],
      pending: true,
      options: [undefined, { ...item.image, qualified: true }],
    }));
    expect(compressionSelection(rows, new Map())).toEqual({
      candidates: [],
      before: 200,
      after: 200,
    });
    const selection = new Map([
      ["a", 1],
      ["b", 0],
    ]);
    for (const row of rows) row.pending = false;
    expect(compressionSelection(rows, selection).after).toBe(101);
    expect(compressionSelection(rows, selection).candidates).toHaveLength(1);
  });
  it("includes HEIC image and imported file references only with native decoding", () => {
    const { doc, note, item } = fixture();
    Object.assign(item.meta, {
      mime: "application/octet-stream",
      name: "Photo.HEIC",
    });
    doc.blocks.push({ id: "ios", type: "file", asset: item.meta.id });
    note.blocks.push("ios");
    expect(noteImages(doc, note.id).groups.size).toBe(0);
    vi.stubGlobal("window", { nomiPreview: { heic: vi.fn() } });
    try {
      expect(noteImages(doc, note.id).groups.get(item.meta.id)).toMatchObject({
        ids: ["one", "two", "ios"],
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("keeps history in document order, groups repeated assets and excludes shared blocks and child images", () => {
    const { doc, note, item } = fixture();
    doc.blocks.push(
      { id: "shared", type: "image", asset: item.meta.id },
      { id: "child-only", type: "image", asset: item.meta.id },
      {
        id: "done",
        type: "image",
        asset: "already",
        imageEdit: {
          originalBytes: 125,
          originalMime: "image/png",
          compressed: true,
        },
      },
    );
    doc.assets.push({ ...item.meta, id: "already" });
    note.blocks.push("shared", "done");
    doc.notes.push({ ...note, id: "child", blocks: ["shared", "child-only"] });
    const { groups, total } = noteImages(doc, note.id);
    expect(total).toBe(4);
    expect([...groups.values()]).toEqual([
      { meta: item.meta, ids: item.ids },
      {
        meta: doc.assets.at(-1),
        history: {
          originalBytes: 125,
          originalMime: "image/png",
          compressed: true,
        },
      },
    ]);
  });
  it("does not even read an already compressed asset or its duplicate", async () => {
    const { doc, note } = fixture();
    Object.assign(doc.blocks.at(-1)!, {
      imageEdit: {
        originalBytes: 120,
        originalMime: "image/png",
        compressed: true,
      },
    });
    const asset = vi.fn();
    const estimate = await estimateImages(
      doc,
      note.id,
      { asset },
      new AbortController().signal,
      vi.fn(),
    );
    expect(asset).not.toHaveBeenCalled();
    expect(estimate.rows).toEqual([
      {
        meta: doc.assets[0],
        history: {
          originalBytes: 120,
          originalMime: "image/png",
          compressed: true,
        },
      },
    ]);
  });
  it("applies mixed presets once per original and keeps unselected or incompatible images intact", async () => {
    const { doc, note, item, data } = fixture();
    const second = { ...item.meta, id: "second" };
    doc.assets.push(second);
    doc.blocks.push({ id: "third", type: "image", asset: second.id });
    note.blocks.push("third");
    const jpeg = {
      ...item.image,
      blob: new Blob(["jpg"], { type: "image/jpeg" }),
    };
    const rows = [
      { ...item, pending: false, options: [jpeg, undefined, item.image] },
      {
        meta: second,
        ids: ["third"],
        pending: false,
        options: [undefined, undefined, item.image],
      },
      {
        meta: { ...item.meta, id: "skip" },
        ids: ["skip"],
        pending: false,
        options: [jpeg],
      },
    ];
    const selection = new Map([
      [item.meta.id, 0],
      [second.id, 0],
    ]);
    expect(compressionSelection(rows, selection)).toMatchObject({
      before: 300,
      after: 203,
      candidates: [{ ids: item.ids }],
    });
    selection.set(second.id, 2);
    const { candidates, after } = compressionSelection(rows, selection);
    expect(after).toBe(104);
    await applyImages(data, note.id, doc.id, candidates, vi.fn());
    expect(data.edit.mock.calls[0][0]).toMatchObject([
      { id: "one", additionalIds: ["two"], asset: { mime: "image/jpeg" } },
      { id: "third", asset: { mime: "image/webp" } },
    ]);
  });
  it("checks for conflicting changes after flushing, before any writes", async () => {
    const { doc, note, item, data } = fixture();
    data.flush.mockImplementationOnce(async () => {
      doc.notes.push({ ...note, id: "other", blocks: ["one"] });
      return true;
    });
    await expect(
      applyImages(data, note.id, doc.id, [item], vi.fn()),
    ).rejects.toThrow();
    expect(data.edit).not.toHaveBeenCalled();
  });
  it("hands the last batch to the editor without waiting on disk again", async () => {
    const { doc, note, item, data } = fixture();
    const progress = vi.fn();
    await applyImages(data, note.id, doc.id, [item], progress);
    expect(data.flush).toHaveBeenCalledTimes(1);
    expect(data.edit.mock.calls[0][0]).toMatchObject([
      { id: "one", additionalIds: ["two"] },
    ]);
    expect(data.edit.mock.calls[0][2]).toMatchObject([
      { blob: item.image.blob, asset: { mime: "image/webp", bytes: 1 } },
    ]);
    expect(progress).not.toHaveBeenCalled();
  });
  it("stops before the next batch if the preceding save failed", async () => {
    const { doc, note, item, data } = fixture();
    const progress = vi.fn();
    const candidates = Array.from({ length: 601 }, (_, i) => {
      const id = "block." + i;
      const meta = { ...item.meta, id: "asset." + i };
      doc.assets.push(meta);
      doc.blocks.push({ id, type: "image", asset: meta.id });
      note.blocks.push(id);
      return { ...item, meta, ids: [id] };
    });
    data.flush.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await expect(
      applyImages(data, note.id, doc.id, candidates, progress),
    ).rejects.toThrow();
    expect(data.edit).toHaveBeenCalledTimes(1);
    expect(data.edit.mock.calls[0][0]).toHaveLength(600);
    expect(progress).not.toHaveBeenCalled();
  });
});
