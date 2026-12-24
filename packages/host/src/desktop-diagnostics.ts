import { appendFileSync, lstatSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";

type Stage =
  | "library.verify"
  | "quit.flush"
  | "quit.documents"
  | "quit.automation"
  | "quit.sync"
  | "quit.chat";
type Event =
  | `${Stage}.${"begin" | "slow" | "done" | "failed"}`
  | "start"
  | "quit.veto"
  | "quit.ready"
  | "quit.final"
  | "update.auto"
  | "update.manual"
  | "update.failed"
  | "renderer.unresponsive"
  | "renderer.responsive"
  | "renderer.gone"
  | "loop.delay"
  | "sync.slow";

const limit = 512 * 1024;

// Local, low-frequency breadcrumbs. No arbitrary payloads, error messages,
// document identifiers or paths. A queued async logger would lose the final
// shutdown boundary if Node stopped processing callbacks.
export class DesktopDiagnostics {
  private readonly file: string;
  private timer?: ReturnType<typeof setInterval>;
  private last = performance.now();
  private nextAttempt = 0;
  constructor(
    private folder: string,
    private version: string,
  ) {
    this.file = join(folder, "performance.jsonl");
  }
  record(event: Event, elapsedMs?: number) {
    if (performance.now() < this.nextAttempt) return;
    try {
      const resources = process.getActiveResourcesInfo();
      const entry =
        JSON.stringify({
          time: new Date().toISOString(),
          version: this.version,
          pid: process.pid,
          event,
          ms: elapsedMs === undefined ? undefined : Math.round(elapsedMs),
          rssMiB: Math.round(process.memoryUsage.rss() / 1048576),
          handles: resources.length,
          files: resources.filter((name) =>
            /^(FS|FileHandle|CloseReq)/.test(name),
          ).length,
          sockets: resources.filter((name) => /^(TCP|TLS|Pipe)/.test(name))
            .length,
        }) + "\n";
      mkdirSync(this.folder, { recursive: true, mode: 0o700 });
      const stat = lstatSync(this.file, { throwIfNoEntry: false });
      if (stat && (!stat.isFile() || stat.nlink !== 1)) return;
      if (stat && stat.size + Buffer.byteLength(entry) > limit)
        renameSync(this.file, this.file + ".1");
      appendFileSync(this.file, entry, { mode: 0o600 });
    } catch {
      // A full disk or read-only profile must never veto saving or quitting.
      this.nextAttempt = performance.now() + 60_000;
    }
  }
  start() {
    if (this.timer) return;
    this.record("start");
    this.last = performance.now();
    this.timer = setInterval(() => {
      const now = performance.now();
      const late = now - this.last - 2000;
      this.last = now;
      if (late >= 2000) this.record("loop.delay", late);
    }, 2000);
    this.timer.unref();
  }
  stop() {
    clearInterval(this.timer);
    this.timer = undefined;
  }
  trace<T>(stage: Stage, run: () => T) {
    return traceDesktop(this.record.bind(this), stage, run);
  }
}

export async function traceDesktop<T>(
  record: DesktopDiagnostics["record"],
  stage: Stage,
  run: () => T,
) {
  const start = performance.now();
  record(`${stage}.begin`);
  const timeout = setTimeout(
    () => record(`${stage}.slow`, performance.now() - start),
    5000,
  );
  timeout.unref();
  try {
    const result = await run();
    record(`${stage}.done`, performance.now() - start);
    return result;
  } catch (error) {
    record(`${stage}.failed`, performance.now() - start);
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
