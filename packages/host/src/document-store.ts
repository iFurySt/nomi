import type { DesktopDiagnostics } from "./desktop-diagnostics";
import { retiringImages, releaseImages } from "./image-retirement";
import { equalJSON } from "../../core/src/sync/protocol";
import {
  type PackageTree,
  readPackageTree,
  packageTreeMatches,
  packageHash,
  packageFile,
} from "./nomi-package";
import {
  commitPackages,
  recoverPackages,
  purgeTrashReceipt,
} from "./package-transaction";
import {
  treeFolder,
  scanTree,
  readTreeDocument,
  recoverTree,
  copySafe,
} from "./note-directory-tree";
import {
  atomicFile,
  directory,
  regularFile,
  snapshotJSON,
} from "./document-files";
import {
  MarkdownCheckpoint,
  readMarkdownCheckpoint,
} from "./markdown-checkpoint";
import { DocumentObserver } from "./document-observer";
import { createHash, randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rm,
} from "node:fs/promises";
import { join, dirname, resolve, relative, sep } from "node:path";
import {
  parseCanvasDocument,
  validateOwnedCanvasDocument,
  CANVAS_ASSET_BYTES,
  type CanvasDocument,
  type CanvasAsset,
} from "../../core/src/canvas/index";
import type {
  DocumentDirectoryStatus,
  DocumentMarkdownSave,
  DocumentTitleSave,
  DocumentContentSave,
  DocumentStorageSave,
} from "../../core/src/document-storage";

const digest = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");
const missing = (error: unknown) =>
  (error as NodeJS.ErrnoException).code === "ENOENT";
const hash = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
interface Snapshot {
  format: "nomi-library-document/1";
  profile: string;
  document: CanvasDocument;
  originals: Record<string, CanvasAsset>;
  treeVersion?: 1;
  packageVersion?: 1;
}
interface AssetReadBatch {
  profile: string;
  documentId: string;
  index?: { root: string; originals?: Snapshot["originals"] };
}
/** One serialized owner, immutable originals, atomic DSL snapshot as commit point. */
export class DocumentStore {
  private tail: Promise<unknown> = Promise.resolve();
  private root?: string;
  private assetBatch?: AssetReadBatch;
  private previewIndex?: { key: string; assets: Map<string, CanvasAsset> };
  private previewReaders = 0;
  private readonly previewWaiting: (() => void)[] = [];
  private markdown?: MarkdownCheckpoint;
  private observed?: DocumentObserver;
  private readonly background = new AbortController();
  private readonly previews = new Set<Promise<unknown>>();

  // Once the windows have confirmed their saves, reject new work and cancel
  // only speculative reads. The serial tail still owns all admitted writes.
  async dispose() {
    this.background.abort();
    this.observed?.close();
    this.observed = undefined;
    await Promise.allSettled([this.tail, ...this.previews]);
  }
  constructor(
    private configFile: string,
    readonly defaultPath: string,
    private diagnostics?: Pick<DesktopDiagnostics, "trace">,
  ) {}
  private serial<T>(run: () => Promise<T>): Promise<T> {
    if (this.background.signal.aborted)
      return Promise.reject(this.background.signal.reason);
    // A save, relocation or any other interleaved operation ends a read batch.
    this.assetBatch = undefined;
    const result = this.tail.then(run);
    this.tail = result.catch(() => {});
    return result;
  }
  private async initialize() {
    if (!this.root) {
      try {
        const config = JSON.parse(await readFile(this.configFile, "utf8"));
        if (
          config.version !== 1 ||
          typeof config.path !== "string" ||
          !config.path
        )
          throw Error("文稿目录配置损坏。");
        this.root = config.path;
      } catch (error) {
        if (!missing(error)) throw error;
        const root = resolve(this.defaultPath);
        await mkdir(root, { recursive: true });
        await directory(root);
        const entries = await readdir(root);
        if (!entries.includes(".nomi-library.json")) {
          if (entries.some((name) => name !== ".DS_Store"))
            throw Error("默认文稿目录已有其他文件，请先整理该目录。");
          await mkdir(join(root, "workspaces"));
          await mkdir(join(root, "assets"));
          await atomicFile(
            join(root, ".nomi-library.json"),
            JSON.stringify({ version: 1 }),
          );
        }
        await this.checkRoot(root);
        await this.configure(root);
        this.root = root;
      }
    }
    const root = this.root!;
    await this.checkRoot(root);
    return root;
  }
  private async checkRoot(root: string) {
    await directory(root);
    const marker = JSON.parse(
      (await regularFile(join(root, ".nomi-library.json"), 1024)).toString(),
    );
    if (marker.version !== 1) throw Error("不支持的文稿目录版本。");
    await directory(join(root, "workspaces"));
    await directory(join(root, "assets"));
  }
  private async configure(path: string) {
    await mkdir(dirname(this.configFile), { recursive: true });
    await atomicFile(
      this.configFile,
      JSON.stringify({ version: 1, path }, null, 2),
    );
  }
  private key(profile: string, documentId: string) {
    if (
      typeof profile !== "string" ||
      !profile ||
      profile.length > 256 ||
      typeof documentId !== "string" ||
      !documentId ||
      documentId.length > 256
    )
      throw Error("文稿身份无效。");
    return digest(JSON.stringify([profile, documentId])) + ".nomi.json";
  }
  private async snapshot(
    root: string,
    profile: string,
    documentId: string,
  ): Promise<Snapshot | undefined> {
    await recoverPackages(root, this.key(profile, documentId));
    await recoverTree(root, this.key(profile, documentId));
    let bytes: Buffer;
    try {
      bytes = await regularFile(
        join(root, "workspaces", this.key(profile, documentId)),
        32 * 1024 * 1024,
      );
    } catch (error) {
      if (missing(error)) return;
      throw error;
    }
    const value = JSON.parse(bytes.toString()) as Snapshot;
    if (
      value.format !== "nomi-library-document/1" ||
      value.profile !== profile ||
      !value.originals ||
      typeof value.originals !== "object" ||
      Array.isArray(value.originals)
    )
      throw Error("文稿文件格式无效。");
    if (value.treeVersion !== undefined && value.treeVersion !== 1)
      throw Error("文稿目录格式版本无效。");
    if (value.packageVersion !== undefined && value.packageVersion !== 1)
      throw Error("不支持此文件包版本。");
    value.document = validateOwnedCanvasDocument(
      await readMarkdownCheckpoint(
        root,
        this.key(profile, documentId),
        value.document,
      ),
    );
    if (value.document.id !== documentId) throw Error("文稿标识与文件不一致。");
    for (const [id, meta] of Object.entries(value.originals)) {
      if (
        !meta ||
        meta.id !== id ||
        !hash(meta.sha256) ||
        !Number.isInteger(meta.bytes) ||
        meta.bytes < 0 ||
        meta.bytes > CANVAS_ASSET_BYTES ||
        typeof meta.mime !== "string"
      )
        throw Error("附件索引无效。");
    }
    for (const meta of value.document.assets) {
      const saved = value.originals[meta.id];
      if (
        !saved ||
        saved.sha256 !== meta.sha256 ||
        saved.bytes !== meta.bytes ||
        saved.mime !== meta.mime
      )
        throw Error("附件索引与文稿不一致。");
    }
    return value;
  }
  status(): Promise<DocumentDirectoryStatus> {
    return this.serial(async () => ({
      path: await this.initialize(),
      defaultPath: this.defaultPath,
    }));
  }
  private async current(
    root: string,
    profile: string,
    documentId: string,
    verified?: (tree: PackageTree) => void,
    signal?: AbortSignal,
  ) {
    let saved = await this.snapshot(root, profile, documentId);
    if (!saved) {
      const path = join(root, treeFolder(profile, documentId));
      try {
        await directory(path);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
        throw e;
      }
      const tree = await readPackageTree(path, undefined, signal);
      signal?.throwIfAborted();
      if (tree.document.id !== documentId)
        throw Error("文稿包工作区身份不一致。");
      saved = {
        format: "nomi-library-document/1",
        profile,
        document: await readMarkdownCheckpoint(
          root,
          this.key(profile, documentId),
          tree.document,
          true,
        ),
        originals: Object.fromEntries(
          tree.document.assets.map((a) => [a.id, a]),
        ),
        packageVersion: 1,
      };
      for (const a of tree.document.assets)
        await atomicFile(
          join(root, "assets", a.sha256),
          tree.originals.get(a.id)!,
        );
      await atomicFile(
        join(root, "workspaces", this.key(profile, documentId)),
        snapshotJSON(saved),
      );
      saved.document = await readMarkdownCheckpoint(
        root,
        this.key(profile, documentId),
        saved.document,
      );
    }
    const folder = treeFolder(profile, documentId),
      key = this.key(profile, documentId);
    if (!saved.packageVersion) {
      if (saved.treeVersion) {
        const scan = await scanTree(join(root, folder));
        saved.document = readTreeDocument(saved.document, scan);
      }
      const originals = await this.originalBytes(root, saved.document);
      saved.packageVersion = 1;
      const plan = await commitPackages(
        root,
        folder,
        key,
        saved,
        saved.document,
        undefined,
        originals,
        async () => {},
      );
      await this.indexPlan(root, folder, key, structuredClone(saved.document), plan);
      return saved;
    }
    const tree = await readPackageTree(join(root, folder), undefined, signal);
    signal?.throwIfAborted();
    const external = tree.document;
    if (
      !equalJSON({ ...external, revision: 0 }, { ...saved.document, revision: 0 })
    ) {
      const history = join(root, ".nomi-history");
      await mkdir(history, { recursive: true });
      await directory(history);
      await atomicFile(
        join(history, `external-${randomUUID()}-${key}`),
        snapshotJSON(saved),
      );
      for (const asset of external.assets) {
        const old = saved.originals[asset.id];
        if (
          old &&
          (old.sha256 !== asset.sha256 ||
            old.bytes !== asset.bytes ||
            old.mime !== asset.mime)
        )
          throw Error("附件原件不可覆盖，请创建新的附件身份。");
        await atomicFile(
          join(root, "assets", asset.sha256),
          tree.originals.get(asset.id)!,
        );
        saved.originals[asset.id] = asset;
      }
      saved.document = {
        ...external,
        id: documentId,
        revision: saved.document.revision + 1,
      };
      const plan = await commitPackages(
        root,
        folder,
        key,
        saved,
        saved.document,
        tree,
        tree.originals,
        async () => {
          if (!(await packageTreeMatches(join(root, folder), tree)))
            throw Error("文稿包仍在修改，请稍后重试。");
        },
      );
      await this.indexPlan(root, folder, key, structuredClone(saved.document), plan);
    } else if (verified) {
      // saveFull needs the checked tree only. Its successful commit installs
      // a fresh checkpoint. Never expose an obsolete one if the write fails.
      this.markdown = undefined;
      verified(tree);
    } else {
      this.markdown = await MarkdownCheckpoint.create(
        root,
        key,
        structuredClone(saved.document),
        tree.entries.map((e) => ({
          path: relative(root, e.path),
          files: e.files,
          manifest: e.manifest,
        })),
      );
    }
    return saved;
  }
  private async indexPlan(
    root: string,
    folder: string,
    key: string,
    document: CanvasDocument,
    plan: Awaited<ReturnType<typeof commitPackages>>,
  ) {
    this.markdown = await MarkdownCheckpoint.create(
      root,
      key,
      document,
      Array.from(plan.values(), (p) => ({
        path: join(folder, p.path),
        files: p.files,
      })),
    );
  }
  private async originalBytes(root: string, document: CanvasDocument) {
    const originals = new Map<string, Buffer>();
    for (const asset of document.assets) {
      const bytes = await regularFile(
        join(root, "assets", asset.sha256),
        CANVAS_ASSET_BYTES,
      );
      if (bytes.length !== asset.bytes || packageHash(bytes) !== asset.sha256)
        throw Error("附件缺失或损坏。");
      originals.set(asset.id, bytes);
    }
    return originals;
  }
  // Only for the renderer's first paint. A checkpoint includes committed
  // Markdown deltas but may predate edits made outside Nomi. Never use it
  // as sync input, a write baseline or a substitute for package verification.
  openDocument(profile: string, documentId: string) {
    return this.serial(async () => {
      const root = await this.initialize();
      const saved = await this.snapshot(root, profile, documentId);
      if (saved?.packageVersion !== 1) return;
      const key = this.key(profile, documentId);
      this.indexPreviews(key, saved.document);
      // A reopened window must reconcile the packages even if an earlier
      // window observed this revision. An immediate edit must do so too.
      this.markdown = undefined;
      this.observed?.invalidate();
      return saved.document;
    });
  }
  verifiedToken(profile: string, documentId: string) {
    if (this.observed?.key === this.key(profile, documentId))
      return this.observed.verifiedToken;
  }
  load(
    profile: string,
    documentId: string,
    knownRevision?: number,
    reuseVerifiedDocument = false,
  ) {
    return this.serial(async () => {
      const signal = this.background.signal;
      signal.throwIfAborted();
      const key = this.key(profile, documentId);
      const reusable = knownRevision !== undefined || reuseVerifiedDocument;
      const root = this.root ?? (await this.initialize());
      const stat = await lstat(root, { bigint: true });
      const identity = stat.dev + ":" + stat.ino;
      signal.throwIfAborted();
      if (
        this.observed &&
        (this.observed.root !== root ||
          this.observed.key !== key ||
          this.observed.identity !== identity)
      ) {
        this.observed.close();
        this.observed = undefined;
        this.markdown = undefined;
      }
      if (reusable && this.observed?.verifiedToken && this.observed.cached) {
        const cached = this.observed.cached;
        return cached.revision === knownRevision
          ? undefined
          : structuredClone(cached);
      }
      await this.checkRoot(root);
      signal.throwIfAborted();
      // Subscribe before walking the tree. A notification during a scan
      // prevents publishing that scan as an idle snapshot.
      if (!this.observed && reusable)
        this.observed = new DocumentObserver(
          root,
          key,
          treeFolder(profile, documentId),
          identity,
        );
      const observed = this.observed;
      const version = await observed?.version(signal);
      if (
        reusable &&
        observed &&
        version !== undefined &&
        (await observed.unchanged(version, signal)) &&
        observed.cached
      ) {
        return knownRevision === observed.cached.revision
          ? undefined
          : structuredClone(observed.cached);
      }
      observed?.invalidate();
      signal.throwIfAborted();
      const verify = () =>
        this.current(root, profile, documentId, undefined, signal);
      const doc = (
        await (this.diagnostics
          ? this.diagnostics.trace("library.verify", verify)
          : verify())
      )?.document;
      this.indexPreviews(key, doc);
      if (
        doc &&
        observed &&
        version !== undefined &&
        version === (await observed.version(signal))
      )
        observed.remember(doc, version);
      return doc?.revision === knownRevision ? undefined : doc;
    });
  }
  saveMarkdown(input: DocumentMarkdownSave | DocumentTitleSave | DocumentContentSave) {
    return this.serial(async () => {
      const root = await this.initialize(),
        key = this.key(input.profile, input.documentId);
      await recoverPackages(root, key);
      if (this.markdown?.key !== key || this.markdown.root !== root)
        await this.current(root, input.profile, input.documentId);
      const checkpoint = this.markdown;
      if (!checkpoint || checkpoint.key !== key || checkpoint.root !== root)
        throw Error("请重新读取文稿。");
      try {
        if ("content" in input) {
          const document = checkpoint.editedDocument(input);
          await this.saveFull({ ...input, document, assets: [] });
          return document;
        }
        const normalized =
          "rename" in input && input.rename !== undefined
            ? checkpoint.renamedDocument(input)
            : checkpoint.normalizedDocument(input);
        if (normalized) {
          await this.saveFull({ ...input, document: normalized, assets: [] });
          return normalized;
        }
        const { document, written } = await checkpoint.save(input);
        const observed = this.observed;
        if (
          observed?.cached &&
          observed.root === root &&
          observed.key === key
        ) {
          for (const [path, hash] of written) observed.written.set(path, hash);
          observed.remember(document);
        }
        return document;
      } catch (e) {
        this.markdown = undefined;
        this.observed?.invalidate();
        throw e;
      }
    });
  }
  save(input: DocumentStorageSave) {
    return this.serial(() => this.saveFull(input));
  }
  private async saveFull(input: DocumentStorageSave) {
    this.observed?.invalidate();
    const root = await this.initialize();
    const key = this.key(input.profile, input.documentId);
    const document = parseCanvasDocument(input.document);
    if (document.id !== input.documentId || !Array.isArray(input.assets))
      throw Error("文稿保存请求无效。");
    let tree: PackageTree | undefined;
    const previous = await this.current(
      root,
      input.profile,
      input.documentId,
      (verified) => {
        tree = verified;
      },
    );
    if ((previous?.document.revision ?? null) !== input.baseRevision)
      throw Error("另一处修改已保存，请重新读取文稿。");
    if (previous && document.revision <= previous.document.revision)
      throw Error("不能用旧版本覆盖文稿。");
    const originals = Object.assign(
      Object.create(null) as Record<string, CanvasAsset>,
      previous?.originals,
    );
    for (const meta of document.assets) {
      const old = originals[meta.id];
      if (
        old &&
        (old.sha256 !== meta.sha256 ||
          old.mime !== meta.mime ||
          old.bytes !== meta.bytes)
      )
        throw Error("附件原件不可覆盖。");
      const incoming = input.assets.find((item) => item.asset?.id === meta.id);
      const path = join(root, "assets", meta.sha256);
      if (incoming) {
        if (
          !(incoming.bytes instanceof Uint8Array) ||
          incoming.bytes.byteLength !== meta.bytes ||
          digest(incoming.bytes) !== meta.sha256 ||
          incoming.asset.sha256 !== meta.sha256 ||
          incoming.asset.mime !== meta.mime
        )
          throw Error("附件原件与声明不一致。");
        await atomicFile(path, incoming.bytes);
      }
      originals[meta.id] = meta;
    }
    const retired = previous
      ? await retiringImages(root, key, previous.document, document)
      : [];
    for (const a of retired) delete originals[a.id];
    const snapshot: Snapshot = {
      format: "nomi-library-document/1",
      profile: input.profile,
      document,
      originals,
      packageVersion: 1,
    };
    const folder = treeFolder(input.profile, input.documentId);
    if (previous && !tree) tree = await readPackageTree(join(root, folder));
    // Validate each original once before planning. The final tree check below
    // still catches external changes made during staging.
    const bytes = await this.originalBytes(root, document);
    const plan = await commitPackages(
      root,
      folder,
      key,
      snapshot,
      document,
      tree,
      bytes,
      async () => {
        if (tree && !(await packageTreeMatches(join(root, folder), tree)))
          throw Error("文稿包已被外部修改，请重新读取。");
      },
    );
    if (tree && retired.length)
      await releaseImages(
        root,
        folder,
        key,
        retired,
        originals,
        tree,
        plan,
      ).catch(() => {});
    // parseCanvasDocument detached this validated copy from the caller.
    // Unlike current(), this path never returns it to mutable consumers.
    await this.indexPlan(root, folder, key, document, plan);
    this.indexPreviews(key, document);
  }
  purgeTrash(
    profile: string,
    documentId: string,
    id: string,
    deletedAt: number,
  ) {
    return this.serial(async () =>
      purgeTrashReceipt(
        await this.initialize(),
        this.key(profile, documentId),
        id,
        deletedAt,
      ),
    );
  }
  trash(profile: string, documentId: string, noteId?: string) {
    return this.serial(async () => {
      const root = await this.initialize();
      const key = this.key(profile, documentId);
      await recoverPackages(root, key);
      const folder = "workspaces/" + key + ".trash";
      if (noteId !== undefined) {
        const bytes = await packageFile(
          root,
          folder + "/" + digest(noteId) + "/entry.json",
          32 * 1024 * 1024,
        );
        return JSON.parse(bytes.toString());
      }
      try {
        return JSON.parse(
          (
            await packageFile(root, folder + "/index.json", 32 * 1024 * 1024)
          ).toString(),
        );
      } catch (error) {
        if (missing(error)) return [];
        throw error;
      }
    });
  }
  backup(input: DocumentStorageSave) {
    return this.serial(async () => {
      const root = await this.initialize();
      this.key(input.profile, input.documentId);
      const document = parseCanvasDocument(input.document);
      if (document.id !== input.documentId || !Array.isArray(input.assets))
        throw Error("草稿备份请求无效。");
      for (const meta of document.assets) {
        const incoming = input.assets.find((a) => a.asset?.id === meta.id);
        if (incoming) {
          if (
            !(incoming.bytes instanceof Uint8Array) ||
            incoming.bytes.length !== meta.bytes ||
            digest(incoming.bytes) !== meta.sha256
          )
            throw Error("草稿附件无效。");
          await atomicFile(join(root, "assets", meta.sha256), incoming.bytes);
        } else {
          const bytes = await regularFile(
            join(root, "assets", meta.sha256),
            CANVAS_ASSET_BYTES,
          );
          if (digest(bytes) !== meta.sha256 || bytes.length !== meta.bytes)
            throw Error("草稿附件缺失或损坏。");
        }
      }
      const history = join(root, ".nomi-history");
      await mkdir(history, { recursive: true });
      await directory(history);
      await atomicFile(
        join(history, `draft-${randomUUID()}.nomi.json`),
        JSON.stringify({ profile: input.profile, document }, null, 2),
      );
    });
  }
  /** The sync engine already holds verified metadata. Read the original by digest
   * without reparsing the entire workspace index for each attachment. */
  syncOriginal(library: string, asset: CanvasAsset, incoming?: Uint8Array) {
    return this.serial(async () => {
      const root = await this.initialize();
      if (root !== library || !hash(asset.sha256))
        throw Error("同步原件与资料库不匹配。");
      const path = join(root, "assets", asset.sha256);
      let bytes = incoming;
      if (!bytes) {
        try {
          bytes = await regularFile(path, CANVAS_ASSET_BYTES);
        } catch (error) {
          if (missing(error)) return;
          throw error;
        }
      }
      if (
        bytes.length > CANVAS_ASSET_BYTES ||
        bytes.length !== asset.bytes ||
        digest(bytes) !== asset.sha256
      )
        throw Error("附件原件与声明不一致。");
      if (incoming) await atomicFile(path, incoming);
      return bytes;
    });
  }
  private indexPreviews(key: string, doc?: CanvasDocument) {
    // Copy metadata only. Callers may edit the document returned by load().
    this.previewIndex = doc
      ? {
          key,
          assets: new Map(doc.assets.map((asset) => [asset.id, { ...asset }])),
        }
      : undefined;
  }

  private async readOriginal(root: string, meta: CanvasAsset) {
    const bytes = await regularFile(
      join(root, "assets", meta.sha256),
      CANVAS_ASSET_BYTES,
    );
    if (bytes.length !== meta.bytes || digest(bytes) !== meta.sha256)
      throw Error("附件原件已损坏。");
    return {
      bytes: new Uint8Array(bytes),
      mime: meta.mime,
      sha256: meta.sha256,
    };
  }

  private async readPreview(root: string, meta: CanvasAsset) {
    // Immutable, digest-addressed originals need no write lock. Limit disk
    // concurrency independently so long notes cannot flood the file pool.
    if (this.previewReaders >= 4)
      await new Promise<void>((resolve) => this.previewWaiting.push(resolve));
    else this.previewReaders++;
    try {
      this.background.signal.throwIfAborted();
      await this.checkRoot(root);
      const result = await this.readOriginal(root, meta);
      if (root !== this.root) throw Error("文稿目录已更换。");
      return result;
    } finally {
      const next = this.previewWaiting.shift();
      if (next) next();
      else this.previewReaders--;
    }
  }

  asset(
    profile: string,
    documentId: string,
    id: string,
    expectedHash?: string,
  ) {
    if (this.background.signal.aborted)
      return Promise.reject(this.background.signal.reason);
    const index = this.previewIndex;
    if (
      expectedHash &&
      this.root &&
      index &&
      index.key === this.key(profile, documentId)
    ) {
      const meta = index.assets.get(id);
      if (meta && meta.sha256 === expectedHash) {
        const read = this.readPreview(this.root, meta);
        this.previews.add(read);
        return read.finally(() => this.previews.delete(read));
      }
    }
    // A page can request many images at once. Share only the index of a
    // contiguous burst, never the bytes or a snapshot across writes.
    const batch: AssetReadBatch =
      this.assetBatch &&
      this.assetBatch.profile === profile &&
      this.assetBatch.documentId === documentId
        ? this.assetBatch
        : { profile, documentId };
    const result = this.serial(async () => {
      if (!batch.index) {
        const root = await this.initialize();
        const saved = await this.snapshot(root, profile, documentId);
        batch.index = { root, originals: saved?.originals };
      }
      const { root, originals } = batch.index;
      if (!originals || !Object.hasOwn(originals, id)) return;
      const meta = originals[id];
      if (expectedHash !== undefined && meta.sha256 !== expectedHash)
        throw Error("附件原件与声明不一致。");
      return this.readOriginal(root, meta);
    });
    this.assetBatch = batch;
    return result.finally(() => {
      if (this.assetBatch === batch) this.assetBatch = undefined;
    });
  }
  locatePackage(path: string) {
    return this.serial(async () => {
      const root = await this.initialize();
      const target = await realpath(path);
      for (const file of await readdir(join(root, "workspaces"))) {
        if (!/^[a-f0-9]{64}\.nomi\.json$/.test(file)) continue;
        const saved = JSON.parse(
          (
            await regularFile(join(root, "workspaces", file), 32 * 1024 * 1024)
          ).toString(),
        ) as Snapshot;
        const doc = await this.current(root, saved.profile, saved.document.id);
        if (!doc) continue;
        const tree = await readPackageTree(
          join(root, treeFolder(saved.profile, saved.document.id)),
        );
        const entry = tree.entries.find((e) => resolve(e.path) === target);
        if (entry)
          return {
            profile: saved.profile,
            documentId: saved.document.id,
            noteId:
              entry.manifest.kind === "note"
                ? entry.manifest.packageId
                : undefined,
          };
      }
    });
  }
  notePath(profile: string, documentId: string, id: string, children = false) {
    return this.serial(async () => {
      const root = await this.initialize();
      await this.current(root, profile, documentId);
      const tree = await readPackageTree(
        join(root, treeFolder(profile, documentId)),
      );
      const entry = tree.entries.find((e) => e.manifest.packageId === id);
      if (!entry) throw Error("文稿不存在。");
      if (!children) return entry.path;
      const path = join(entry.path, "children");
      await mkdir(path, { recursive: true });
      await directory(path);
      return path;
    });
  }
  /** Explicit import, never silently edits an external original or duplicates its identity. */
  async importPackage(
    path: string,
    profile = "local-device",
    documentId = "document.home",
  ) {
    const tree = await this.serial(() =>
      readPackageTree(dirname(path), path, this.background.signal),
    );
    const { createCanvasDocument } =
      await import("../../core/src/canvas/index");
    const existing = await this.load(profile, documentId);
    const current = existing ?? createCanvasDocument();
    const source = tree.document;
    const ids = new Map<string, string>();
    const fresh = (id: string) => {
      if (!ids.has(id))
        ids.set(id, "import_" + randomUUID().replaceAll("-", ""));
      return ids.get(id)!;
    };
    for (const a of [
      ...source.notes,
      ...source.blocks,
      ...source.assets,
      ...source.board.placements,
      ...(source.board.connectors ?? []),
    ])
      fresh(a.id);
    const notes = source.notes.map((n) => ({
      ...n,
      id: fresh(n.id),
      blocks: n.blocks.map(fresh),
      ...(n.icon?.type === "image"
        ? { icon: { ...n.icon, asset: fresh(n.icon.asset) } }
        : {}),
      ...(n.parentId ? { parentId: fresh(n.parentId) } : {}),
    }));
    const { remapCanvasAssets } = await import("../../core/src/canvas/index");
    const blocks = source.blocks.map((b) => ({
      ...remapCanvasAssets(b, fresh),
      ...("imageListItem" in b && b.imageListItem
        ? { imageListItem: { ...b.imageListItem, block: fresh(b.imageListItem.block) } }
        : {}),
      id: fresh(b.id),
      ...(b.type === "note-reference" &&
      b.documentId === source.id &&
      source.notes.some((n) => n.id === b.noteId)
        ? { noteId: fresh(b.noteId), documentId: current.id }
        : {}),
      ...("asset" in b ? { asset: fresh(b.asset) } : {}),
    }));
    const assets = source.assets.map((a) => ({ ...a, id: fresh(a.id) }));
    const placements = source.board.placements.map((p) => ({
      ...p,
      id: fresh(p.id),
      content: fresh(p.content),
      ...(p.group ? { group: fresh(p.group) } : {}),
    }));
    const endpoint = (
      e: NonNullable<CanvasDocument["board"]["connectors"]>[number]["from"],
    ) => (e.placement ? { ...e, placement: fresh(e.placement) } : e);
    const connectors =
      source.board.connectors?.map((c) => ({
        ...c,
        id: fresh(c.id),
        from: endpoint(c.from),
        to: endpoint(c.to),
      })) ?? [];
    const document = parseCanvasDocument({
      ...current,
      revision: current.revision + 1,
      notes: [...current.notes, ...notes],
      blocks: [...current.blocks, ...blocks],
      assets: [...current.assets, ...assets],
      board: {
        ...current.board,
        placements: [...current.board.placements, ...placements],
        connectors: [...(current.board.connectors ?? []), ...connectors],
      },
    });
    await this.save({
      profile,
      documentId,
      document,
      baseRevision: existing?.revision ?? null,
      assets: assets.map((a, i) => ({
        asset: a,
        bytes: tree.originals.get(source.assets[i].id)!,
      })),
    });
    return notes[0]?.id;
  }
  relocate(target: string) {
    return this.serial(async () => {
      const root = await this.initialize();
      await directory(target);
      target = await realpath(target);
      const source = await realpath(root);
      if (target === source)
        return { path: root, defaultPath: this.defaultPath };
      if (target.startsWith(source + sep) || source.startsWith(target + sep))
        throw Error("请选择当前文稿目录之外的空文件夹。");
      if ((await readdir(target)).some((name) => name !== ".DS_Store"))
        throw Error("请选择空文件夹，已有文件不会被覆盖。");
      for (const name of await readdir(join(root, "workspaces"))) {
        if (!/^[a-f0-9]{64}\.nomi\.json$/.test(name)) continue;
        const value = JSON.parse(
          (
            await regularFile(join(root, "workspaces", name), 32 * 1024 * 1024)
          ).toString(),
        ) as Snapshot;
        await this.current(root, value.profile, value.document.id);
      }
      const created: string[] = [];
      try {
        for (const folder of ["assets", "workspaces"]) {
          await mkdir(join(target, folder));
          created.push(join(target, folder));
          for (const name of await readdir(join(root, folder))) {
            if (
              folder === "workspaces" &&
              /^[a-f0-9]{64}\.nomi\.json\.trash$/.test(name)
            ) {
              await copySafe(
                join(root, folder, name),
                join(target, folder, name),
              );
              continue;
            }
            // Only owned committed files; interrupted temporary writes are not copied.
            if (
              !(
                folder === "assets"
                  ? /^[a-f0-9]{64}$/
                  : /^[a-f0-9]{64}\.nomi\.json$/
              ).test(name)
            )
              continue;
            let bytes = await regularFile(
              join(root, folder, name),
              32 * 1024 * 1024,
            );
            if (folder === "assets" && digest(bytes) !== name)
              throw Error("附件已损坏，未更换文稿目录。");
            if (folder === "workspaces") {
              const value = JSON.parse(bytes.toString()) as Snapshot;
              if (this.key(value.profile, value.document?.id) !== name)
                throw Error("文稿文件标识无效。");
              const merged = await this.snapshot(
                root,
                value.profile,
                value.document.id,
              );
              bytes = Buffer.from(snapshotJSON(merged));
              for (const meta of value.document.assets) {
                const original = await regularFile(
                  join(root, "assets", meta.sha256),
                  CANVAS_ASSET_BYTES,
                );
                if (
                  original.length !== meta.bytes ||
                  digest(original) !== meta.sha256
                )
                  throw Error("附件缺失或损坏，未更换文稿目录。");
              }
            }
            await atomicFile(join(target, folder, name), bytes);
          }
        }
        for (const name of await readdir(root)) {
          if (
            name !== "文稿" &&
            name !== ".nomi-history" &&
            !/^文稿-[a-f0-9]{64}$/.test(name)
          )
            continue;
          created.push(join(target, name));
          await copySafe(join(root, name), join(target, name));
        }
        const marker = join(target, ".nomi-library.json");
        await atomicFile(marker, JSON.stringify({ version: 1 }));
        created.push(marker);
        await this.checkRoot(target);
        await this.configure(target);
        this.observed?.close();
        this.observed = undefined;
        this.markdown = undefined;
        this.root = target;
        this.previewIndex = undefined;
      } catch (error) {
        for (const path of created.reverse())
          await rm(path, { recursive: true, force: true }).catch(() => {});
        throw error;
      }
      return { path: target, defaultPath: this.defaultPath };
    });
  }
}
