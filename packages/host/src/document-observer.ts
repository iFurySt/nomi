import { createHash } from "node:crypto";
import { watch, type FSWatcher } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { join, sep } from "node:path";
import type { CanvasDocument } from "../../core/src/canvas/index";
import { packageFile, packageHash } from "./nomi-package";

// Some volumes cannot subscribe recursively. Compare names and metadata on
// those volumes only. Never walk through symlinks or read attachment bytes.
async function metadata(
  root: string,
  folder: string,
  key: string,
  signal: AbortSignal,
) {
  const hash = createHash("sha256");
  const pending = [
    folder,
    "workspaces/" + key,
    "workspaces/" + key + ".markdown",
    "workspaces/" + key + ".package-journal",
  ];
  while (pending.length) {
    signal.throwIfAborted();
    const path = pending.pop()!;
    const file = join(root, path);
    const stat = await lstat(file, { bigint: true }).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (!stat) continue;
    hash
      .update(JSON.stringify(path))
      .update(
        [
          stat.dev,
          stat.ino,
          stat.mode,
          stat.size,
          stat.mtimeNs,
          stat.ctimeNs,
        ].join(":"),
      );
    if (stat.isDirectory()) {
      for (const name of (await readdir(file)).sort())
        pending.push(join(path, name));
    }
  }
  return hash.digest("hex");
}

export class DocumentObserver {
  private watcher?: FSWatcher;
  private generation = 0;
  private checkJournal = false;
  private readonly changed = new Set<string>();
  readonly written = new Map<string, string>();
  private document?: CanvasDocument;
  private token?: symbol;
  get cached() {
    return this.document;
  }
  // This identity never leaves the host. Ignore a clean sweep only while
  // the very same verified snapshot is still under uninterrupted observation.
  get verifiedToken() {
    if (this.watcher && !this.changed.size && !this.checkJournal)
      return this.token;
  }
  private stamp?: string;

  constructor(
    readonly root: string,
    readonly key: string,
    private folder: string,
    readonly identity: string,
  ) {
    try {
      const watcher = watch(root, { recursive: true, persistent: false });
      this.watcher = watcher;
      watcher.on("change", (_, file) => {
        const path = file?.toString().split(sep).join("/") ?? "";
        // Sync stages immutable originals before applying the document. The
        // root cache is verified on use. Package-local assets still invalidate.
        if (
          /^assets\/[a-f0-9]{64}$/.test(path) ||
          path.startsWith(".nomi-history/") ||
          path === ".nomi-history" ||
          /\.[a-f0-9-]{36}\.tmp$/.test(path)
        )
          return;
        // A completed transaction removes its pointer. Late events for that
        // deletion must not invalidate the scan that just consumed it.
        if (path === "workspaces/" + this.key + ".package-journal") {
          this.checkJournal = true;
          return;
        }
        this.generation++;
        // A missing name or event storm needs just one reconciliation.
        if (!path || this.changed.size >= 512) this.invalidate();
        else if (this.cached) this.changed.add(path);
      });
      watcher.once("error", () => this.close());
      watcher.once("close", () => {
        if (this.watcher === watcher) this.close();
      });
    } catch {
      // The first verification will establish a metadata baseline.
    }
  }

  invalidate() {
    this.document = undefined;
    this.token = undefined;
    this.changed.clear();
    this.written.clear();
  }
  close() {
    const watcher = this.watcher;
    this.watcher = undefined;
    this.invalidate();
    this.generation++;
    watcher?.close();
  }

  async version(signal: AbortSignal) {
    return this.watcher
      ? String(this.generation)
      : metadata(this.root, this.folder, this.key, signal);
  }

  async unchanged(version: string, signal: AbortSignal) {
    if (!this.cached) return false;
    if (!this.watcher) return version === this.stamp;
    if (this.checkJournal) {
      this.checkJournal = false;
      try {
        await lstat(
          join(this.root, "workspaces", this.key + ".package-journal"),
        );
        return false;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") return false;
      }
    }
    // Delayed notifications from atomic Markdown renames are safe only if
    // every affected path still contains exactly our committed bytes.
    for (const event of this.changed) {
      signal.throwIfAborted();
      const path =
        event === "workspaces/" + this.key + ".markdown"
          ? event + "/head"
          : event;
      const expected = this.written.get(path);
      if (
        !expected ||
        !(await packageFile(this.root, path, 2 * 1024 * 1024)
          .then((bytes) => packageHash(bytes) === expected)
          .catch(() => false))
      )
        return false;
    }
    if (
      !this.watcher ||
      this.checkJournal ||
      version !== String(this.generation)
    )
      return false;
    this.changed.clear();
    return true;
  }

  remember(document: CanvasDocument, version = this.stamp) {
    this.document = structuredClone(document);
    this.token = Symbol();
    this.stamp = version;
  }
}
