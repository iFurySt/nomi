import { afterEach, expect, it, vi } from "vitest";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DesktopDiagnostics } from "./desktop-diagnostics";

const folders: string[] = [];
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "nomi-diagnostics-"));
  folders.push(dir);
  const file = join(dir, "performance.jsonl");
  const rows = () =>
    readFileSync(file, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
  return { file, rows, log: new DesktopDiagnostics(dir, "1.2.3") };
}
afterEach(() => {
  vi.useRealTimers();
  for (const dir of folders.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

it("persists in-progress phases before they finish, without serializing thrown values", async () => {
  const { log, file, rows } = fixture();
  vi.useFakeTimers();
  let fail!: (e: Error) => void;
  const blocked = new Promise<void>((_, reject) => (fail = reject));
  const work = log.trace("quit.documents", () => blocked);
  expect(rows()[0].event).toBe("quit.documents.begin");
  await vi.advanceTimersByTimeAsync(5100);
  expect(rows()[1].event).toBe("quit.documents.slow");
  const error = Error("private token /Users/example/document");
  fail(error);
  await expect(work).rejects.toBe(error);
  expect(rows()[2].event).toBe("quit.documents.failed");
  expect(readFileSync(file, "utf8")).not.toContain("private");
  expect(vi.getTimerCount()).toBe(0);
});
it("rotates locally, stays quiet when idle, and does not fail operations if the destination is unusable", async () => {
  const { log, file, rows } = fixture();
  vi.useFakeTimers();
  writeFileSync(file, Buffer.alloc(512 * 1024));
  log.start();
  await vi.advanceTimersByTimeAsync(90000);
  log.stop();
  expect(rows().map((r) => r.event)).toEqual(["start"]);
  expect(statSync(file + ".1").size).toBe(512 * 1024);
  if (process.platform !== "win32")
    expect(statSync(file).mode & 0o777).toBe(0o600);
  const unusable = new DesktopDiagnostics(file, "1.2.3");
  expect(await unusable.trace("library.verify", async () => 42)).toBe(42);
});
