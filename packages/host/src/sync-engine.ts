import { blockAssetIds } from "../../core/src/canvas/embedded-canvas";
import {
  textPlan,
  resolveFragments,
} from "../../core/src/sync/review-fragments";
import { SyncDiagnostics, diagnosticItems } from "./sync-diagnostics";
import { mkdir, open } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { atomicFile, regularFile } from "./document-files";
import {
  reconcileNotes,
  applyNoteMembership,
  noteReviewGroups,
  reviewVersions,
  copyRemoteVersion,
  type ReviewGroup,
} from "./sync-note-review";
import type {
  NoteSyncReview,
  ReviewDecision,
} from "../../core/src/sync/settings";
import { readNoteHistory } from "./note-history";
import { pruneSyncRecovery } from "./sync-recovery";
import {
  SyncAPIError,
  validateSyncRecord,
  type SyncClient,
} from "./sync-client";
import {
  SYNC_PROTOCOL,
  documentFromSync,
  documentToSync,
  equalJSON,
  stableJSON,
  syncKey,
  syncMutations,
  type SyncCommit,
  type SyncEntity,
  type SyncRecord,
  type SyncSnapshot,
  type SyncMutation,
} from "../../core/src/sync/protocol";
import {
  type SyncConflict,
  conflictVersion,
} from "../../core/src/sync/reconcile";
import type {
  CanvasDocument,
  CanvasAsset,
} from "../../core/src/canvas/document";

import { MarkdownEdits } from "../../core/src/canvas/markdown-edits";
import type { MarkdownChange } from "../../core/src/document-storage";

export interface SyncBinding {
  server: string;
  user: string;
  space: string;
  library: string;
}
export interface SyncLocalIO {
  /** Returns durable local content; pending renderer drafts are never upload payloads. */
  read(): Promise<CanvasDocument>;
  /** Optional in-process identity, invalidated by writes and external events. */
  verifiedToken?(): symbol | undefined | Promise<number | undefined>;
  /** Atomically checks the live editor AND durable revision, or throws without overwriting. */
  apply(
    before: CanvasDocument,
    after: CanvasDocument,
    markdown?: MarkdownChange[],
  ): Promise<void>;
  original(
    library: string,
    asset: CanvasAsset,
    incoming?: Uint8Array,
  ): Promise<Uint8Array | undefined>;
}
export type SyncTransport = Pick<
  SyncClient,
  "snapshot" | "changes" | "commit" | "upload" | "download" | "history"
> &
  Partial<Pick<SyncClient, "missingObjects">>;
export interface SyncConflictBundle {
  reviewId: string;
  local: SyncEntity[];
  remote: SyncSnapshot;
  conflicts: SyncConflict[];
  structuralError?: string;
  createdAt: string;
}
interface State {
  schema: "nomi-sync-state/v1";
  binding: SyncBinding;
  initialized: boolean;
  base: SyncRecord[];
  cursor: number;
  observed?: SyncEntity[];
  groups?: string[][];
  pending?: SyncCommit;
  conflict?: SyncConflictBundle;
}
/** One instance per binding. All cloud state is outside the portable .nomi package. */
export class SyncEngine {
  private running = false;
  private observationWrite?: Promise<void>;
  private observed: SyncEntity[];
  private groups: string[][];
  private constructor(
    private folder: string,
    private state: State,
    private remote: SyncTransport,
    private local: SyncLocalIO,
    readonly diagnostics: SyncDiagnostics,
  ) {
    this.observed =
      state.observed ??
      state.base
        .filter((r) => !r.deleted)
        .map((r) => ({ kind: r.kind, id: r.id, data: r.data! }));
    this.groups = state.groups ?? [];
  }
  /** A single durable save is an atomic unit; overlapping saves coalesce conservatively. */
  observe(document: CanvasDocument) {
    this.clean = undefined;
    this.observeEntities(documentToSync(document));
  }
  // Only the host's immutable storage snapshots share their unchanged fields.
  // Ordinary observe() also accepts mutable imports and always validates them.
  private lastSave?: { document: CanvasDocument; entities: SyncEntity[] };
  observeSaved(document: CanvasDocument) {
    const previous = this.lastSave;
    this.clean = undefined;
    if (
      !previous ||
      previous.entities !== this.observed ||
      !this.observeTextChanges(previous.document, document)
    )
      this.observe(document);
    this.lastSave = { document, entities: this.observed };
  }
  private observeTextChanges(before: CanvasDocument, after: CanvasDocument) {
    if (
      before.blocks.length !== after.blocks.length ||
      Object.keys(before).length !== Object.keys(after).length ||
      !(Object.keys(before) as (keyof CanvasDocument)[]).every(
        (key) =>
          key === "revision" ||
          key === "blocks" ||
          (Object.hasOwn(after, key) && before[key] === after[key]),
      )
    )
      return false;
    const changes = new Map<string, SyncEntity>();
    for (let i = 0; i < after.blocks.length; i++) {
      const block = after.blocks[i],
        old = before.blocks[i];
      if (block === old) continue;
      if (
        block.type !== "markdown" ||
        old.type !== "markdown" ||
        block.id !== old.id
      )
        return false;
      if (!equalJSON(block, old))
        changes.set(block.id, {
          kind: "block",
          id: block.id,
          data: structuredClone({ ...block }),
        });
    }
    if (changes.size) {
      const next = this.observed.map((e) =>
        e.kind === "block" ? (changes.get(e.id) ?? e) : e,
      );
      this.recordChanges(next, new Set([...changes.values()].map(syncKey)));
    }
    return true;
  }
  private observeEntities(next: SyncEntity[]) {
    const before = new Map(this.observed.map((e) => [syncKey(e), e.data]));
    const changed = new Set<string>();
    for (const entity of next) {
      const key = syncKey(entity);
      if (!equalJSON(before.get(key), entity.data)) changed.add(key);
      before.delete(key);
    }
    for (const key of before.keys()) changed.add(key);
    this.recordChanges(next, changed);
  }
  private recordChanges(next: SyncEntity[], changed: Set<string>) {
    if (changed.size) {
      this.recent = undefined;
      const independent: string[][] = [];
      for (const group of this.groups) {
        if (group.some((key) => changed.has(key)))
          group.forEach((key) => changed.add(key));
        else independent.push(group);
      }
      this.groups = [...independent, [...changed].sort()];
      this.observed = next;
    }
  }
  async flushObservations() {
    if (this.running) return this.observationWrite;
    this.running = true;
    this.observationWrite = (async () => {
      try {
        await this.persist(this.state);
      } finally {
        this.running = false;
      }
    })();
    try {
      await this.observationWrite;
    } finally {
      this.observationWrite = undefined;
    }
  }
  private blocked() {
    if (this.state.conflict?.structuralError)
      return new Set(this.groups.flat());
    const keys = new Set(
      this.state.conflict?.conflicts.map((c) => c.key) ?? [],
    );
    for (const group of this.groups)
      if (group.some((key) => keys.has(key)))
        group.forEach((key) => keys.add(key));
    return keys;
  }
  private pruneGroups(mutations: SyncMutation[]) {
    const changed = new Set(mutations.map(syncKey));
    if (this.groups.every((g) => g.every((k) => changed.has(k)))) return;
    this.groups = this.groups
      .map((g) => g.filter((k) => changed.has(k)))
      .filter((g) => g.length > 0);
  }
  static async open(
    folder: string,
    binding: SyncBinding,
    remote: SyncTransport,
    local: SyncLocalIO,
  ) {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    let state: State;
    let created = false;
    try {
      state = JSON.parse(
        (
          await regularFile(join(folder, "state.json"), 256 * 1024 * 1024)
        ).toString(),
      );
      if (
        state.schema !== "nomi-sync-state/v1" ||
        stableJSON(state.binding) !== stableJSON(binding) ||
        !Array.isArray(state.base) ||
        !Number.isSafeInteger(state.cursor) ||
        state.cursor < 0
      )
        throw Error("同步状态与资料库不匹配，请保留该目录并重新绑定。");
      state.base.forEach(validateSyncRecord);
      if (!state.conflict) documentFromSync(state.base, 1);
      else {
        const { cursor, records, protocol } = state.conflict.remote;
        if (
          protocol !== SYNC_PROTOCOL ||
          !Number.isSafeInteger(cursor) ||
          cursor < 0
        )
          throw Error("同步复核快照无效。");
        records.forEach(validateSyncRecord);
        documentFromSync(records, 1);
      }
      if (
        state.pending &&
        (state.pending.protocol !== SYNC_PROTOCOL ||
          !Array.isArray(state.pending.mutations) ||
          !state.pending.requestId)
      )
        throw Error("同步队列损坏，请保留状态文件以恢复。");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      created = true;
      state = {
        schema: "nomi-sync-state/v1",
        binding,
        initialized: false,
        base: [],
        cursor: 0,
      };
    }
    const diagnostics = await SyncDiagnostics.open(folder);
    diagnostics.record(created ? "binding.new" : "binding.open", {
      cursor: state.cursor,
      count: state.base.length,
    });
    const engine = new SyncEngine(folder, state, remote, local, diagnostics);
    await engine.persist(state);
    // Cleanup failure must never prevent editing or recovery.
    await pruneSyncRecovery(folder).catch(() => {});
    return engine;
  }
  diagnosticState() {
    const { initialized, cursor, base, pending, conflict } = this.state;
    return {
      initialized,
      cursor,
      baseline: base.length,
      pending: !!pending,
      conflicts: this.conflictCount,
      structural: !!conflict?.structuralError,
      remoteCursor: conflict?.remote.cursor,
      items: diagnosticItems(conflict),
    };
  }
  private reviewCache?: { id: string; groups: ReviewGroup[] };
  get reviewId() {
    return this.state.conflict?.reviewId;
  }
  private get reviewGroups() {
    const bundle = this.state.conflict;
    if (!bundle) {
      this.reviewCache = undefined;
      return [];
    }
    if (this.reviewCache?.id !== bundle.reviewId)
      this.reviewCache = {
        id: bundle.reviewId,
        groups: noteReviewGroups(bundle),
      };
    return this.reviewCache.groups;
  }
  get reviewTargets() {
    return this.reviewGroups.map(({ key, title, noteId, reason }) => ({
      reason,
      key,
      title,
      noteId,
    }));
  }
  noteHistory(id: string, offset: number, cursor?: number) {
    const { base, binding, conflict } = this.state;
    const current = conflict?.remote.cursor ?? this.state.cursor;
    if (offset && cursor !== current) throw Error("Sync cursor changed");
    return readNoteHistory(
      conflict?.remote.records ?? base,
      id,
      current,
      offset,
      (row) =>
        this.remote.history(binding.space, row.kind, row.id, row.version, 50),
    );
  }
  noteReview(key: string): NoteSyncReview | undefined {
    const bundle = this.state.conflict;
    const group = this.reviewGroups.find((g) => g.key === key);
    if (!bundle || !group) return;
    const keys = new Set(group.keys);
    const plans =
      group.noteId && group.reason === "text" && !bundle.structuralError
        ? bundle.conflicts.filter((c) => keys.has(c.key)).map(textPlan)
        : [];
    let fragments: Pick<NoteSyncReview, "plans" | "preview"> = {};
    if (
      plans.length &&
      plans.length === keys.size &&
      plans.every((p) => p !== undefined)
    ) {
      // Include already merged siblings and the resulting order, even when
      // the device has not applied the remote snapshot yet.
      const merged = reconcileNotes(
        this.state.base,
        bundle.local,
        bundle.remote.records,
      );
      if (!merged.structuralError) {
        const doc = documentFromSync(merged.entities, 1);
        const note = doc?.notes.find((n) => n.id === group.noteId);
        if (doc && note && plans.every((p) => note.blocks.includes(p.id))) {
          const ids = new Set(note.blocks);
          const blocks = doc.blocks.filter((b) => ids.has(b.id));
          const assets = new Set(blocks.flatMap((b) => [...blockAssetIds(b)]));
          if (note.icon?.type === "image") assets.add(note.icon.asset);
          fragments = {
            plans,
            preview: {
              notes: [note],
              blocks,
              assets: doc.assets.filter((a) => assets.has(a.id)),
            },
          };
        }
      }
    }
    return {
      ...fragments,
      reviewId: bundle.reviewId,
      target: {
        key,
        title: group.title,
        noteId: group.noteId,
        reason: group.reason,
      },
      sharedWith: this.reviewGroups.filter(
        (g) => g.key !== key && g.keys.some((k) => keys.has(k)),
      ).length,
      ...reviewVersions(bundle, group, this.state.base),
    };
  }
  get conflictCount() {
    return this.state.conflict
      ? Math.max(1, this.state.conflict.conflicts.length)
      : 0;
  }
  get status() {
    return {
      inFlight: this.running,
      pending: !!this.state.pending,
      cursor: this.state.cursor,
      conflict: this.state.conflict
        ? structuredClone(this.state.conflict)
        : undefined,
    };
  }
  private conflictBundle(
    local: SyncEntity[],
    remote: SyncSnapshot,
    conflicts: SyncConflict[],
    structuralError?: string,
  ): SyncConflictBundle {
    const reviewId = createHash("sha256")
      .update(
        entityJSON(local) +
          recordVersions(remote.records) +
          stableJSON(conflicts.map((c) => c.key).sort()) +
          (structuralError ?? ""),
      )
      .digest("hex");
    return {
      local,
      remote,
      conflicts,
      structuralError,
      reviewId,
      createdAt:
        this.state.conflict?.reviewId === reviewId
          ? this.state.conflict.createdAt
          : new Date().toISOString(),
    };
  }
  private async persist(state: State) {
    // Observations and groups are replaced on change. An idle poll writes nothing.
    if (
      state === this.state &&
      state.observed === this.observed &&
      state.groups === this.groups
    )
      return;
    state = { ...state, observed: this.observed, groups: this.groups };
    try {
      await atomicFile(join(this.folder, "state.json"), JSON.stringify(state));
      // A request may only be sent after the outbox rename itself is durable.
      const dir = await open(this.folder, "r");
      try {
        await dir.sync();
      } finally {
        await dir.close();
      }
    } catch (error) {
      this.diagnostics.record("state.failed", { cursor: state.cursor });
      throw error;
    }
    const previous = this.state;
    this.state = state;
    if (
      state.conflict &&
      previous.conflict?.reviewId !== state.conflict.reviewId
    ) {
      this.diagnostics.record(
        state.conflict.structuralError ? "review.structure" : "review",
        {
          cursor: state.conflict.remote.cursor,
          count: state.conflict.conflicts.length,
        },
      );
      for (const item of diagnosticItems(state.conflict).slice(0, 8))
        this.diagnostics.record(`conflict.${item.reason}`, {
          cursor: state.conflict.remote.cursor,
          remote: item.remote,
          base: item.base,
        });
    }
    if (
      state.cursor !== previous.cursor ||
      state.initialized !== previous.initialized
    )
      this.diagnostics.record("baseline.saved", {
        cursor: state.cursor,
        count: state.base.length,
      });
  }
  private clean?: { token: symbol | number; state: State };
  async hasChanges() {
    const token = await this.local.verifiedToken?.();
    if (token && this.clean?.token === token && this.clean.state === this.state)
      return false;
    this.clean = undefined;
    const local = documentToSync(await this.local.read());
    this.observeEntities(local);
    const mutations = syncMutations(local, this.state.base);
    this.pruneGroups(mutations);
    await this.flushObservations();
    const blocked = this.blocked();
    if (
      !mutations.length &&
      !this.state.pending &&
      !this.state.conflict &&
      token &&
      token === (await this.local.verifiedToken?.())
    )
      this.clean = { token, state: this.state };
    return (
      !!this.state.pending || mutations.some((m) => !blocked.has(syncKey(m)))
    );
  }
  private async apply(
    before: CanvasDocument,
    entities: SyncEntity[],
    signal?: AbortSignal,
  ) {
    const current = new Map(
      documentToSync(before).map((e) => [syncKey(e), e.data]),
    );
    if (current.size === entities.length) {
      let textOnly = true;
      const changes: MarkdownChange[] = [];
      for (const e of entities) {
        const old = current.get(syncKey(e));
        if (old && equalJSON(old, e.data)) continue;
        if (
          e.kind !== "block" ||
          old?.type !== "markdown" ||
          typeof e.data.source !== "string" ||
          stableJSON({ ...old, source: "" }) !==
            stableJSON({ ...e.data, source: "" })
        ) {
          textOnly = false;
          break;
        }
        changes.push({ id: e.id, source: e.data.source });
      }
      if (textOnly) {
        if (changes.length) {
          const after = new MarkdownEdits(before).apply(
            before.revision + 1,
            changes,
          );
          signal?.throwIfAborted();
          await this.local.apply(before, after, changes);
          this.diagnostics.record("apply", { count: changes.length });
        }
        return;
      }
    }
    const after = documentFromSync(entities, before.revision + 1);
    if (!after) throw Error("云端资料库为空，未覆盖本地文稿。");
    // Full replacements must preserve this device's automation retry marker.
    if ("automationReceipt" in before)
      Object.assign(after, { automationReceipt: before.automationReceipt });
    const known = new Set(before.assets.map((a) => a.sha256));
    const { library, space } = this.state.binding;
    const incoming: CanvasAsset[] = [];
    for (const asset of after.assets) {
      if (known.has(asset.sha256)) continue;
      known.add(asset.sha256);
      incoming.push(asset);
    }
    // Bound buffered originals (up to 20 MiB each). Drain even on failure so
    // a retry or library switch cannot race writes from the previous pull.
    const batchSize = 3;
    for (let i = 0; i < incoming.length; i += batchSize) {
      const results = await Promise.allSettled(
        incoming.slice(i, i + batchSize).map(async (asset) => {
          if (await this.local.original(library, asset)) return;
          const bytes = await this.remote.download(
            space,
            asset.sha256,
            asset.bytes,
            signal,
          );
          await this.local.original(library, asset, bytes);
        }),
      );
      const failure = results.find((result) => result.status === "rejected");
      if (failure) throw failure.reason;
    }
    signal?.throwIfAborted();
    await this.local.apply(before, after);
    this.diagnostics.record("apply");
  }
  private async acknowledge() {
    const request = this.state.pending;
    if (!request) return;
    const space = this.state.binding.space;
    const assets = new Map<string, CanvasAsset>();
    for (const m of request.mutations) {
      if (m.kind !== "asset" || m.deleted) continue;
      const asset = m.data as unknown as CanvasAsset;
      assets.set(asset.sha256, asset);
    }
    const hashes = [...assets.keys()];
    const missing = this.remote.missingObjects
      ? await this.remote.missingObjects(space, hashes)
      : hashes;
    for (const hash of missing) {
      const bytes = await this.local.original(
        this.state.binding.library,
        assets.get(hash)!,
      );
      if (!bytes) {
        // A local image edit can retire an original while an offline upload
        // is queued. Only abandon the old request if the server also confirms
        // that the object was never uploaded. Otherwise replay its receipt.
        const doc = await this.local.read();
        const old = assets.get(hash)!;
        const replaced =
          !doc.assets.some((a) => a.sha256 === hash) &&
          request.mutations.some(
            (m) =>
              m.kind === "block" &&
              m.data?.type === "image" &&
              m.data.asset === old.id &&
              doc.blocks.some(
                (b) =>
                  b.id === m.id &&
                  b.type === "image" &&
                  b.imageEdit &&
                  b.asset !== old.id,
              ),
          );
        if (!replaced) throw Error("待同步的附件原件缺失；文稿已保留在本机。");
        try {
          await this.remote.download(space, hash, old.bytes);
        } catch (error) {
          if (!(
            error instanceof SyncAPIError &&
            error.status === 404 &&
            error.code === "not_found"
          ))
            throw error;
          await this.persist({ ...this.state, pending: undefined });
          return;
        }
        continue;
      }
      await this.remote.upload(space, hash, bytes);
    }
    // No state changes until the immutable request has an acknowledged receipt.
    this.diagnostics.record("commit", { count: request.mutations.length });
    const receipt = await this.remote
      .commit(space, request)
      .catch(async (error) => {
        this.diagnostics.record("commit.failed", {
          status: error instanceof SyncAPIError ? error.status : undefined,
        });
        // Quota rejection rolled back. Recompute from durable edits on the next attempt.
        if (
          error instanceof SyncAPIError &&
          error.status === 422 &&
          (error.code === "content_limit" || error.code === "entity_limit")
        )
          await this.persist({ ...this.state, pending: undefined });
        throw error;
      });
    this.diagnostics.record("commit.ack", { cursor: receipt.sequence });
    const versions = new Map(
      receipt.versions.map((v) => [syncKey(v), v.version]),
    );
    const base = new Map(this.state.base.map((r) => [syncKey(r), r]));
    for (const m of request.mutations) {
      const version = versions.get(syncKey(m));
      if (version === undefined)
        throw Error("同步确认缺少版本；将重试原请求。");
      base.set(syncKey(m), {
        kind: m.kind,
        id: m.id,
        version,
        deleted: m.deleted,
        data: m.data,
        updatedAt: new Date().toISOString(),
      });
    }
    // Do not advance the pull cursor: intervening commits from other devices must still be read.
    await this.persist({
      ...this.state,
      base: [...base.values()],
      pending: undefined,
    });
  }
  private async pullSnapshot(
    reviewed = this.state.conflict?.remote,
    signal?: AbortSignal,
  ): Promise<SyncSnapshot> {
    // A conflict retains older ancestors for three-way merge. Its separate
    // remote snapshot is complete, so only fetch changes since that snapshot.
    const recordsBefore = reviewed?.records ?? this.state.base;
    let base: Map<string, SyncRecord> | undefined;
    let cursor = reviewed?.cursor ?? this.state.cursor;
    try {
      for (;;) {
        const page = await this.remote.changes(
          this.state.binding.space,
          cursor,
          signal,
        );
        if (page.changes.length)
          base ??= new Map(recordsBefore.map((r) => [syncKey(r), r]));
        for (const change of page.changes)
          for (const record of change.records) {
            const old = base!.get(syncKey(record));
            if (!old || old.version <= record.version)
              base!.set(syncKey(record), record);
          }
        cursor = page.cursor;
        if (!page.hasMore) break;
      }
      if (base && this.state.conflict?.remote.cursor !== cursor)
        this.diagnostics.record("pull", { cursor, count: base.size });
      else if (this.diagnostics.verboseUntil > Date.now())
        this.diagnostics.record("poll", { cursor });
      if (!base)
        return { protocol: SYNC_PROTOCOL, cursor, records: recordsBefore };
      const records = [...base.values()];
      documentFromSync(records, 1);
      return { protocol: SYNC_PROTOCOL, cursor, records };
    } catch (error) {
      if (!(error instanceof SyncAPIError && error.code === "reset_required")) {
        this.diagnostics.record("pull.failed", {
          cursor,
          status: error instanceof SyncAPIError ? error.status : undefined,
        });
        throw error;
      }
      this.diagnostics.record("pull.reset", { cursor });
      const snapshot = await this.remote.snapshot(
        this.state.binding.space,
        signal,
      );
      documentFromSync(snapshot.records, 1);
      return snapshot;
    }
  }
  private async reconcile(
    remote: SyncSnapshot,
    initialized = this.state.initialized,
    ancestors = this.state.base,
    signal?: AbortSignal,
  ) {
    const before = await this.local.read(),
      local = documentToSync(before);
    this.observe(before);
    const result = reconcileNotes(ancestors, local, remote.records);
    if (result.structuralError) {
      await this.persist({
        ...this.state,
        initialized,
        base: ancestors,
        conflict: this.conflictBundle(
          local,
          remote,
          result.conflicts,
          result.structuralError,
        ),
      });
      return false;
    }
    try {
      if (result.folded.length) {
        await atomicFile(
          join(this.folder, `resolved-${randomUUID()}.json`),
          JSON.stringify({ folded: result.folded }),
        );
      }
      await this.apply(before, result.entities, signal);
    } catch (error) {
      this.diagnostics.record("apply.failed", { cursor: remote.cursor });
      throw error;
    }
    // Local input arriving after apply still belongs to the next durable save group.
    this.observe(await this.local.read());
    if (result.conflicts.length) {
      const conflict = this.conflictBundle(
        documentToSync(documentFromSync(result.entities, before.revision)!),
        remote,
        result.conflicts,
      );
      const keys = new Set(result.conflicts.map((c) => c.key));
      for (const group of this.groups)
        if (group.some((key) => keys.has(key)))
          group.forEach((key) => keys.add(key));
      const base = new Map(
        remote.records
          .filter((r) => !keys.has(syncKey(r)))
          .map((r) => [syncKey(r), r]),
      );
      for (const record of ancestors)
        if (keys.has(syncKey(record))) base.set(syncKey(record), record);
      // Keep the ancestor cursor separate from the latest cloud snapshot.
      await this.persist({
        ...this.state,
        initialized,
        base: [...base.values()],
        conflict,
      });
    } else
      await this.persist({
        ...this.state,
        initialized,
        base: remote.records,
        cursor: remote.cursor,
        conflict: undefined,
      });
    this.pruneGroups(
      syncMutations(documentToSync(await this.local.read()), this.state.base),
    );
    return true;
  }
  private eligible(mutations: SyncMutation[]) {
    const blocked = this.blocked(),
      eligible = mutations.filter((m) => !blocked.has(syncKey(m)));
    if (this.state.conflict) {
      const cloud = new Map(
        this.state.conflict.remote.records.map((r) => [syncKey(r), r]),
      );
      for (const m of eligible)
        cloud.set(syncKey(m), {
          kind: m.kind,
          id: m.id,
          data: m.data,
          deleted: m.deleted,
          version: m.baseVersion + 1,
          updatedAt: new Date().toISOString(),
        });
      try {
        documentFromSync([...cloud.values()], 1);
      } catch {
        return [];
      }
    }
    return eligible;
  }
  /** Scheduler controls upload deadlines. Poll-only runs never create an upload. */
  async run(upload = true) {
    await this.observationWrite;
    if (this.running) return;
    if (!this.state.initialized) throw Error("请先选择上传本地库或下载云库。");
    this.running = true;
    try {
      if (this.state.pending) {
        if (!upload) return;
        this.diagnostics.record("commit.retry");
        try {
          await this.acknowledge();
        } catch (error) {
          if (!(error instanceof SyncAPIError && error.code === "conflict"))
            throw error;
          // A definite 409 means no write happened; next commit gets a new identity.
          await this.persist({ ...this.state, pending: undefined });
        }
      }
      const snapshot = await this.pullSnapshot();
      if (snapshot.records !== this.state.base || this.state.conflict) {
        if (!(await this.reconcile(snapshot))) return;
      } else if (!upload) return false;
      if (!upload) return;
      const local = documentToSync(await this.local.read());
      this.observeEntities(local);
      const mutations = this.eligible(syncMutations(local, this.state.base));
      if (!mutations.length) return;
      this.recent = undefined;
      await this.persist({
        ...this.state,
        pending: {
          protocol: SYNC_PROTOCOL,
          requestId: `req.${randomUUID()}`,
          mutations,
        },
      });
      try {
        await this.acknowledge();
      } catch (error) {
        if (!(error instanceof SyncAPIError && error.code === "conflict"))
          throw error;
        await this.persist({ ...this.state, pending: undefined });
      }
      await this.reconcile(await this.pullSnapshot());
    } finally {
      try {
        await this.persist(this.state);
      } finally {
        this.running = false;
      }
    }
  }
  /** Connect once; a returning binding keeps its ancestor and immutable outbox. */
  async initialize(mode: "upload" | "download") {
    await this.observationWrite;
    if (this.running) throw Error("资料库正在同步。");
    if (this.state.initialized) return;
    this.running = true;
    try {
      const snapshot = await this.remote.snapshot(this.state.binding.space);
      documentFromSync(snapshot.records, 1);
      this.diagnostics.record("snapshot", {
        cursor: snapshot.cursor,
        count: snapshot.records.length,
      });
      if (mode === "upload" && snapshot.records.length)
        throw Error("云库已有内容，请选择已有资料库。");
      if (snapshot.records.length) await this.reconcile(snapshot, true);
      else
        await this.persist({
          ...this.state,
          initialized: true,
          cursor: snapshot.cursor,
        });
    } finally {
      this.running = false;
    }
  }
  async restoreBlock(
    record: SyncRecord,
    expectedVersion: number,
    noteId?: string,
  ) {
    await this.observationWrite;
    if (this.running || this.state.pending || this.state.conflict)
      throw Error("请先完成当前同步或处理冲突。");
    if (record.kind !== "block" || record.deleted || !record.data)
      throw Error("此版本没有可恢复的内容。");
    this.running = true;
    try {
      const remote = await this.remote.snapshot(this.state.binding.space);
      const current = remote.records.find(
        (r) => syncKey(r) === syncKey(record),
      );
      if ((current?.version ?? 0) !== expectedVersion)
        throw Error("云端内容已变化，请重新查看历史后恢复。");
      if (!(await this.reconcile(remote)) || this.state.conflict)
        throw Error("请先处理当前修改冲突。");
      const before = await this.local.read(),
        entities = documentToSync(before);
      if (
        syncMutations(entities, this.state.base).some(
          (m) => syncKey(m) === syncKey(record),
        )
      )
        throw Error("此块有尚未同步的修改，请先同步或保留副本。");
      const map = new Map(entities.map((e) => [syncKey(e), e]));
      map.set(syncKey(record), {
        kind: record.kind,
        id: record.id,
        data: record.data,
      });
      const assetIds = new Set<string>();
      const visit = (value: unknown) => {
        if (!value || typeof value !== "object") return;
        if (Array.isArray(value)) {
          value.forEach(visit);
          return;
        }
        for (const [key, item] of Object.entries(value)) {
          if (key === "asset" && typeof item === "string") assetIds.add(item);
          else visit(item);
        }
      };
      visit(record.data);
      for (const id of assetIds)
        if (!map.has(`asset:${id}`)) {
          const history = await this.remote.history(
            this.state.binding.space,
            "asset",
            id,
            0,
            50,
          );
          const asset = history.find((r) => !r.deleted && r.data);
          if (!asset) throw Error("此版本所需附件信息缺失，当前内容未改变。");
          map.set(`asset:${id}`, { kind: "asset", id, data: asset.data! });
        }
      if (
        !before.notes.some((n) => n.blocks.includes(record.id)) &&
        !before.board.placements.some((p) => p.content === record.id)
      ) {
        const order = noteId && map.get(`order:${noteId}`);
        if (!order) throw Error("请选择恢复内容所在的文稿。");
        map.set(syncKey(order), {
          ...order,
          data: {
            ...order.data,
            blocks: [...(order.data.blocks as string[]), record.id],
          },
        });
      }
      await this.apply(before, [...map.values()]);
    } finally {
      this.running = false;
    }
  }
  // A short, binding-local undo window. Never roll back after a new edit,
  // a queued upload, or a change to the reviewed remote snapshot.
  private recent?: { id: string; previous: State; digest: string };
  get undoReviewId() {
    return this.recent?.id;
  }
  async undoReview(id: string) {
    await this.observationWrite;
    const saved = this.recent;
    if (
      !saved ||
      saved.id !== id ||
      this.running ||
      this.state.pending ||
      !saved.previous.conflict
    )
      throw Error("当前选择已无法撤销。");
    this.running = true;
    try {
      const prior = saved.previous.conflict;
      const remote = await this.pullSnapshot(prior.remote);
      const current = await this.local.read();
      if (
        !sameRecordVersions(remote.records, prior.remote.records) ||
        contentDigest(documentToSync(current)) !== saved.digest
      ) {
        this.recent = undefined;
        throw Error("文稿已变化，无法撤销。");
      }
      await this.apply(current, prior.local);
      this.recent = undefined;
      this.observed = prior.local;
      this.groups = saved.previous.groups ?? [];
      this.clean = undefined;
      await this.persist(saved.previous);
      this.diagnostics.record("review.undo");
    } finally {
      this.running = false;
    }
  }
  async resolve(
    choices: Record<string, "local" | "remote">,
    structural?: "local" | "remote",
    reviewId?: string,
    target?: ReviewDecision,
  ) {
    await this.observationWrite;
    if (this.running || !this.state.conflict)
      throw Error("当前没有可处理的冲突。");
    if (!reviewId || reviewId !== this.state.conflict.reviewId)
      throw Error("冲突内容已变化，请重新查看双方内容。");
    this.running = true;
    let preparation: AbortSignal | undefined;
    try {
      const previous = this.state;
      const conflict = this.state.conflict,
        before = await this.local.read();
      // Stop network preparation, never race a timeout against a durable write.
      const signal = AbortSignal.timeout(12000);
      preparation = signal;
      const remote = await this.pullSnapshot(conflict.remote, signal);
      signal.throwIfAborted();
      const local = documentToSync(before);
      // A review is tied to exactly what the user saw on both sides.
      if (
        entityJSON(local) !== entityJSON(conflict.local) ||
        !sameRecordVersions(remote.records, conflict.remote.records)
      ) {
        await this.reconcile(
          remote,
          this.state.initialized,
          this.state.base,
          signal,
        );
        throw Error("冲突内容已变化，请查看更新后的双方内容再选择。");
      }
      const result = reconcileNotes(this.state.base, local, remote.records);
      // A review persisted by an older build may now be safely mergeable.
      if (result.folded.length) {
        await this.reconcile(
          remote,
          this.state.initialized,
          this.state.base,
          signal,
        );
        if (!this.state.conflict) return;
        throw Error("冲突内容已变化，请重新查看双方内容。");
      }
      const group =
        target && this.reviewGroups.find((g) => g.key === target.key);
      if (target && !group) throw Error("冲突内容已变化，请重新查看双方内容。");
      if (
        target?.side === "both" &&
        (!group ||
          !this.noteReview(group.key)?.allowBoth ||
          result.structuralError)
      )
        throw Error("当前版本无法保留两份。");
      const selected = group ? new Set(group.keys) : undefined;
      let replacements: ReturnType<typeof resolveFragments> | undefined;
      if (target?.fragments !== undefined) {
        if (
          !group?.noteId ||
          target.side !== "local" ||
          !equalJSON(
            this.noteReview(group.key)?.plans ?? null,
            result.conflicts.filter((c) => selected!.has(c.key)).map(textPlan),
          ) ||
          result.structuralError
        )
          throw Error("冲突选择无效。");
        replacements = resolveFragments(
          result.conflicts.filter((c) => selected!.has(c.key)),
          target.fragments,
        );
      }
      let entities = result.entities;
      if (result.structuralError && !group) {
        if (!structural) throw Error("结构冲突需要选择要保留的资料库版本。");
        entities =
          structural === "local"
            ? local
            : remote.records
                .filter((r) => !r.deleted)
                .map((r) => ({ kind: r.kind, id: r.id, data: r.data! }));
      } else {
        const map = new Map(
          (result.structuralError ? local : entities).map((e) => [
            syncKey(e),
            e,
          ]),
        );
        if (result.structuralError && group && target) {
          // A cross-note structural conflict has no valid merged graph yet.
          // Start from the valid device graph and apply only this target.
          const source = target.side === "local" ? local : remote.records;
          const side = new Map(source.map((r) => [syncKey(r), r]));
          for (const key of group.keys) {
            const chosen = side.get(key);
            if (chosen?.data)
              map.set(key, {
                kind: chosen.kind,
                id: chosen.id,
                data: chosen.data,
              });
            else map.delete(key);
          }
        }
        for (const item of result.conflicts) {
          if (selected && !selected.has(item.key)) continue;
          const side = target?.side ?? choices[item.key];
          if (!side) throw Error("请为每个冲突选择一个版本。");
          const chosen = conflictVersion(
            item,
            side === "remote" ? "remote" : "local",
          );
          if (!chosen || ("deleted" in chosen && chosen.deleted))
            map.delete(item.key);
          else
            map.set(item.key, {
              kind: chosen.kind,
              id: chosen.id,
              data: chosen.data!,
            });
        }
        for (const replacement of replacements ?? [])
          map.set(syncKey(replacement), replacement);
        if (group?.noteId && target) {
          const source =
            target.side !== "remote"
              ? local
              : remote.records.filter((r) => !r.deleted);
          applyNoteMembership(
            map,
            group,
            source,
            before.id,
            local,
            remote.records,
          );
        }
        if (target?.side === "both" && group)
          copyRemoteVersion(map, group, conflict, before.id);
        entities = [...map.values()];
      }
      documentFromSync(entities, 1);
      // Keep the reviewed versions outside .nomi before any replacement; recovery remains possible.
      await atomicFile(
        join(this.folder, `resolved-${randomUUID()}.json`),
        JSON.stringify(conflict),
      );
      await this.apply(before, entities, signal);
      preparation = undefined;
      if (group) {
        // Advance the ancestors for this decision only. Other notes retain their
        // original three-way base, including after a restart.
        const unresolved = result.structuralError
          ? new Set(
              [...this.state.base, ...remote.records]
                .map(syncKey)
                .filter((key) => !selected!.has(key)),
            )
          : new Set(
              result.conflicts
                .filter((c) => !selected!.has(c.key))
                .map((c) => c.key),
            );
        const base = new Map(
          remote.records
            .filter((r) => !unresolved.has(syncKey(r)))
            .map((r) => [syncKey(r), r]),
        );
        for (const r of this.state.base)
          if (unresolved.has(syncKey(r))) base.set(syncKey(r), r);
        await this.reconcile(remote, this.state.initialized, [
          ...base.values(),
        ]);
      } else {
        await this.persist({
          ...this.state,
          base: remote.records,
          cursor: remote.cursor,
          conflict: undefined,
        });
      }
      this.recent = undefined;
      this.diagnostics.record("review.resolved");
      if (group && !previous.pending && !result.structuralError) {
        const id = randomUUID();
        this.recent = { id, previous, digest: contentDigest(entities) };
        setTimeout(() => {
          if (this.recent?.id === id) this.recent = undefined;
        }, 7000).unref();
      }
      await pruneSyncRecovery(this.folder).catch(() => {});
    } catch (error) {
      if (
        preparation?.aborted &&
        (error === preparation.reason ||
          (error instanceof Error && /abort|timed out/i.test(error.message)))
      )
        throw Error("核对版本超时，选择未应用，请重试。");
      throw error;
    } finally {
      this.running = false;
    }
  }
}

function contentDigest(items: SyncEntity[]) {
  return createHash("sha256").update(entityJSON(items)).digest("hex");
}

function entityJSON(items: (SyncEntity | SyncRecord)[]) {
  return stableJSON(
    [...items].sort((a, b) => syncKey(a).localeCompare(syncKey(b), "en")),
  );
}

function sameRecordVersions(a: SyncRecord[], b: SyncRecord[]) {
  // An empty delta reuses the exact reviewed records.
  return a === b || recordVersions(a) === recordVersions(b);
}

function recordVersions(records: SyncRecord[]) {
  return entityJSON(
    records.map(({ updatedAt: _updatedAt, ...record }) => record as SyncRecord),
  );
}
