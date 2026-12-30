import { removedNoteTrees } from "../../core/src/canvas/note-trash";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm, readFile, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  SyncEngine,
  type SyncLocalIO,
  type SyncTransport,
} from "./sync-engine";
import { SyncAPIError } from "./sync-client";
import {
  createCanvasDocument,
  applyCanvasCommands,
  type CanvasDocument,
} from "../../core/src/canvas/document";
import {
  SYNC_PROTOCOL,
  documentToSync,
  stableJSON,
  syncKey,
  type SyncCommit,
  type SyncRecord,
  type SyncReceipt,
} from "../../core/src/sync/protocol";
const roots: string[] = [];
const engines = new Set<SyncEngine>();
afterEach(async () => {
  await Promise.all([...engines].map((e) => e.diagnostics.flush()));
  engines.clear();
  await Promise.all(
    roots.splice(0).map((p) => rm(p, { recursive: true, force: true })),
  );
});
class Remote implements SyncTransport {
  records = new Map<string, SyncRecord>();
  sequence = 0;
  log: { sequence: number; records: SyncRecord[] }[] = [];
  receipts = new Map<string, { body: string; receipt: SyncReceipt }>();
  failAfterCommit = false;
  reset = false;
  beforeCommit?: () => Promise<void>;
  async snapshot() {
    return structuredClone({
      protocol: SYNC_PROTOCOL,
      cursor: this.sequence,
      records: [...this.records.values()],
    });
  }
  async changes(_space: string, after: number) {
    if (this.reset) throw new SyncAPIError(410, "reset_required", "reset");
    return structuredClone({
      protocol: SYNC_PROTOCOL,
      cursor: this.sequence,
      hasMore: false,
      changes: this.log.filter((b) => b.sequence > after),
    });
  }
  async commit(_space: string, commit: SyncCommit) {
    const cached = this.receipts.get(commit.requestId);
    if (cached) {
      if (cached.body !== stableJSON(commit)) throw Error("changed retry");
      return structuredClone(cached.receipt);
    }
    const hook = this.beforeCommit;
    this.beforeCommit = undefined;
    await hook?.();
    for (const m of commit.mutations)
      if ((this.records.get(syncKey(m))?.version ?? 0) !== m.baseVersion)
        throw new SyncAPIError(409, "conflict", "conflict");
    const records = commit.mutations.map((m) => ({
      kind: m.kind,
      id: m.id,
      version: m.baseVersion + 1,
      deleted: m.deleted,
      data: structuredClone(m.data),
      updatedAt: new Date(this.sequence * 1000).toISOString(),
    }));
    records.forEach((r) => this.records.set(syncKey(r), r));
    this.log.push({ sequence: ++this.sequence, records });
    const receipt = {
      sequence: this.sequence,
      versions: records.map((r) => ({
        kind: r.kind,
        id: r.id,
        version: r.version,
      })),
    };
    this.receipts.set(commit.requestId, { body: stableJSON(commit), receipt });
    if (this.failAfterCommit) {
      this.failAfterCommit = false;
      throw Error("connection lost after server commit");
    }
    return structuredClone(receipt);
  }
  async history(
    _space: string,
    kind: string,
    id: string,
    before = 0,
    limit = 50,
  ) {
    return structuredClone(
      this.log
        .flatMap((b) => b.records)
        .filter(
          (r) =>
            r.kind === kind &&
            r.id === id &&
            r.version < (before || Infinity) &&
            r.version < this.records.get(syncKey(r))!.version,
        )
        .sort((a, b) => b.version - a.version)
        .slice(0, limit),
    );
  }
  async upload() {}
  async download(): Promise<Buffer> {
    throw Error("unexpected asset");
  }
}
async function device(remote: Remote, _name: string) {
  const folder = await mkdtemp(join(tmpdir(), "nomi-sync-engine-"));
  roots.push(folder);
  let doc = createCanvasDocument();
  const io: SyncLocalIO = {
    async read() {
      return structuredClone(doc);
    },
    async original() {
      return undefined;
    },
    async apply(before, after) {
      if (before.revision !== doc.revision) throw Error("EDITOR_BUSY");
      doc = structuredClone(after);
    },
  };
  const binding = {
    server: "http://127.0.0.1",
    user: "user.test",
    space: "space.test",
    library: folder,
  };
  let engine = await SyncEngine.open(folder, binding, remote, io);
  engines.add(engine);
  return {
    folder,
    io,
    get engine() {
      return engine;
    },
    get doc() {
      return doc;
    },
    edit(id: string, source: string) {
      const b = doc.blocks.find((b) => b.id === id)!;
      if (b.type !== "markdown") throw Error("fixture");
      b.source = source;
      doc.revision++;
      engine.observe(doc);
    },
    async reopen() {
      await engine.diagnostics.flush();
      engine = await SyncEngine.open(folder, binding, remote, io);
      engines.add(engine);
    },
    async init(mode: "upload" | "download") {
      await engine.initialize(mode);
    },
    text(id: string) {
      return (doc.blocks.find((b) => b.id === id) as { source: string }).source;
    },
  };
}
function textIDs(doc: CanvasDocument) {
  return doc.blocks.filter((b) => b.type === "markdown").map((b) => b.id);
}
describe("durable sync engine", () => {
  it("aborts review preparation before applying and permits a fresh retry", async () => {
    const remote = new Remote(),
      a = await device(remote, "a"),
      b = await device(remote, "b");
    await a.init("upload");
    await a.engine.run();
    await b.init("download");
    a.edit("text.start", "cloud");
    b.edit("text.start", "mine");
    await a.engine.run();
    await b.engine.run();
    const review = b.engine.noteReview("note:note.start")!;
    const choose = () =>
      b.engine.resolve({}, undefined, review.reviewId, {
        key: review.target.key,
        side: "remote",
      });
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValueOnce(AbortSignal.abort(new Error("aborted")));
    try {
      await expect(choose()).rejects.toThrow("核对版本超时");
      expect(timeout).toHaveBeenCalledWith(12000);
      expect(b.text("text.start")).toEqual("mine");
      expect(b.engine.noteReview(review.target.key)?.reviewId).toEqual(
        review.reviewId,
      );
    } finally {
      timeout.mockRestore();
    }
    await choose();
    expect(b.text("text.start")).toEqual("cloud");
  });
  it("archives a folded table before publishing its deletion, then converges after reopen", async () => {
    const remote = new Remote(),
      a = await device(remote, "a"),
      b = await device(remote, "b");
    const plain = "| Label |\n| --- |\n| Green |";
    const rich = "<!-- nomi-table-widths: [240] -->\n" + plain;
    a.doc.notes[0].blocks.push("text.copy");
    a.doc.blocks.push({ id: "text.copy", type: "markdown", source: plain });
    await a.init("upload");
    await a.engine.run();
    await b.init("download");
    a.edit("text.start", rich);
    await a.engine.run();
    b.doc.notes[0].blocks.shift();
    b.doc.blocks = b.doc.blocks.filter((e) => e.id !== "text.start");
    b.doc.revision++;
    b.engine.observe(b.doc);
    await b.engine.run();
    expect(b.engine.reviewTargets).toEqual([]);
    const file = (await readdir(b.folder)).find((f) =>
      f.startsWith("resolved-"),
    )!;
    expect(
      JSON.parse(await readFile(join(b.folder, file), "utf8")).folded[0].remote
        .data.source,
    ).toBe(rich);
    await b.reopen();
    await b.engine.run();
    await a.engine.run();
    expect(a.doc.notes[0].blocks).toEqual(["text.copy"]);
    expect(a.text("text.copy")).toBe(rich);
  });
  it("resolves one note at a time, preserving the other decision across restart", async () => {
    const remote = new Remote(),
      a = await device(remote, "a"),
      b = await device(remote, "b");
    await a.init("upload");
    await a.engine.run();
    await b.init("download");
    for (const d of [a, b])
      for (const id of ["text.start", "text.questions"])
        d.edit(id, (d === a ? "cloud " : "device ") + id);
    await a.engine.run();
    await b.engine.run();
    expect(b.engine.reviewTargets.map((t) => t.noteId).sort()).toEqual([
      "note.questions",
      "note.start",
    ]);
    const start = b.engine.noteReview("note:note.start")!;
    expect(start.local.some((x) => x.text === "device text.start")).toBe(true);
    expect(start.remote.some((x) => x.text === "cloud text.start")).toBe(true);
    await b.engine.resolve({}, undefined, start.reviewId, {
      key: start.target.key,
      side: "local",
    });
    await b.reopen();
    await b.engine.run();
    expect(b.engine.reviewTargets.map((t) => t.noteId)).toEqual([
      "note.questions",
    ]);
    expect(remote.records.get("block:text.start")?.data?.source).toBe(
      "device text.start",
    );
    expect(remote.records.get("block:text.questions")?.data?.source).toBe(
      "cloud text.questions",
    );
    await expect(
      b.engine.resolve({}, undefined, start.reviewId, {
        key: "note:note.questions",
        side: "local",
      }),
    ).rejects.toThrow();
    const second = b.engine.noteReview("note:note.questions")!;
    await b.engine.resolve({}, undefined, second.reviewId, {
      key: second.target.key,
      side: "remote",
    });
    await b.engine.run();
    await a.engine.run();
    expect(b.engine.conflictCount).toBe(0);
    expect(b.text("text.questions")).toBe("cloud text.questions");
    expect(a.text("text.start")).toBe("device text.start");
  });
  it.each(["local", "remote"] as const)(
    "can choose %s for a remotely deleted note with local edits",
    async (side) => {
      const remote = new Remote(),
        a = await device(remote, "a"),
        b = await device(remote, "b");
      await a.init("upload");
      await a.engine.run();
      await b.init("download");
      b.edit("text.start", "edited here");
      Object.assign(
        a.doc,
        applyCanvasCommands(a.doc, a.doc.revision, [
          { type: "delete_note", id: "note.start" },
        ]),
      );
      a.engine.observe(a.doc);
      await a.engine.run();
      await b.engine.run();
      const review = b.engine.noteReview("note:note.start")!;
      expect(review.remote).toEqual([{ type: "deleted" }]);
      await b.engine.resolve({}, undefined, review.reviewId, {
        key: review.target.key,
        side,
      });
      await b.engine.run();
      await a.engine.run();
      expect(b.engine.conflictCount).toBe(0);
      for (const d of [a, b])
        expect(d.doc.notes.some((n) => n.id === "note.start")).toBe(
          side === "local",
        );
    },
  );
  it("reviews a remotely edited note even after it disappeared from the local note tree", async () => {
    const remote = new Remote(),
      a = await device(remote, "a"),
      b = await device(remote, "b");
    await a.init("upload");
    await a.engine.run();
    await b.init("download");
    Object.assign(
      b.doc,
      applyCanvasCommands(b.doc, b.doc.revision, [
        { type: "delete_note", id: "note.start" },
      ]),
    );
    b.engine.observe(b.doc);
    a.edit("text.start", "edited remotely");
    await a.engine.run();
    await b.engine.run();
    const review = b.engine.noteReview("note:note.start")!;
    expect(review.local).toEqual([{ type: "deleted" }]);
    expect(review.remote.some((i) => i.text === "edited remotely")).toBe(true);
    await b.engine.resolve({}, undefined, review.reviewId, {
      key: review.target.key,
      side: "remote",
    });
    await b.engine.run();
    expect(b.doc.notes.find((n) => n.id === "note.start")?.blocks).toContain(
      "text.start",
    );
    expect(b.text("text.start")).toBe("edited remotely");
    expect(b.engine.conflictCount).toBe(0);
  });
  it("resolves competing hierarchy moves at the note without discarding independent text", async () => {
    const remote = new Remote(),
      a = await device(remote, "a"),
      b = await device(remote, "b");
    await a.init("upload");
    await a.engine.run();
    await b.init("download");
    a.doc.notes[0].parentId = a.doc.notes[1].id;
    a.doc.revision++;
    a.engine.observe(a.doc);
    b.doc.notes[1].parentId = b.doc.notes[0].id;
    b.doc.revision++;
    b.engine.observe(b.doc);
    a.edit("text.start", "independent edit");
    await a.engine.run();
    await b.engine.run();
    const review = b.engine.noteReview("note:note.start")!;
    expect(review.remote.some((x) => x.type === "parent")).toBe(true);
    await b.engine.resolve({}, undefined, review.reviewId, {
      key: review.target.key,
      side: "local",
    });
    await b.engine.run();
    await a.engine.run();
    expect(b.engine.conflictCount).toBe(0);
    expect(
      b.doc.notes.find((n) => n.id === "note.start")?.parentId,
    ).toBeUndefined();
    expect(b.doc.notes.find((n) => n.id === "note.questions")?.parentId).toBe(
      "note.start",
    );
    expect(b.text("text.start")).toBe("independent edit");
  });
  it("delivers an offline trash move after reopening and preserves an offline undo", async () => {
    const remote = new Remote();
    const desktop = await device(remote, "desktop");
    const phone = await device(remote, "phone");
    await desktop.init("upload");
    await desktop.engine.run();
    await phone.init("download");
    const [keep, remove] = desktop.doc.notes;
    const before = structuredClone(desktop.doc);
    const apply = (commands: Parameters<typeof applyCanvasCommands>[2]) => {
      Object.assign(
        desktop.doc,
        applyCanvasCommands(desktop.doc, desktop.doc.revision, commands),
      );
      desktop.engine.observe(desktop.doc);
    };
    apply([{ type: "delete_note", id: keep.id }]);
    const [entry] = removedNoteTrees(before, desktop.doc);
    apply([{ type: "delete_note", id: remove.id }]);
    apply([{ type: "restore_note", entry }]);
    await desktop.engine.flushObservations();
    expect(remote.records.get("note:" + remove.id)?.deleted).toBe(false);
    await desktop.reopen();
    remote.beforeCommit = async () => {
      throw Error("offline");
    };
    await expect(desktop.engine.run()).rejects.toThrow("offline");
    await desktop.reopen();
    await desktop.engine.run();
    await phone.engine.run(false);
    expect(remote.records.get("note:" + remove.id)?.deleted).toBe(true);
    expect(phone.doc.notes.some((n) => n.id === remove.id)).toBe(false);
    expect(phone.doc.notes.find((n) => n.id === keep.id)).toEqual(keep);
  });

  it("joins existing desktop and phone libraries and uploads the local-only manuscripts", async () => {
    const cloud = new Remote(),
      a = await device(cloud, "phone"),
      b = await device(cloud, "desktop");
    const author = (d: CanvasDocument, id: string) => {
      d.notes = [
        { id: "note." + id, title: "相同标题", blocks: ["text." + id] },
      ];
      d.blocks = [{ id: "text." + id, type: "markdown", source: id }];
      d.board.placements = [
        { id: "place." + id, content: "note." + id, x: 0, y: 0, width: 220 },
      ];
    };
    author(a.doc, "cloud");
    a.doc.title = "文稿";
    a.doc.board.id = "board.home";
    author(b.doc, "local");
    await a.init("upload");
    await a.engine.run();
    await b.init("download");
    expect(b.engine.status.conflict).toBeUndefined();
    expect(b.doc.notes.map((n) => n.id)).toEqual(["note.cloud", "note.local"]);
    expect(b.doc.board.placements).toHaveLength(2);
    b.edit("text.local", "offline");
    await b.reopen();
    await b.init("download");
    await b.engine.run();
    await a.engine.run(false);
    expect(a.text("text.local")).toBe("offline");
    expect(a.text("text.cloud")).toBe("cloud");
  });

  it.each([false, true])(
    "downloads over untouched examples without reviving them (retry: %s)",
    async (retry) => {
      const remote = new Remote();
      const a = await device(remote, "origin");
      const b = await device(remote, "fresh");
      await a.init("upload");
      await a.engine.run();
      a.edit("text.questions", "user content");
      Object.assign(
        a.doc,
        applyCanvasCommands(a.doc, a.doc.revision, [
          { type: "delete_note", id: "note.start" },
        ]),
      );
      await a.engine.run();
      const cursor = remote.sequence;
      if (retry) {
        // An older build saved a structural conflict on the first download.
        const path = join(b.folder, "state.json");
        const state = JSON.parse(await readFile(path, "utf8"));
        state.initialized = true;
        state.conflict = {
          reviewId: "old",
          createdAt: new Date().toISOString(),
          local: documentToSync(b.doc),
          remote: await remote.snapshot(),
          conflicts: [],
          structuralError: "order",
        };
        await writeFile(path, JSON.stringify(state));
        await b.reopen();
      } else {
        await b.init("download");
      }
      await b.engine.run();
      expect(b.engine.conflictCount).toBe(0);
      expect(documentToSync(b.doc)).toEqual(documentToSync(a.doc));
      expect(remote.sequence).toBe(cursor);
      expect(await b.engine.hasChanges()).toBe(false);
    },
  );

  it("ignores old cloud automation receipts when prepending a local draft", async () => {
    const remote = new Remote();
    const a = await device(remote, "origin");
    await a.init("upload");
    await a.engine.run();
    const updateReceipt = async (value: string) => {
      const header = remote.records.get("document:document.home")!;
      await remote.commit("space.test", {
        protocol: SYNC_PROTOCOL,
        requestId: value,
        mutations: [
          {
            kind: header.kind,
            id: header.id,
            baseVersion: header.version,
            deleted: false,
            data: { ...header.data, automationReceipt: value },
          },
        ],
      });
    };
    await updateReceipt("old");
    const b = await device(remote, "desktop");
    await b.init("download");
    expect(b.doc).not.toHaveProperty("automationReceipt");
    Object.assign(b.doc, { automationReceipt: "local" });
    b.doc.notes.unshift({ id: "draft", title: "Untitled note", blocks: [] });
    await updateReceipt("new");
    await b.engine.run();
    expect(b.engine.conflictCount).toBe(0);
    expect(remote.records.get("note:draft")?.deleted).toBe(false);
    expect(
      remote.records.get("document:document.home")?.data,
    ).not.toHaveProperty("automationReceipt");
    const cursor = remote.sequence;
    await b.engine.run();
    expect(remote.sequence).toBe(cursor);
    expect(b.doc).toHaveProperty("automationReceipt", "local");
  });

  it("keeps the local automation receipt across full remote applies", async () => {
    const remote = new Remote();
    const a = await device(remote, "origin");
    const b = await device(remote, "other");
    await a.init("upload");
    await a.engine.run();
    await b.init("download");
    Object.assign(b.doc, { automationReceipt: "local" });
    expect(await b.engine.hasChanges()).toBe(false);
    a.doc.notes[0].title = "renamed";
    await a.engine.run();
    await b.engine.run(false);
    expect(b.doc.notes[0].title).toBe("renamed");
    expect(b.doc).toHaveProperty("automationReceipt", "local");
  });

  it("explains a blank draft and a named cloud version without a common baseline", async () => {
    const remote = new Remote(),
      a = await device(remote, "a"),
      b = await device(remote, "b");
    a.doc.notes[0].title = "private-title";
    b.doc.notes[0].title = "Untitled";
    a.edit("text.start", "private-body");
    b.edit("text.start", "");
    await a.init("upload");
    await a.engine.run();
    await b.init("download");
    const report = b.engine.diagnosticState();
    expect(report.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "note",
          note: 1,
          localState: "default-title",
          remoteState: "present",
          reason: "no-base",
        }),
        expect.objectContaining({
          kind: "block",
          note: 1,
          localState: "empty",
          remoteState: "present",
          reason: "no-base",
        }),
      ]),
    );
    expect(JSON.stringify(report)).not.toMatch(
      /private|Untitled|note\.start|text\.start/,
    );
    expect(
      b.engine.diagnostics.events.some(
        (row) => row.event === "conflict.no-base",
      ),
    ).toBe(true);
    await b.engine.diagnostics.flush();
  });

  it("retains divergent blocks on first join until reviewed across restart", async () => {
    const remote = new Remote(),
      a = await device(remote, "a"),
      b = await device(remote, "b");
    const [id] = textIDs(a.doc);
    a.edit(id, "cloud");
    b.edit(id, "local");
    await a.init("upload");
    await a.engine.run();
    await b.init("download");
    await b.reopen();
    await b.engine.run();
    expect(b.text(id)).toBe("local");
    expect(remote.records.get("block:" + id)?.data?.source).toBe("cloud");
    expect(b.engine.status.conflict?.conflicts.map((c) => c.key)).toEqual([
      "block:" + id,
    ]);
    await b.engine.resolve(
      { ["block:" + id]: "local" },
      undefined,
      b.engine.status.conflict?.reviewId,
    );
    await b.engine.run();
    expect(remote.records.get("block:" + id)?.data?.source).toBe("local");
  });

  it("merges separate offline edits and resolves same-block conflicts without losing either version", async () => {
    const remote = new Remote(),
      a = await device(remote, "a");
    await a.init("upload");
    await a.engine.run();
    const b = await device(remote, "b");
    await b.init("download");
    const [first, second] = textIDs(a.doc);
    expect(second).toBeTruthy();
    a.edit(first, "A");
    b.edit(second, "B");
    await a.engine.run();
    await b.engine.run();
    await a.engine.run(false);
    expect(a.text(second)).toBe("B");
    expect(b.text(first)).toBe("A");
    a.edit(first, "A competing");
    b.edit(first, "B competing");
    await a.engine.run();
    await b.engine.run();
    expect(b.engine.status.conflict?.conflicts).toHaveLength(1);
    expect(b.text(first)).toBe("B competing");
    await b.reopen();
    expect(b.engine.status.conflict).toBeTruthy();
    remote.records.get("block:" + first)!.updatedAt =
      "2026-01-01T00:00:00.123456Z"; // Snapshot timestamp precision is not a semantic edit.
    await b.engine.resolve(
      { ["block:" + first]: "local" },
      undefined,
      b.engine.status.conflict?.reviewId,
    );
    await b.engine.run();
    await a.engine.run(false);
    expect(a.text(first)).toBe("B competing");
    expect(
      remote.log
        .flatMap((b) => b.records)
        .some((r) => r.data?.source === "A competing"),
    ).toBe(true);
  });
  it("replays the same outbox after lost acknowledgement while preserving newer typing", async () => {
    const remote = new Remote(),
      a = await device(remote, "a");
    await a.init("upload");
    await a.engine.run();
    const [id] = textIDs(a.doc);
    a.edit(id, "sent generation");
    remote.beforeCommit = async () => {
      a.edit(id, "newer generation");
    };
    remote.failAfterCommit = true;
    await expect(a.engine.run()).rejects.toThrow("connection lost");
    const queue = JSON.parse(
      await readFile(join(a.folder, "state.json"), "utf8"),
    ).pending;
    expect(queue.mutations[0].data.source).toBe("sent generation");
    await a.reopen();
    await a.init("download");
    expect(a.engine.status.pending).toBe(true);
    await a.engine.run();
    expect(a.text(id)).toBe("newer generation");
    expect(a.engine.status.pending).toBe(false);
    expect(
      remote.log
        .flatMap((b) => b.records)
        .filter((r) => r.data?.source === "sent generation"),
    ).toHaveLength(1);
    expect(remote.records.get("block:" + id)?.data?.source).toBe(
      "newer generation",
    );
  });
  it("does not move the cursor or overwrite input when the editor changes during remote apply", async () => {
    const remote = new Remote(),
      a = await device(remote, "a");
    await a.init("upload");
    await a.engine.run();
    const b = await device(remote, "b");
    await b.init("download");
    const [id] = textIDs(a.doc);
    a.edit(id, "cloud");
    await a.engine.run();
    const cursor = b.engine.status.cursor;
    const apply = b.io.apply;
    b.io.apply = async () => {
      b.edit(id, "typing");
      throw Error("EDITOR_BUSY");
    };
    await expect(b.engine.run(false)).rejects.toThrow("EDITOR_BUSY");
    expect(b.engine.status.cursor).toBe(cursor);
    b.io.apply = apply;
    await b.engine.run(false);
    expect(b.text(id)).toBe("typing");
    expect(b.engine.status.conflict).toBeTruthy();
  });
  it("resets an expired change log using the old baseline and refuses stale conflict choices", async () => {
    const remote = new Remote(),
      a = await device(remote, "a");
    await a.init("upload");
    await a.engine.run();
    const b = await device(remote, "b");
    await b.init("download");
    const [first, second] = textIDs(a.doc);
    a.edit(first, "remote");
    b.edit(second, "offline");
    await a.engine.run();
    remote.reset = true;
    await b.engine.run();
    expect(b.text(first)).toBe("remote");
    expect(b.text(second)).toBe("offline");
    a.edit(first, "remote again");
    b.edit(first, "conflict");
    await a.engine.run();
    await b.engine.run();
    a.edit(first, "remote moved");
    await a.engine.run();
    await expect(
      b.engine.resolve(
        { ["block:" + first]: "local" },
        undefined,
        b.engine.status.conflict?.reviewId,
      ),
    ).rejects.toThrow("已变化");
    expect(b.engine.status.conflict?.conflicts[0].remote?.data?.source).toBe(
      "remote moved",
    );
  });
  it("restores an old block as a new durable edit and rejects stale review", async () => {
    const remote = new Remote(),
      a = await device(remote, "a");
    await a.init("upload");
    await a.engine.run();
    const [id] = textIDs(a.doc);
    a.edit(id, "version two");
    await a.engine.run();
    const old = (await remote.history("space.test", "block", id))[0];
    await expect(a.engine.restoreBlock(old, 1)).rejects.toThrow("已变化");
    await a.engine.restoreBlock(old, 2);
    await a.engine.run();
    expect(remote.records.get("block:" + id)?.version).toBe(3);
    expect(a.text(id)).toBe(old.data!.source);
  });
  it("can submit a smaller edit after the server rejects the previous batch for quota", async () => {
    const remote = new Remote(),
      a = await device(remote, "quota");
    await a.init("upload");
    await a.engine.run();
    const [id] = textIDs(a.doc);
    a.edit(id, "large change");
    remote.beforeCommit = async () => {
      throw new SyncAPIError(422, "content_limit", "over budget");
    };
    await expect(a.engine.run()).rejects.toThrow("over budget");
    expect(a.engine.status.pending).toBe(false);
    expect(a.text(id)).toBe("large change");
    a.edit(id, "small");
    await a.engine.run();
    expect(remote.records.get("block:" + id)?.data?.source).toBe("small");
  });
  it("rebuilds an unsent upload when its original was compressed while offline", async () => {
    const remote = new Remote(),
      a = await device(remote, "a");
    await a.init("upload");
    await a.engine.run();
    const old = {
      id: "image.before",
      name: "a.png",
      mime: "image/png",
      sha256: "a".repeat(64),
      bytes: 100,
    };
    const asset = {
      id: "image.after",
      name: "a.webp",
      mime: "image/webp",
      sha256: "b".repeat(64),
      bytes: 50,
    };
    a.doc.assets.push(old);
    a.doc.blocks.push({ id: "block.pic", type: "image", asset: old.id });
    a.doc.notes[0].blocks.push("block.pic");
    a.doc.revision++;
    a.io.original = async () => Buffer.alloc(100);
    remote.upload = async () => {
      throw Error("offline");
    };
    await expect(a.engine.run()).rejects.toThrow("offline");
    expect(a.engine.status.pending).toBe(true);
    Object.assign(
      a.doc,
      applyCanvasCommands(a.doc, a.doc.revision, [
        {
          type: "replace_image",
          id: "block.pic",
          previous: old.id,
          asset,
          operation: "compress",
        },
      ]),
    );
    a.io.original = async (_, meta) =>
      meta.id === asset.id ? Buffer.alloc(50) : undefined;
    remote.upload = async () => {};
    remote.download = async () => {
      throw new SyncAPIError(404, "not_found", "not uploaded");
    };
    await a.reopen();
    await a.engine.run();
    expect(a.engine.status.pending).toBe(false);
    expect(remote.records.has("asset:" + old.id)).toBe(false);
    expect(remote.records.get("block:block.pic")?.data).toMatchObject({
      asset: asset.id,
      imageEdit: {
        originalBytes: 100,
        originalMime: old.mime,
        compressed: true,
      },
    });
  });
  it("drains a failed batch before retrying and fetches each missing original once", async () => {
    const remote = new Remote(),
      a = await device(remote, "a"),
      b = await device(remote, "b");
    await a.init("upload");
    await a.engine.run();
    await b.init("download");
    const cursor = b.engine.status.cursor;
    const bytes = Buffer.from("x");
    for (const [i, hash] of [..."aabcde"].entries()) {
      const id = "asset." + i;
      a.doc.assets.push({
        id,
        name: "file.pdf",
        mime: "application/pdf",
        sha256: hash.repeat(64),
        bytes: bytes.length,
      });
      a.doc.blocks.push({ id: "file." + i, type: "file", asset: id });
      a.doc.notes[0].blocks.push("file." + i);
    }
    a.doc.revision++;
    a.io.original = async () => bytes;
    await a.engine.run();
    const cached = new Set<string>();
    b.io.original = async (_, asset, incoming) => {
      if (incoming) cached.add(asset.sha256);
      return cached.has(asset.sha256) ? bytes : undefined;
    };
    let active = 0,
      peak = 0,
      calls = 0;
    remote.download = async () => {
      if (++calls === 2) throw Error("interrupted");
      peak = Math.max(peak, ++active);
      await new Promise((r) => setImmediate(r));
      active--;
      return bytes;
    };
    await expect(b.engine.run(false)).rejects.toThrow("interrupted");
    expect(active).toBe(0);
    expect(calls).toBe(3);
    expect(cached.size).toBe(2);
    expect(b.engine.status.cursor).toBe(cursor);
    expect(b.doc.assets).toHaveLength(0);
    await b.engine.run(false);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(3);
    expect(calls).toBe(6);
    expect(cached.size).toBe(5);
    expect(b.doc.assets).toHaveLength(6);
    expect(b.engine.status.cursor).toBe(remote.sequence);
  });
  it("restores a deleted attachment block with its retained asset identity and original", async () => {
    const remote = new Remote(),
      a = await device(remote, "a");
    const bytes = Buffer.from("synthetic original");
    const asset = {
      id: "asset.restore",
      name: "restore.pdf",
      mime: "application/pdf",
      bytes: bytes.length,
      sha256: "a".repeat(64),
    };
    a.doc.assets.push(asset);
    a.doc.blocks.push({ id: "file.restore", type: "file", asset: asset.id });
    const note = a.doc.notes[0];
    note.blocks.push("file.restore");
    a.io.original = async () => bytes;
    await a.init("upload");
    await a.engine.run();
    a.doc.blocks = a.doc.blocks.filter((b) => b.id !== "file.restore");
    note.blocks = note.blocks.filter((id) => id !== "file.restore");
    a.doc.assets = [];
    a.doc.revision++;
    a.engine.observe(a.doc);
    await a.engine.run();
    expect(remote.records.get("block:file.restore")?.deleted).toBe(true);
    a.io.original = async () => undefined;
    let downloads = 0;
    remote.download = async () => {
      downloads++;
      return bytes;
    };
    const version = (
      await remote.history("space.test", "block", "file.restore")
    )[0];
    await a.engine.restoreBlock(version, 2, note.id);
    expect(a.doc.notes[0].blocks).toContain("file.restore");
    expect(a.doc.assets).toContainEqual(asset);
    expect(downloads).toBe(1);
    a.io.original = async () => bytes;
    await a.engine.run();
    expect(remote.records.get("block:file.restore")?.version).toBe(3);
    expect(remote.records.get("asset:asset.restore")?.deleted).toBe(false);
  });
  it("lets separate save groups sync while a conflicting atomic group waits", async () => {
    const remote = new Remote(),
      a = await device(remote, "a");
    await a.init("upload");
    await a.engine.run();
    const b = await device(remote, "b");
    await b.init("download");
    const [first, second] = textIDs(a.doc);
    a.edit(first, "cloud conflict");
    await a.engine.run();
    b.edit(first, "local conflict");
    await b.engine.run();
    const reviewed = b.engine.status.conflict!.reviewId;
    b.edit(second, "independent change");
    await b.engine.run();
    expect(remote.records.get("block:" + second)?.data?.source).toBe(
      "independent change",
    );
    expect(remote.records.get("block:" + first)?.data?.source).toBe(
      "cloud conflict",
    );
    expect(b.engine.status.conflict).toBeTruthy();
    await expect(
      b.engine.resolve({ ["block:" + first]: "local" }, undefined, reviewed),
    ).rejects.toThrow("已变化");
    await b.reopen();
    expect(b.engine.status.conflict).toBeTruthy();
    await b.engine.resolve(
      { ["block:" + first]: "local" },
      undefined,
      b.engine.status.conflict!.reviewId,
    );
    await b.engine.run();
    expect(remote.records.get("block:" + first)?.data?.source).toBe(
      "local conflict",
    );
  });
  it("does not split one atomic save just because only one of its blocks conflicts", async () => {
    const remote = new Remote(),
      a = await device(remote, "a");
    await a.init("upload");
    await a.engine.run();
    const b = await device(remote, "b");
    await b.init("download");
    const [first, second] = textIDs(a.doc);
    const old = remote.records.get("block:" + second)?.data?.source;
    a.edit(first, "cloud");
    await a.engine.run();
    for (const id of [first, second])
      (
        b.doc.blocks.find((block) => block.id === id) as { source: string }
      ).source = "atomic local";
    b.doc.revision++;
    b.engine.observe(b.doc);
    await b.engine.flushObservations();
    await b.reopen();
    await b.engine.run();
    expect(b.engine.status.conflict).toBeTruthy();
    expect(remote.records.get("block:" + second)?.data?.source).toBe(old);
    expect(await b.engine.hasChanges()).toBe(false);
  });
  it("waits for the local save journal before a manual upload", async () => {
    const remote = new Remote(),
      a = await device(remote, "a");
    await a.init("upload");
    await a.engine.run();
    const [id] = textIDs(a.doc);
    a.edit(id, "immediate sync");
    await Promise.all([a.engine.flushObservations(), a.engine.run()]);
    expect(remote.records.get("block:" + id)?.data?.source).toBe(
      "immediate sync",
    );
  });
  it("poll-only has no cloud writes and refuses uninitialized or changed bindings", async () => {
    const remote = new Remote(),
      a = await device(remote, "a");
    await expect(a.engine.run()).rejects.toThrow("请先选择");
    await a.init("upload");
    await a.engine.run(false);
    expect(remote.sequence).toBe(0);
    await expect(
      SyncEngine.open(
        a.folder,
        {
          server: "http://127.0.0.1",
          user: "other",
          space: "space.test",
          library: a.folder,
        },
        remote,
        a.io,
      ),
    ).rejects.toThrow("不匹配");
  });
});

it("skips re-encoding an unchanged verified snapshot only while the local identity and remote base match", async () => {
  const d = await device(new Remote(), "idle");
  await d.init("upload");
  await d.engine.run();
  let token: symbol | undefined = Symbol();
  d.io.verifiedToken = () => token;
  const read = d.io.read;
  let reads = 0;
  d.io.read = async () => {
    reads++;
    return read();
  };
  expect(await d.engine.hasChanges()).toBe(false);
  expect(await d.engine.hasChanges()).toBe(false);
  expect(reads).toBe(1);
  token = undefined;
  expect(await d.engine.hasChanges()).toBe(false);
  expect(reads).toBe(2);
  token = Symbol();
  d.edit(d.doc.notes[0].blocks[0], "updated");
  expect(await d.engine.hasChanges()).toBe(true);
  expect(await d.engine.hasChanges()).toBe(true);
  expect(reads).toBe(4);
});

describe("compact sync review", () => {
  async function pair() {
    const remote = new Remote(),
      a = await device(remote, "a"),
      b = await device(remote, "b");
    a.edit("text.start", "first\nunchanged\nmeet at noon\nunchanged\nlast");
    await a.init("upload");
    await a.engine.run();
    await b.init("download");
    return { a, b, remote };
  }
  it("reconnects and converges after edits to different paragraphs in the same block", async () => {
    const { a, b } = await pair();
    a.edit("text.start", a.text("text.start").replace("first", "start"));
    b.edit("text.start", b.text("text.start").replace("last", "end"));
    await a.engine.run();
    await b.engine.run();
    await a.engine.run();
    expect(b.engine.reviewTargets).toEqual([]);
    expect(a.text("text.start")).toBe(
      "start\nunchanged\nmeet at noon\nunchanged\nend",
    );
    expect(b.text("text.start")).toBe(a.text("text.start"));
  });
  it.each(["local", "remote", "both"] as const)(
    "previews only disputed lines and keeps independent edits on %s",
    async (side) => {
      const { a, b } = await pair();
      a.edit("text.start", "start\nunchanged\nmeet at nine\nunchanged\nlast");
      b.edit("text.start", "first\nunchanged\nmeet at ten\nunchanged\nend");
      await a.engine.run();
      await b.engine.run();
      const review = b.engine.noteReview("note:note.start")!;
      expect(review.target.reason).toBe("text");
      expect(review.allowBoth).toBe(true);
      expect(review.local.map((x) => x.text)).toEqual(["meet at ten"]);
      expect(review.remote.map((x) => x.text)).toEqual(["meet at nine"]);
      expect(review.base?.map((x) => x.text)).toEqual(["meet at noon"]);
      await b.engine.resolve({}, undefined, review.reviewId, {
        key: review.target.key,
        side,
      });
      await b.engine.run();
      await a.engine.run();
      await b.reopen();
      await b.engine.run();
      for (const d of [a, b]) {
        expect(d.engine.conflictCount).toBe(0);
        expect(d.text("text.start")).toBe(
          "start\nunchanged\nmeet at " +
            (side === "remote" ? "nine" : "ten") +
            "\nunchanged\nend",
        );
        if (side === "both") {
          expect(d.doc.notes.length).toBe(3);
          const copy = d.doc.notes[1];
          expect(copy.id).not.toBe("note.start");
          expect(copy.blocks[0]).not.toBe("text.start");
          expect(d.text(copy.blocks[0])).toBe(
            "start\nunchanged\nmeet at nine\nunchanged\nend",
          );
        }
      }
    },
  );
  it("clips a library reorder to its changed neighborhood, never the full title list", async () => {
    const remote = new Remote(),
      a = await device(remote, "a"),
      b = await device(remote, "b");
    for (let i = 0; i < 100; i++)
      a.doc.notes.push({ id: "note.a" + i, title: "Title " + i, blocks: [] });
    await a.init("upload");
    await a.engine.run();
    await b.init("download");
    for (const d of [a, b]) {
      d.doc.notes.splice(d === a ? 8 : 14, 0, ...d.doc.notes.splice(4, 1));
      d.doc.revision++;
      d.engine.observe(d.doc);
    }
    await a.engine.run();
    await b.engine.run();
    const review = b.engine.noteReview("library")!;
    expect(review.target.reason).toBe("order");
    expect(review.allowBoth).toBe(false);
    expect(JSON.stringify(review)).not.toContain("Title 98");
    expect(review.remote.length).toBeLessThan(15);
    await expect(
      b.engine.resolve({}, undefined, review.reviewId, {
        key: "library",
        side: "both",
      }),
    ).rejects.toThrow();
    await b.engine.resolve({}, undefined, review.reviewId, {
      key: "library",
      side: "remote",
    });
    expect(b.doc.notes.map((n) => n.id)).toEqual(a.doc.notes.map((n) => n.id));
  });
  it("keeps automatic edits when combining individual disputes and rejects missing choices", async () => {
    const { a, b } = await pair();
    a.edit("text.start", "A1\nunchanged\ncloud only\nunchanged\nA2");
    b.edit("text.start", "B1\nunchanged\nmeet at noon\nunchanged\nB2");
    await a.engine.run();
    await b.engine.run();
    const review = b.engine.noteReview("note:note.start")!;
    expect(
      review.plans?.[0].pieces.filter((p) => p.fixed === undefined),
    ).toHaveLength(2);
    const resolve = (values: (string | null)[]) =>
      b.engine.resolve({}, undefined, review.reviewId, {
        key: review.target.key,
        side: "local",
        fragments: [values],
      });
    await expect(resolve(["B1"])).rejects.toThrow();
    await expect(resolve(["B1", null])).rejects.toThrow();
    await resolve(["B1", "A2 edited"]);
    expect(b.text("text.start")).toBe(
      "B1\nunchanged\ncloud only\nunchanged\nA2 edited",
    );
  });
  it("checks pending reviews from the saved cloud cursor without replaying the library", async () => {
    const { a, b, remote } = await pair();
    a.edit("text.start", "cloud");
    b.edit("text.start", "mine");
    await a.engine.run();
    await b.engine.run();
    await b.reopen();
    const first = b.engine.noteReview("note:note.start")!;
    const cursor = remote.sequence;
    expect(b.engine.status.cursor).toBeLessThan(cursor);
    const changes = remote.changes.bind(remote);
    const requested: number[] = [];
    remote.changes = async (space, after) => {
      requested.push(after);
      return changes(space, after);
    };
    remote.snapshot = async () => {
      throw Error("unexpected full snapshot");
    };
    await b.engine.run(false);
    expect(requested).toEqual([cursor]);
    a.edit("text.start", "later");
    await a.engine.run();
    requested.length = 0;
    const choice = { key: first.target.key, side: "remote" } as const;
    await expect(
      b.engine.resolve({}, undefined, first.reviewId, choice),
    ).rejects.toThrow("已变化");
    expect(b.text("text.start")).toBe("mine");
    const next = b.engine.noteReview(first.target.key)!;
    await b.engine.resolve({}, undefined, next.reviewId, choice);
    expect(b.text("text.start")).toBe("later");
    await b.engine.undoReview(b.engine.undoReviewId!);
    expect(b.text("text.start")).toBe("mine");
    expect(requested).toEqual([cursor, remote.sequence, remote.sequence]);
  });
  it.each(["undo", "edited", "cloud"] as const)(
    "guards undo when state is %s",
    async (mode) => {
      const { a, b } = await pair();
      a.edit("text.start", "cloud");
      b.edit("text.start", "mine");
      await a.engine.run();
      await b.engine.run();
      const review = b.engine.noteReview("note:note.start")!;
      await b.engine.resolve({}, undefined, review.reviewId, {
        key: review.target.key,
        side: "remote",
      });
      expect(b.text("text.start")).toBe("cloud");
      const token = b.engine.undoReviewId!;
      expect(token).toBeTruthy();
      if (mode === "undo") {
        await b.engine.undoReview(token);
        expect(b.text("text.start")).toBe("mine");
        await b.reopen();
        await b.engine.run();
        expect(b.engine.noteReview("note:note.start")?.reviewId).toBe(
          review.reviewId,
        );
        await expect(b.engine.undoReview(token)).rejects.toThrow();
      } else {
        if (mode === "edited") b.edit("text.start", "later");
        if (mode === "cloud") {
          a.edit("text.start", "later");
          await a.engine.run();
        }
        await expect(b.engine.undoReview(token)).rejects.toThrow();
        expect(b.text("text.start")).toBe(
          mode === "edited" ? "later" : "cloud",
        );
      }
    },
  );
});

it.each(["local", "remote"] as const)(
  "resolves an edited vs removed paragraph together with its order (%s)",
  async (side) => {
    const remote = new Remote(),
      a = await device(remote, "a"),
      b = await device(remote, "b");
    await a.init("upload");
    await a.engine.run();
    await b.init("download");
    a.doc.notes[0].blocks = [];
    a.doc.blocks = a.doc.blocks.filter((block) => block.id !== "text.start");
    a.doc.revision++;
    a.engine.observe(a.doc);
    b.edit("text.start", "keep me");
    await a.engine.run();
    await b.engine.run();
    await b.reopen();
    const review = b.engine.noteReview("note:note.start")!;
    expect(review.local.some((x) => x.text === "keep me")).toBe(true);
    expect(b.doc.notes[0].blocks).toContain("text.start");
    await b.engine.resolve({}, undefined, review.reviewId, {
      key: review.target.key,
      side,
    });
    await b.engine.run();
    await a.engine.run();
    for (const d of [a, b]) {
      expect(d.doc.notes[0].blocks.includes("text.start")).toBe(
        side === "local",
      );
      expect(d.doc.blocks.some((x) => x.id === "text.start")).toBe(
        side === "local",
      );
      expect(d.engine.conflictCount).toBe(0);
    }
  },
);

it("records shared Markdown snapshots with the same durable groups as full observations", async () => {
  const a = await device(new Remote(), "fast");
  const b = await device(new Remote(), "full");
  const initial = a.doc;
  const edit = (doc: CanvasDocument, ids: string[], source: string) => ({
    ...doc,
    revision: doc.revision + 1,
    blocks: doc.blocks.map((block) =>
      block.type === "markdown" && ids.includes(block.id)
        ? { ...block, source }
        : block,
    ),
  });
  const one = edit(initial, ["text.start"], "一");
  const two = edit(one, ["text.start", "text.questions"], "二");
  const renamed = {
    ...two,
    revision: two.revision + 1,
    notes: two.notes.map((n) => ({ ...n, title: n.title + "!" })),
  };
  const read = async (folder: string) => {
    const { observed, groups } = JSON.parse(
      await readFile(join(folder, "state.json"), "utf8"),
    );
    return { observed, groups };
  };
  for (const doc of [
    initial,
    one,
    two,
    renamed,
    edit(renamed, ["text.start"], "三"),
  ]) {
    a.engine.observeSaved(doc);
    b.engine.observe(doc);
    await Promise.all([
      a.engine.flushObservations(),
      b.engine.flushObservations(),
    ]);
    expect(await read(a.folder)).toEqual(await read(b.folder));
  }
});
