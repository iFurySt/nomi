import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { CloudSyncHost } from "./cloud-sync";

it("does not queue timer or focus work behind a slow pull and aborts the outstanding request on disposal", async () => {
  const folder = await mkdtemp(join(tmpdir(), "nomi-sync-quit-"));
  let host: CloudSyncHost | undefined;
  try {
    await writeFile(
      join(folder, "account.enc"),
      JSON.stringify({
        server: "http://127.0.0.1",
        user: "test",
        email: "test@example.invalid",
        token: "fixture",
        sessionId: "session.fixture",
      }),
    );
    let aborted = 0;
    const request = vi.fn(
      (_url: string, options: RequestInit) =>
        new Promise<Response>((_, reject) => {
          options.signal!.addEventListener(
            "abort",
            () => {
              aborted++;
              reject(options.signal!.reason);
            },
            { once: true },
          );
        }),
    );
    host = await CloudSyncHost.open({
      folder,
      deviceName: "test",
      codec: { encrypt: (s) => Buffer.from(s), decrypt: (b) => b.toString() },
      library: async () => folder,
      backup: async () => {},
      prepareConnection: async () => {},
      local: {
        read: async () => {
          throw Error("unexpected read");
        },
        apply: async () => {},
        original: async () => undefined,
      },
      request,
    });
    vi.useFakeTimers();
    const tick = vi.spyOn(host, "tick");
    host.start();
    host.start();
    host.focus(true);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(request).toHaveBeenCalledTimes(1);
    expect(tick).toHaveBeenCalledTimes(1);
    const rejected = expect(
      host.resolve({}, undefined, "queued"),
    ).rejects.toThrow("本次选择未应用");
    await vi.advanceTimersByTimeAsync(4001);
    await rejected;
    expect(request).toHaveBeenCalledTimes(1);
    await Promise.all([host.dispose(), host.dispose()]);
    expect(aborted).toBe(1);
    host.wake();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(tick).toHaveBeenCalledTimes(1);
    expect(host.status.error).toBeUndefined();
  } finally {
    vi.useRealTimers();
    await host?.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

it("defers automatic scans during typing but bounds the wait", async () => {
  const folder = await mkdtemp(join(tmpdir(), "nomi-input-"));
  const host = await CloudSyncHost.open({
    folder,
    now: () => Date.now(),
    deviceName: "test",
    codec: { encrypt: (s) => Buffer.from(s), decrypt: (b) => b.toString() },
    library: async () => folder,
    backup: async () => {},
    prepareConnection: async () => {},
    local: {
      read: async () => {
        throw Error("unexpected read");
      },
      apply: async () => {},
      original: async () => undefined,
    },
  });
  try {
    vi.useFakeTimers();
    const tick = vi.spyOn(host, "tick").mockResolvedValue();
    host.activity();
    host.start();
    for (let i = 0; i < 2; i++) {
      await vi.advanceTimersByTimeAsync(1000);
      host.activity();
    }
    expect(tick).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(tick).toHaveBeenCalledTimes(1);
  } finally {
    await host.dispose();
    vi.useRealTimers();
    await rm(folder, { recursive: true, force: true });
  }
});
