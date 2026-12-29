import {
  documentRequest,
  documentDirectoryAvailable,
} from "./document-directory";
import {
  parseCanvasDocument,
  rasterMime,
  isHeifMime,
  RASTER_HEADER_BYTES,
  removedNoteTrees,
  replacedImages,
  type TrashItem,
  type TrashedNotes,
  CANVAS_ASSET_BYTES,
  type CanvasDocument,
  type CanvasCamera,
  type MarkdownChange,
  type NoteTitleChange,
  type CanvasAsset,
} from "@nomi/core";
export interface CanvasAssetWrite {
  asset: CanvasAsset;
  blob: Blob;
}
export interface CanvasRepository {
  externalChanges?: boolean;
  purgeTrash(id: string, deletedAt: number): Promise<string[]>;
  listTrash(): Promise<TrashItem[]>;
  readTrash(id: string): Promise<TrashedNotes>;
  backup?(document: CanvasDocument, assets: CanvasAssetWrite[]): Promise<void>;
  load(
    knownRevision?: number,
    initial?: boolean,
  ): Promise<CanvasDocument | undefined>;
  save(
    document: CanvasDocument,
    assets: CanvasAssetWrite[],
    baseRevision: number | null,
    changes?: MarkdownChange[],
    rename?: NoteTitleChange,
    before?: CanvasDocument,
  ): Promise<void>;
  asset(id: string, expectedHash?: string): Promise<Blob | undefined>;
}
const request = <T>(value: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    value.onsuccess = () => resolve(value.result);
    value.onerror = () => reject(value.error ?? Error("本机存储请求失败。"));
  });
let database: Promise<IDBDatabase> | undefined;
function openDatabase() {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("nomi.canvas.v1", 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore("documents");
      open.result.createObjectStore("assets");
    };
    open.onsuccess = () => {
      const db = open.result;
      db.onversionchange = () => {
        db.close();
        database = undefined;
      };
      resolve(db);
    };
    open.onerror = () => {
      database = undefined;
      reject(open.error ?? Error("无法打开画布存储。"));
    };
    open.onblocked = () => {
      database = undefined;
      reject(Error("请关闭其他旧版页面，再重试打开画布。"));
    };
  }));
}
const completed = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? Error("保存事务已取消。"));
    tx.onerror = () => reject(tx.error ?? Error("本机空间不足或无法写入。"));
  });
// Only the desktop host can supply a verified digest. The resulting Blob
// is immutable. Imported files and IndexedDB originals still need a full check.
const verifiedOriginals = new WeakMap<Blob, string>();
export async function canvasAssetDigest(blob: Blob) {
  if (blob.size > CANVAS_ASSET_BYTES) throw Error("单个附件最多 20 MiB。");
  const verified = verifiedOriginals.get(blob);
  if (verified) return verified;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    await blob.arrayBuffer(),
  );
  return Array.from(new Uint8Array(digest), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}
export async function canvasImageMime(blob: Blob): Promise<string | undefined> {
  const header = await blob.slice(0, RASTER_HEADER_BYTES).arrayBuffer();
  const mime = rasterMime(new Uint8Array(header), blob.size);
  if (isHeifMime(mime) && !globalThis.window?.nomiPreview?.heic) return;
  return mime;
}

export async function heicPreviewBlob(blob: Blob, mode?: "compress") {
  const decode = globalThis.window?.nomiPreview?.heic;
  if (!decode || blob.size > CANVAS_ASSET_BYTES) return;
  const data = await decode(await blob.arrayBuffer(), mode);
  if (!data) return;
  const mime = rasterMime(data);
  if (mime === "image/png" || (!mode && mime === "image/jpeg"))
    return new Blob([new Uint8Array(data)], { type: mime });
}
/** Atomic metadata + originals; local profile scope is not a server access grant. */
export function createIndexedDBCanvasRepository(
  profile: string,
  documentId = "document.home",
): CanvasRepository {
  const docKey = JSON.stringify([profile, documentId]);
  const assetKey = (id: string) => JSON.stringify([profile, documentId, id]);
  return {
    async listTrash() {
      const db = await openDatabase();
      const prefix = ["trash-info", profile, documentId];
      return request(
        db
          .transaction("documents")
          .objectStore("documents")
          .getAll(IDBKeyRange.bound(prefix, [...prefix, []])),
      );
    },
    async purgeTrash(id, deletedAt) {
      const db = await openDatabase();
      const tx = db.transaction("documents", "readwrite");
      const store = tx.objectStore("documents");
      const key = ["trash-data", profile, documentId, id];
      const entry: TrashedNotes | undefined = await request(store.get(key));
      if (!entry || entry.deletedAt !== deletedAt)
        throw Error("回收站条目已变更，请重新选择。");
      store.delete(key);
      store.delete(["trash-info", profile, documentId, id]);
      await completed(tx);
      return entry.notes.map((note) => note.id);
    },
    async readTrash(id) {
      const db = await openDatabase();
      const entry = await request(
        db
          .transaction("documents")
          .objectStore("documents")
          .get(["trash-data", profile, documentId, id]),
      );
      if (!entry) throw Error("文稿不在回收站中。");
      return entry;
    },
    async load() {
      const db = await openDatabase();
      const value = await request(
        db
          .transaction("documents", "readonly")
          .objectStore("documents")
          .get(docKey),
      );
      if (value === undefined) return;
      const doc = parseCanvasDocument(value);
      if (doc.id !== documentId) throw Error("文档标识与存储位置不一致。");
      return doc;
    },
    async save(input, assets, baseRevision) {
      const document = parseCanvasDocument(input);
      if (document.id !== documentId) throw Error("不能改写其他文档。");
      for (const item of assets) {
        if (
          item.blob.size !== item.asset.bytes ||
          (await canvasAssetDigest(item.blob)) !== item.asset.sha256
        )
          throw Error("附件原件与摘要不一致。");
      }
      const db = await openDatabase();
      const tx = db.transaction(["documents", "assets"], "readwrite");
      const done = completed(tx);
      void done.catch(() => {});
      try {
        const documents = tx.objectStore("documents"),
          store = tx.objectStore("assets");
        const existing = (await request(documents.get(docKey))) as
          CanvasDocument | undefined;
        if ((existing?.revision ?? null) !== baseRevision)
          throw Error("另一处修改已保存。请先保留本地 DSL，再重新读取文档。");
        if (existing && document.revision <= existing.revision)
          throw Error("不能用旧版本覆盖文档。");
        for (const meta of document.assets) {
          const incoming = assets.find((a) => a.asset.id === meta.id);
          const saved = (await request(store.get(assetKey(meta.id)))) as
            { blob: Blob; sha256: string; mime: string } | undefined;
          if (
            saved &&
            (saved.sha256 !== meta.sha256 ||
              saved.blob.size !== meta.bytes ||
              saved.mime !== meta.mime)
          )
            throw Error("附件原件不可覆盖，请创建新的附件。");
          if (incoming) {
            if (
              incoming.asset.sha256 !== meta.sha256 ||
              incoming.blob.size !== meta.bytes ||
              incoming.asset.mime !== meta.mime
            )
              throw Error("附件声明不一致。");
            store.put(
              { blob: incoming.blob, sha256: meta.sha256, mime: meta.mime },
              assetKey(meta.id),
            );
          } else if (!saved)
            throw Error("缺少附件原件，请先将文件添加到画布。");
        }
        if (existing) {
          const oldIds = new Set(existing.notes.map((n) => n.id));
          for (const note of document.notes) {
            if (!oldIds.has(note.id)) {
              documents.delete(["trash-info", profile, documentId, note.id]);
              documents.delete(["trash-data", profile, documentId, note.id]);
            }
          }
          for (const entry of removedNoteTrees(existing, document)) {
            const { id, title, deletedAt, count } = entry;
            documents.put(entry, ["trash-data", profile, documentId, id]);
            documents.put({ id, title, deletedAt, count }, [
              "trash-info",
              profile,
              documentId,
              id,
            ]);
          }
        }
        if (existing) {
          const retired = replacedImages(existing, document);
          if (retired.length) {
            const prefix = ["trash-data", profile, documentId];
            const trash = (await request(
              documents.getAll(IDBKeyRange.bound(prefix, [...prefix, []])),
            )) as TrashedNotes[];
            for (const asset of retired)
              if (
                !trash.some((entry) =>
                  entry.assets.some((a) => a.id === asset.id),
                )
              )
                store.delete(assetKey(asset.id));
          }
        }
        documents.put(document, docKey);
        await done;
      } catch (error) {
        try {
          tx.abort();
        } catch {
          /* Already completed / aborted. */
        }
        await done.catch(() => {});
        throw error;
      }
    },
    async asset(id) {
      const db = await openDatabase();
      const saved = (await request(
        db
          .transaction("assets", "readonly")
          .objectStore("assets")
          .get(assetKey(id)),
      )) as { blob: Blob } | undefined;
      return saved?.blob;
    },
  };
}
const cameraKey = (profile: string, doc: string) =>
  `nomi.canvas.camera.v1:${JSON.stringify([profile, doc])}`;
export function readCanvasCamera(
  profile: string,
  doc: string,
): CanvasCamera | undefined {
  try {
    const c = JSON.parse(
      localStorage.getItem(cameraKey(profile, doc)) ?? "null",
    );
    if (
      c &&
      Number.isFinite(c.x) &&
      Math.abs(c.x) <= 1e7 &&
      Number.isFinite(c.y) &&
      Math.abs(c.y) <= 1e7 &&
      Number.isFinite(c.zoom) &&
      c.zoom >= 0.2 &&
      c.zoom <= 2.5
    )
      return { x: c.x, y: c.y, zoom: c.zoom };
  } catch {
    /* Optional device view, never replace document content. */
  }
}
export function writeCanvasCamera(
  profile: string,
  doc: string,
  camera: CanvasCamera,
) {
  try {
    localStorage.setItem(cameraKey(profile, doc), JSON.stringify(camera));
    return true;
  } catch {
    return false;
  }
}

/** Desktop owns durable files; IndexedDB is a preserved migration source only. */
export function createCanvasRepository(
  profile: string,
  documentId = "document.home",
): CanvasRepository {
  const legacy = createIndexedDBCanvasRepository(profile, documentId);
  if (!documentDirectoryAvailable()) return legacy;
  const scope = { profile, documentId };
  return {
    externalChanges: true,
    purgeTrash: (id, deletedAt) =>
      documentRequest("purge-trash", { ...scope, id, deletedAt }),
    listTrash: () => documentRequest("list-trash", scope),
    readTrash: (id) => documentRequest("read-trash", { ...scope, id }),
    async backup(document, assets) {
      await documentRequest("backup", {
        ...scope,
        document,
        baseRevision: null,
        assets: await Promise.all(
          assets.map(async ({ asset, blob }) => ({
            asset,
            bytes: new Uint8Array(await blob.arrayBuffer()),
          })),
        ),
      });
    },
    async load(knownRevision, initial) {
      const saved = await documentRequest<CanvasDocument | undefined>("load", {
        ...scope,
        knownRevision,
        initial,
      });
      if (saved) return parseCanvasDocument(saved);
      if (knownRevision !== undefined) return;
      const previous = await legacy.load();
      if (!previous) return;
      const assets = await Promise.all(
        previous.assets.map(async (asset) => {
          const blob = await legacy.asset(asset.id);
          if (!blob) throw Error("迁移失败：缺少附件原件，原数据已保留。");
          return { asset, bytes: new Uint8Array(await blob.arrayBuffer()) };
        }),
      );
      try {
        await documentRequest("save", {
          ...scope,
          document: previous,
          assets,
          baseRevision: null,
        });
      } catch (error) {
        // A concurrent mount may have completed the same migration first.
        const winner = await documentRequest<CanvasDocument | undefined>(
          "load",
          scope,
        );
        if (winner) return parseCanvasDocument(winner);
        throw error;
      }
      return previous;
    },
    async save(document, assets, baseRevision, changes, rename, before) {
      if (
        (rename || changes?.length) &&
        baseRevision !== null &&
        !assets.length
      ) {
        await documentRequest(rename ? "save-title" : "save-markdown", {
          ...scope,
          baseRevision,
          revision: document.revision,
          changes: changes ?? [],
          rename,
        });
        return;
      }
      if (before && before.revision === baseRevision && !assets.length) {
        await documentRequest("save-content", {
          ...scope,
          baseRevision,
          revision: document.revision,
          content: {
            blocks: document.blocks.filter((b, i) => b !== before.blocks[i]),
            notes: document.notes.filter((n, i) => n !== before.notes[i]),
            connectors: document.board.connectors?.filter(
              (c, i) => c !== before.board.connectors?.[i],
            ),
          },
        });
        return;
      }
      await documentRequest("save", {
        ...scope,
        document,
        baseRevision,
        assets: await Promise.all(
          assets.map(async ({ asset, blob }) => ({
            asset,
            bytes: new Uint8Array(await blob.arrayBuffer()),
          })),
        ),
      });
    },
    async asset(id, expectedHash) {
      const result = await documentRequest<
        | { bytes: Uint8Array<ArrayBuffer>; mime: string; sha256?: string }
        | undefined
      >("asset", { ...scope, id, expectedHash });
      if (!result) return;
      const blob = new Blob([result.bytes], { type: result.mime });
      if (result.sha256) verifiedOriginals.set(blob, result.sha256);
      return blob;
    },
  };
}
