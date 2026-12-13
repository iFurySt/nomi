import { mkdir, lstat, rename, rm } from "node:fs/promises";
import { join, dirname, relative } from "node:path";
import { randomUUID } from "node:crypto";
import {
  atomicFile,
  directory,
  regularFile,
  snapshotJSON,
} from "./document-files";
import {
  packageFile,
  packageHash,
  planPackages,
  type PackageTree,
} from "./nomi-package";
import {
  removedNoteTrees,
  type TrashItem,
  type TrashedNotes,
} from "../../core/src/canvas/note-trash";
import type { CanvasDocument } from "../../core/src/canvas/index";

type Operation =
  | { type: "purge-receipt"; receipt: string; before: string }
  | { type: "move"; from: string; to: string }
  | {
      type: "write";
      path: string;
      source: string;
      before: string | null;
      after: string;
    }
  | { type: "mkdir"; path: string };
interface Journal {
  version: 1 | 2;
  token: string;
  cursor: number;
  operations: Operation[];
}
const exists = async (path: string) => {
  try {
    await lstat(path);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw e;
  }
};
async function unlistedFile(root: string, name: string) {
  try {
    return await packageFile(root, name, 32 * 1024 * 1024);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return undefined;
  }
}
async function safeParents(root: string, path: string) {
  const pieces = path.split("/");
  if (
    path.startsWith("/") ||
    pieces.some((s) => !s || s === "." || s === "..") ||
    path.includes("\\") ||
    path.includes("\0")
  )
    throw Error("恢复事务路径无效。");
  await directory(root);
  for (let i = 1; i < pieces.length; i++)
    await directory(join(root, ...pieces.slice(0, i)));
}
async function safeMkdir(root: string, path: string) {
  const parts = path.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const p = parts.slice(0, i).join("/");
    await safeParents(root, p);
    if (!(await exists(join(root, p)))) await mkdir(join(root, p));
    await directory(join(root, p));
  }
}
export async function recoverPackages(root: string, key: string) {
  const pointer = join(root, "workspaces", key + ".package-journal");
  if (!(await exists(pointer))) return;
  const j = JSON.parse(
    (await regularFile(pointer, 8 * 1024 * 1024)).toString(),
  ) as Journal;
  if (
    (j.version !== 1 && j.version !== 2) ||
    !/^[-a-f0-9]{36}$/.test(j.token) ||
    !Array.isArray(j.operations) ||
    !Number.isInteger(j.cursor) ||
    j.cursor < 0 ||
    j.cursor > j.operations.length
  )
    throw Error("文稿包恢复日志无效。");
  // Large imports have thousands of operations. Checkpoint only the cursor after each
  // idempotent step, keeping the validated operation list immutable while recovering.
  const progress = `.nomi-history/${j.token}/cursor`;
  if (j.version === 2) {
    await safeParents(root, progress);
    if (await exists(join(root, progress))) {
      j.cursor = JSON.parse((await packageFile(root, progress, 32)).toString());
      if (
        !Number.isSafeInteger(j.cursor) ||
        j.cursor < 0 ||
        j.cursor > j.operations.length
      )
        throw Error("文稿包恢复进度无效。");
    }
  }
  // A short batch of independent atomic writes can be replayed from its beginning.
  const replayFromStart =
    j.version === 2 &&
    j.operations.length <= 32 &&
    j.operations.every((op) => op.type === "write") &&
    new Set(j.operations.map((op) => op.type === "write" && op.path)).size ===
      j.operations.length;
  for (; j.cursor < j.operations.length; j.cursor++) {
    const op = j.operations[j.cursor];
    if (op.type === "mkdir") await safeMkdir(root, op.path);
    else if (op.type === "move") {
      await safeParents(root, op.from);
      await safeParents(root, op.to);
      if (await exists(join(root, op.from))) {
        if (await exists(join(root, op.to)))
          throw Error("恢复目标已被外部修改，原资料已保留。");
        await directory(join(root, op.from));
        await rename(join(root, op.from), join(root, op.to));
      } else if (!(await exists(join(root, op.to))))
        throw Error("文稿包恢复目录缺失。");
    } else if (op.type === "purge-receipt") {
      if (!/^[a-f0-9]{64}$/.test(op.receipt)) throw Error("回收站记录无效。");
      const path = `workspaces/${key}.trash/${op.receipt}/entry.json`;
      const bytes = await unlistedFile(root, path);
      if (bytes) {
        if (packageHash(bytes) !== op.before) throw Error("回收站记录已更新。");
        await rm(join(root, path));
      }
    } else if (op.type === "write") {
      await safeParents(root, op.path);
      const now = (await exists(join(root, op.path)))
        ? await packageFile(root, op.path, 32 * 1024 * 1024)
        : undefined;
      const hash = now ? packageHash(now) : null;
      if (hash !== op.after) {
        if (hash !== op.before)
          throw Error("文件在提交期间被外部修改，已停止并保留恢复资料。");
        if (!op.source.startsWith(`.nomi-history/${j.token}/staged/`))
          throw Error("恢复原件路径无效。");
        const bytes = await packageFile(root, op.source, 32 * 1024 * 1024);
        if (packageHash(bytes) !== op.after) throw Error("恢复原件损坏。");
        await atomicFile(join(root, op.path), bytes);
      }
    } else throw Error("未知恢复操作。");
    if (j.version === 2 && !replayFromStart)
      await atomicFile(join(root, progress), String(j.cursor + 1));
    else if (j.version === 1)
      await atomicFile(pointer, JSON.stringify({ ...j, cursor: j.cursor + 1 }));
  }
  await rm(pointer);
  if (j.version === 2) await rm(join(root, progress), { force: true });
}
interface FileChange {
  path: string;
  bytes: Buffer;
  before?: Buffer;
}
async function beginTransaction(root: string, key: string) {
  const token = randomUUID(),
    base = `.nomi-history/${token}`,
    ops: Operation[] = [];
  await safeMkdir(root, base + "/staged");
  const stagedAssets: string[] = [];
  let serial = 0;
  const write = async (
    path: string,
    bytes: Buffer,
    before: Buffer | undefined,
    createParent = true,
    unlistedBackup?: string,
  ) => {
    // Unlisted files aren't covered by the package fingerprint. Even identical
    // bytes need a journal step to check the file again at publication time.
    if (!unlistedBackup && before?.equals(bytes)) return;
    const source = `${base}/staged/${serial++}`;
    await atomicFile(join(root, source), bytes);
    if (/\/assets\/[a-f0-9]{64}\.(png|jpg|webp|gif)$/.test(path))
      stagedAssets.push(source);
    if (before && !before.equals(bytes)) {
      const backup = unlistedBackup ?? `${base}/before-${serial}`;
      if (unlistedBackup) await safeMkdir(root, dirname(backup));
      await atomicFile(join(root, backup), before);
    }
    if (createParent)
      ops.push({ type: "mkdir", path: dirname(path).replaceAll("\\", "/") });
    ops.push({
      type: "write",
      path,
      source,
      before: before ? packageHash(before) : null,
      after: packageHash(bytes),
    });
  };
  async function commit(check: () => Promise<void>) {
    await check();
    const journal: Journal = { version: 2, token, cursor: 0, operations: ops };
    const encoded = JSON.stringify(journal);
    if (Buffer.byteLength(encoded) > 8 * 1024 * 1024)
      throw Error("修改超过单次文件事务预算。");
    await atomicFile(
      join(root, "workspaces", key + ".package-journal"),
      encoded,
    );
    await recoverPackages(root, key);
    // These are replay inputs, not before-images. Do not archive a second
    // copy of every newly written picture once the commit is durable.
    for (const path of stagedAssets) {
      await safeParents(root, path)
        .then(() => rm(join(root, path)))
        .catch(() => {});
    }
  }
  return { base, ops, write, commit };
}

export async function purgeTrashReceipt(
  root: string,
  key: string,
  id: string,
  deletedAt: number,
) {
  await recoverPackages(root, key);
  const folder = `workspaces/${key}.trash`;
  const index = folder + "/index.json";
  const previous = await packageFile(root, index, 32 * 1024 * 1024);
  const items: TrashItem[] = JSON.parse(previous.toString());
  if (!items.some((item) => item.id === id && item.deletedAt === deletedAt))
    throw Error("回收站条目已变更，请重新选择。");
  const receipt = packageHash(id);
  const bytes = await packageFile(
    root,
    `${folder}/${receipt}/entry.json`,
    32 * 1024 * 1024,
  );
  const entry: TrashedNotes = JSON.parse(bytes.toString());
  if (entry.id !== id || entry.deletedAt !== deletedAt)
    throw Error("回收站条目已变更，请重新选择。");
  const ids = entry.notes.map((note) => note.id);
  const tx = await beginTransaction(root, key);
  await tx.write(
    index,
    Buffer.from(JSON.stringify(items.filter((item) => item.id !== id))),
    previous,
    false,
  );
  tx.ops.push({ type: "purge-receipt", receipt, before: packageHash(bytes) });
  await tx.commit(async () => {});
  return ids;
}

export async function commitTextFiles(
  root: string,
  key: string,
  changes: FileChange[],
  check: () => Promise<void>,
) {
  const tx = await beginTransaction(root, key);
  await safeMkdir(root, "workspaces/" + key + ".markdown");
  for (const change of changes)
    await tx.write(change.path, change.bytes, change.before, false);
  await tx.commit(check);
}
/** Journal only changed files. Directory renames preserve package inode and all unowned files. */
export async function commitPackages(
  root: string,
  folder: string,
  key: string,
  snapshot: unknown,
  document: CanvasDocument,
  previous: PackageTree | undefined,
  originals: Map<string, Buffer>,
  check: () => Promise<void>,
) {
  const { base, ops, write, commit } = await beginTransaction(root, key);
  await safeMkdir(root, base + "/hold");
  const plan = planPackages(document, previous, originals);
  const cachePath = "workspaces/" + key;
  let beforeCache: Buffer | undefined;
  try {
    beforeCache = await regularFile(join(root, cachePath), 32 * 1024 * 1024);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  if (beforeCache)
    await atomicFile(join(root, base, "before.json"), beforeCache);
  if (previous) {
    const trash = cachePath + ".trash";
    const entries = removedNoteTrees(previous.document, document);
    const previousIds = new Set(previous.document.notes.map((n) => n.id));
    if (entries.length || document.notes.some((n) => !previousIds.has(n.id))) {
      const index = trash + "/index.json";
      const prior = await unlistedFile(root, index);
      const items: TrashItem[] = prior ? JSON.parse(prior.toString()) : [];
      const replaced = new Set(
        [...document.notes, ...entries].map((n) => n.id),
      );
      const remaining = items.filter((item) => !replaced.has(item.id));
      const incoming = new Set(entries.map((entry) => entry.id));
      for (const item of items) {
        if (replaced.has(item.id) && !incoming.has(item.id)) {
          const receipt = packageHash(item.id);
          ops.push({
            type: "move",
            from: trash + "/" + receipt,
            to: base + "/restored-" + receipt,
          });
        }
      }
      for (const entry of entries) {
        const path = `${trash}/${packageHash(entry.id)}/entry.json`;
        await write(
          path,
          Buffer.from(JSON.stringify(entry)),
          await unlistedFile(root, path),
        );
        const { id, title, deletedAt, count } = entry;
        remaining.push({ id, title, deletedAt, count });
      }
      if (entries.length || remaining.length !== items.length)
        await write(index, Buffer.from(JSON.stringify(remaining)), prior);
    }
  }
  const old = new Map(previous?.entries.map((e) => [e.manifest.packageId, e]));
  // The tree is read parent first. Stage only moved/deleted packages and
  // their descendants, including paths reused by a different parent.
  const relocating = new Set<string>();
  for (const [id, entry] of old) {
    if (
      (entry.parentId && relocating.has(entry.parentId)) ||
      relative(join(root, folder), entry.path) !== plan.get(id)?.path
    )
      relocating.add(id);
  }
  if (!previous) {
    if (await exists(join(root, folder)))
      ops.push({ type: "move", from: folder, to: base + "/legacy-tree" });
    ops.push({ type: "mkdir", path: folder });
  } else if (relocating.size) {
    for (const e of previous.entries
      .filter((e) => relocating.has(e.manifest.packageId))
      .sort((a, b) => b.path.length - a.path.length))
      ops.push({
        type: "move",
        from: relative(root, e.path),
        to: base + "/hold/" + e.manifest.packageId,
      });
  }
  const unlisted: { root: string; name: string; before: string | null }[] = [];
  for (const [id, p] of [...plan].sort(
    (a, b) => a[1].path.length - b[1].path.length,
  )) {
    const target = folder + "/" + p.path;
    const existing = old.get(id);
    if (!existing || relocating.has(id)) {
      ops.push({ type: "mkdir", path: dirname(target) });
      if (existing)
        ops.push({ type: "move", from: base + "/hold/" + id, to: target });
      else ops.push({ type: "mkdir", path: target });
    }
    for (const [name, bytes] of p.files) {
      let before = existing?.files.get(name);
      let unlistedBackup: string | undefined;
      if (existing && before === undefined) {
        // Package moves carry unlisted files with them. Inspect the original
        // directory while planning, before any parent or child is renamed.
        before = await unlistedFile(existing.path, name);
        unlisted.push({
          root: existing.path,
          name,
          before: before ? packageHash(before) : null,
        });
        if (before) unlistedBackup = `${base}/unlisted/${id}/${name}`;
      }
      await write(target + "/" + name, bytes, before, true, unlistedBackup);
    }
  }
  await write(cachePath, Buffer.from(snapshotJSON(snapshot)), beforeCache);
  const overlay = cachePath + ".markdown";
  if (await exists(join(root, overlay)))
    ops.push({ type: "move", from: overlay, to: base + "/previous-markdown" });
  await commit(async () => {
    await check();
    for (const entry of unlisted) {
      const now = await unlistedFile(entry.root, entry.name);
      if ((now ? packageHash(now) : null) !== entry.before)
        throw Error("文稿包已被外部修改，请重新读取。");
    }
  });
  return plan;
}
