import { join } from "node:path";
import { atomicFile, regularFile } from "./document-files";
import {
  diagnosticEvents,
  type DiagnosticEvent,
  type DiagnosticReport,
  type DiagnosticValue,
} from "../../core/src/sync/diagnostics";
import type { SyncConflictBundle } from "./sync-engine";
import type { SyncEntity, SyncRecord } from "../../core/src/sync/protocol";

const week = 7 * 86400000;
const limit = 256;
const integer = (n: unknown): n is number =>
  Number.isSafeInteger(n) && Number(n) >= 0;

// Rebuild entries even on local read. Never pass through data added to the file.
function clean(row: DiagnosticEvent): DiagnosticEvent | undefined {
  if (!row || !integer(row.at) || !diagnosticEvents.includes(row.event)) return;
  const { at, event, cursor, count, status, remote, base } = row;
  return {
    at,
    event,
    ...(integer(cursor) && { cursor }),
    ...(integer(remote) && { remote }),
    ...(integer(base) && { base }),
    ...(integer(count) && { count }),
    ...(integer(status) && status <= 599 && { status }),
  };
}

// A binding owns its own rolling log. Coalesce writes outside the save transaction.
export class SyncDiagnostics {
  private rows: DiagnosticEvent[] = [];
  private writing?: Promise<void>;
  private dirty = false;
  verboseUntil = 0;
  constructor(private file?: string) {}
  static async open(folder: string) {
    const log = new SyncDiagnostics(join(folder, "diagnostics.json"));
    try {
      const saved = JSON.parse(
        (await regularFile(log.file!, 64 * 1024)).toString(),
      );
      if (Array.isArray(saved))
        log.rows = saved
          .slice(-limit)
          .map(clean)
          .filter((row) => row !== undefined);
    } catch {
      /* Missing or damaged diagnostics must not affect sync. */
    }
    return log;
  }
  get events() {
    const now = Date.now();
    return this.rows.filter((row) => row.at > now - week && row.at <= now);
  }
  record(
    event: DiagnosticEvent["event"],
    fields: Partial<Omit<DiagnosticEvent, "event" | "at">> = {},
  ) {
    const row = clean({ ...fields, event, at: Date.now() });
    if (!row) return;
    this.rows = [...this.events.slice(1 - limit), row];
    this.schedule();
  }
  private schedule() {
    if (!this.file) return;
    this.dirty = true;
    if (this.writing) return;
    const path = this.file;
    this.writing = (async () => {
      try {
        do {
          this.dirty = false;
          await atomicFile(path, JSON.stringify(this.rows));
        } while (this.dirty);
      } catch {
        /* Best effort, independent of document durability. */
      } finally {
        this.writing = undefined;
      }
    })();
  }
  flush() {
    return this.writing;
  }
  async clear() {
    this.rows = [];
    this.verboseUntil = 0;
    await this.writing;
    if (this.file) await atomicFile(this.file, JSON.stringify(this.rows));
  }
}

function shape(row: SyncEntity | SyncRecord | null): DiagnosticValue {
  if (!row?.data || ("deleted" in row && row.deleted)) return "missing";
  if (row.kind === "note") {
    if (!row.data.title) return "empty";
    if (
      ["Untitled", "Untitled note", "无标题", "未命名文稿"].includes(
        String(row.data.title),
      )
    )
      return "default-title";
  }
  if (row.kind === "block" && row.data.source === "") return "empty";
  return "present";
}

// Ordinals are only meaningful in this snapshot. No ID, title or source leaves the worker.
export function diagnosticItems(
  bundle?: SyncConflictBundle,
): DiagnosticReport["items"] {
  if (!bundle) return [];
  const owners = new Map<string, string>();
  for (const side of [bundle.local, bundle.remote.records])
    for (const row of side)
      if (row.kind === "order" && Array.isArray(row.data?.blocks))
        for (const block of row.data.blocks)
          owners.set(
            block,
            owners.has(block) && owners.get(block) !== row.id ? "" : row.id,
          );
  const labels = new Map<string, number>();
  return bundle.conflicts
    .slice(0, 40)
    .filter(({ base, local, remote }) =>
      ["document", "note", "order", "block", "asset", "board"].includes(
        (local ?? remote ?? base)?.kind ?? "",
      ),
    )
    .map(({ base, local, remote }) => {
      const { kind, id } = (local ?? remote ?? base)!;
      const owner =
        kind === "block"
          ? owners.get(id)
          : kind === "order" || kind === "note"
            ? id
            : undefined;
      if (owner && !labels.has(owner)) labels.set(owner, labels.size + 1);
      const localState = shape(local),
        remoteState = shape(remote);
      const reason =
        localState === "missing" || remoteState === "missing" || base?.deleted
          ? "deletion"
          : !base
            ? "no-base"
            : kind === "note" && local?.data.title !== remote?.data?.title
              ? "title"
              : kind === "block" && local?.data.source !== remote?.data?.source
                ? "text"
                : "other";
      return {
        kind,
        note: owner ? labels.get(owner) : undefined,
        reason,
        base: integer(base?.version) ? base.version : undefined,
        remote: integer(remote?.version) ? remote.version : undefined,
        localState,
        remoteState,
      };
    });
}
