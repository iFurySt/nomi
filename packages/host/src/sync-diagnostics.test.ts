import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { CloudSyncHost } from "./cloud-sync";
import { SyncDiagnostics } from "./sync-diagnostics";

it("bounds logs, scrubs unexpected fields on reload and clears the binding", async () => {
  const folder = await mkdtemp(join(tmpdir(), "nomi-diagnostic-"));
  const file = join(folder, "diagnostics.json");
  try {
    const at = Date.now();
    await writeFile(
      file,
      JSON.stringify([
        { at, event: "save", count: "private", error: "private" },
        { at, event: "private" },
        { at: at - 8 * 86400000, event: "poll" },
        { at: at + 86400000, event: "commit" },
      ]),
    );
    const log = await SyncDiagnostics.open(folder);
    expect(log.events).toEqual([{ at, event: "save" }]);
    for (let cursor = 0; cursor < 300; cursor++) log.record("pull", { cursor });
    await log.flush();
    expect((await SyncDiagnostics.open(folder)).events).toHaveLength(256);
    expect(log.events.at(-1)?.cursor).toBe(299);
    log.verboseUntil = at + 60000;
    await log.clear();
    expect(log.verboseUntil).toBe(0);
    expect(await readFile(file, "utf8")).toBe("[]");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

it("sends only the frozen host preview to the signed-in server, rejects stale requests and duplicate clicks", async () => {
  const folder = await mkdtemp(join(tmpdir(), "nomi-diagnostic-"));
  try {
    await writeFile(
      join(folder, "account.enc"),
      JSON.stringify({
        server: "https://example.invalid/api",
        user: "private",
        email: "private@example.invalid",
        token: "private",
        sessionId: "private",
      }),
    );
    const request = vi.fn(async (_url: string, _options: RequestInit) =>
      Response.json({ id: "NOMI-ABCDEFGHIJKLMNOP" }),
    );
    const host = await CloudSyncHost.open({
      folder,
      deviceName: "private",
      version: "1.2.3",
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
    const old = await host.previewDiagnostics();
    const p = await host.previewDiagnostics();
    expect(request).not.toHaveBeenCalled();
    await expect(host.sendDiagnostics(old.token)).rejects.toThrow();
    const raw = JSON.stringify(p.report);
    expect(raw).not.toMatch(/private|example.invalid/);
    p.report.version = "private";
    const sent = host.sendDiagnostics(p.token);
    await expect(host.sendDiagnostics(p.token)).rejects.toThrow();
    expect((await sent).lastId).toBe("NOMI-ABCDEFGHIJKLMNOP");
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toBe(
      "https://example.invalid/api/v1/diagnostics",
    );
    expect(request.mock.calls[0][1].body).toBe(raw);
    await expect(host.sendDiagnostics(p.token)).rejects.toThrow();
    const retry = await host.previewDiagnostics();
    request.mockResolvedValueOnce(Response.json({ id: "private" }));
    await expect(host.sendDiagnostics(retry.token)).rejects.toThrow();
    await host.logout();
    await expect(host.sendDiagnostics(retry.token)).rejects.toThrow();
    expect((await host.previewDiagnostics()).destination).toBeUndefined();
    expect((await host.previewDiagnostics()).lastId).toBeUndefined();
    await host.dispose();
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
