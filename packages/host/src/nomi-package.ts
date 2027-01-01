import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join, basename } from "node:path";
import {
  assetExtension,
  parseCanvasDocument,
  validateOwnedCanvasDocument,
  validateDocumentJSON,
  CANVAS_ASSET_BYTES,
  LIBRARY_COLLECTION_ITEMS,
  LIBRARY_DOCUMENT_BYTES,
  blockAssetIds,
  type CanvasDocument,
  type CanvasBlock,
  type CanvasAsset,
} from "../../core/src/canvas/index";
import type { StoredInteractiveProgram } from "../../core/src/interactive";
import { regularFile, directory } from "./document-files";

export const packageHash = (v: string | Uint8Array) =>
  createHash("sha256").update(v).digest("hex");
const manifestLimit = 2 * LIBRARY_DOCUMENT_BYTES;
export function manifestJSON(value: PackageManifest) {
  const pretty = JSON.stringify(value, null, 2) + "\n";
  // Older readers capped their second pass at 4 MiB. Drop formatting
  // before it pushes a valid library past that or the current read budget.
  if (Buffer.byteLength(pretty) <= 4 * 1024 * 1024) return pretty;
  const compact = JSON.stringify(value);
  if (Buffer.byteLength(compact) > manifestLimit)
    throw Error("文稿包清单过大。");
  return compact;
}
export const packageName = (title: string) => {
  let name =
    title
      .normalize("NFC")
      .replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g, " ")
      .trim()
      .replace(/^[. ]+|[. ]+$/g, "") || "未命名文稿";
  while (Buffer.byteLength(name) > 170) name = [...name].slice(0, -1).join("");
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name)) name += " 文稿";
  return name + ".nomi";
};
export interface PackageManifest {
  format: "nomi-package";
  version: 1;
  kind: "note" | "board";
  packageId: string;
  fileName: string;
  publishedTitle: string;
  /** References have a portable fallback in document; the named package owns live content. */
  references: Record<string, string>;
  childOrder: string[];
  noteOrder: string[];
  assetPaths: Record<string, string>;
  document: CanvasDocument;
}
export interface ReadPackage {
  path: string;
  manifest: PackageManifest;
  document: CanvasDocument;
  parentId?: string;
  files: Map<string, Buffer>;
  assets: Map<string, Buffer>;
  sourcePaths: string[];
}
export async function packageFile(root: string, path: string, limit: number) {
  if (
    !path ||
    path.includes("\\") ||
    path.startsWith("/") ||
    path.split("/").some((s) => !s || s === "." || s === "..") ||
    path.includes("\0")
  )
    throw Error("文稿包包含不安全的资源路径。");
  const segments = path.split("/");
  await directory(root);
  for (let i = 1; i < segments.length; i++)
    await directory(join(root, ...segments.slice(0, i)));
  return regularFile(join(root, path), limit);
}
// Bound simultaneous file descriptors, even for boards with thousands of sources.
async function inBatches<T>(items: T[], run: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += 12) {
    // No reader may outlive its batch, including on failure or cancellation.
    const results = await Promise.allSettled(items.slice(i, i + 12).map(run));
    for (const result of results)
      if (result.status === "rejected") throw result.reason;
  }
}
export async function readPackage(
  path: string,
  signal?: AbortSignal,
): Promise<ReadPackage> {
  signal?.throwIfAborted();
  await directory(path);
  const files = new Map<string, Buffer>();
  const read = async (name: string, limit: number) => {
    signal?.throwIfAborted();
    const bytes = await packageFile(path, name, limit);
    files.set(name, bytes);
    return bytes;
  };
  const manifestBytes = await read("document.json", manifestLimit);
  const raw = JSON.parse(manifestBytes.toString());
  validateDocumentJSON(raw, manifestLimit, true);
  if (
    !raw ||
    raw.format !== "nomi-package" ||
    raw.version !== 1 ||
    !["note", "board"].includes(raw.kind)
  )
    throw Error("不支持此文稿包版本，原文件保持不变。");
  const object = (v: unknown) =>
    !!v && typeof v === "object" && !Array.isArray(v);
  if (
    !object(raw.references) ||
    !object(raw.assetPaths) ||
    !Array.isArray(raw.childOrder) ||
    !Array.isArray(raw.noteOrder) ||
    raw.childOrder.length > LIBRARY_COLLECTION_ITEMS ||
    raw.noteOrder.length > LIBRARY_COLLECTION_ITEMS ||
    [...raw.childOrder, ...raw.noteOrder].some((x) => typeof x !== "string") ||
    typeof raw.publishedTitle !== "string" ||
    raw.publishedTitle.length > 200 ||
    typeof raw.fileName !== "string" ||
    raw.fileName.length > 250 ||
    !object(raw.document) ||
    !Array.isArray(raw.document.blocks)
  )
    throw Error("文稿包结构无效。");
  const decoded = structuredClone(raw.document);
  type Source = {
    source?: string;
    type: string;
    program?: StoredInteractiveProgram;
  };
  const sources = new Map<string, Source[]>();
  const collect = (doc: CanvasDocument) => {
    for (const block of doc.blocks) {
      if (block.type === "markdown" || block.type === "interactive") {
        const name = (block as Source).source;
        if (typeof name !== "string" || name === "document.json")
          throw Error("文稿包正文路径无效。");
        const group = sources.get(name);
        if (group) group.push(block);
        else sources.set(name, [block]);
      }
      if (block.type === "canvas" && block.scene) collect(block.scene);
    }
  };
  collect(decoded);
  // Read shared sources once. Publish bytes in manifest order, independent
  // of I/O completion order, to keep the transaction deterministic.
  const contents = new Map<string, Buffer>();
  await inBatches([...sources.keys()], async (name) => {
    signal?.throwIfAborted();
    contents.set(name, await packageFile(path, name, 2 * 1024 * 1024));
  });
  for (const [name, blocks] of sources) {
    const bytes = contents.get(name)!;
    files.set(name, bytes);
    const text = bytes.toString("utf8");
    for (const block of blocks) {
      if (block.type === "markdown") block.source = text;
      else {
        if (!Buffer.from(text).equals(bytes) || Object.hasOwn(block, "program"))
          throw Error("交互块需要唯一的 UTF-8 源文件。");
        if (name.endsWith(".dil")) block.program = { source: text };
        else if (name.endsWith(".nomi-ui.json")) {
          // Preserve the same opaque object used by the checkpoint and sync.
          const stored = JSON.parse(text);
          if (!object(stored) || Object.hasOwn(stored, "source"))
            throw Error("旧交互块格式无效。");
          block.program = stored;
        } else throw Error("交互块源文件路径无效。");
        delete block.source;
      }
    }
  }
  const document = validateOwnedCanvasDocument(decoded);
  if (
    typeof raw.packageId !== "string" ||
    (raw.kind === "note"
      ? document.notes.length !== 1 ||
        document.notes[0].id !== raw.packageId ||
        !!document.notes[0].parentId
      : document.id !== raw.packageId)
  )
    throw Error("文稿包身份无效。");
  const blockIds = new Set(document.blocks.map((b) => b.id));
  for (const [id, owner] of Object.entries(raw.references)) {
    if (
      !blockIds.has(id) ||
      typeof owner !== "string" ||
      !/^[a-zA-Z][\w.-]{0,95}$/.test(owner) ||
      owner === raw.packageId
    )
      throw Error("共享内容引用无效。");
  }
  const assets = new Map<string, Buffer>();
  for (const a of document.assets) {
    const bytes = await read(raw.assetPaths[a.id], CANVAS_ASSET_BYTES);
    if (bytes.length !== a.bytes || packageHash(bytes) !== a.sha256)
      throw Error("文稿包附件缺失或损坏。");
    assets.set(a.id, bytes);
  }
  // Recheck all sources and finally the manifest to reject half-written packages.
  await inBatches([...contents], async ([name, bytes]) => {
    signal?.throwIfAborted();
    if (!(await packageFile(path, name, bytes.length)).equals(bytes))
      throw Error("文稿包正在被修改，请稍后重试。");
  });
  if (
    !(await packageFile(path, "document.json", manifestBytes.length)).equals(
      manifestBytes,
    )
  )
    throw Error("文稿包正在被修改，请稍后重试。");
  return {
    path,
    manifest: raw,
    document,
    files,
    assets,
    sourcePaths: [...contents.keys()],
  };
}
export function encodePackage(
  document: CanvasDocument,
  kind: "note" | "board",
  packageId: string,
  fileName: string,
  references: Record<string, string>,
  childOrder: string[],
  noteOrder: string[],
  originals: Map<string, Buffer>,
  previous?: PackageManifest,
  previousFiles?: ReadonlyMap<string, Buffer>,
) {
  const files = new Map<string, Buffer>();
  const encoded: any = parseCanvasDocument(document);
  if (kind === "note") encoded.title = document.notes[0].title;
  const encodeSources = (doc: CanvasDocument, prefix = "") => {
    for (const b of doc.blocks as any[]) {
      if (b.type === "markdown") {
        const path = `${prefix}text/${b.id}.md`;
        files.set(path, Buffer.from(b.source));
        b.source = path;
      } else if (b.type === "interactive") {
        const base = `${prefix}interactive/${b.id}`;
        const legacy = b.program.source === undefined;
        const path = base + (legacy ? ".nomi-ui.json" : ".dil");
        if (legacy) {
          // Reuse the original bytes including whitespace and key order. A
          // sync update may have replaced the object's data under the same ID.
          const original = previousFiles?.get(path);
          files.set(
            path,
            original &&
              isDeepStrictEqual(
                JSON.parse(original.toString("utf8")),
                b.program,
              )
              ? original
              : Buffer.from(JSON.stringify(b.program)),
          );
        } else files.set(path, Buffer.from(b.program.source));
        delete b.program;
        b.source = path;
      }
      if (b.type === "canvas")
        encodeSources(b.scene, `${prefix}canvases/${b.id}/`);
    }
  };
  encodeSources(encoded);
  const assetPaths: Record<string, string> = Object.create(null);
  for (const a of document.assets) {
    const ext = assetExtension(a.mime) ?? "bin";
    const path = `assets/${a.sha256}.${ext}`,
      bytes = originals.get(a.id);
    if (!bytes || bytes.length !== a.bytes || packageHash(bytes) !== a.sha256)
      throw Error("缺少文稿包原件。");
    assetPaths[a.id] = path;
    files.set(path, bytes);
  }
  const manifest: PackageManifest = {
    ...previous,
    format: "nomi-package",
    version: 1,
    kind,
    packageId,
    fileName,
    publishedTitle: kind === "note" ? document.notes[0].title : document.title,
    references,
    childOrder,
    noteOrder,
    assetPaths,
    document: encoded,
  };
  files.set("document.json", Buffer.from(manifestJSON(manifest)));
  return files;
}
export interface PackageTree {
  entries: ReadPackage[];
  board: ReadPackage;
  document: CanvasDocument;
  originals: Map<string, Buffer>;
}

// Both the initial read and the pre-commit check must visit the exact same
// paths in the same order, including packages nested in children directories.
async function walkPackages(
  root: string,
  standalone: string | undefined,
  read: (path: string, parentId?: string) => Promise<string | undefined>,
) {
  await directory(root);
  let count = 0;
  const visit = async (path: string, parentId?: string) => {
    if (++count > LIBRARY_COLLECTION_ITEMS + 1)
      throw Error("文稿包数量超过工作区读取预算。");
    const id = await read(path, parentId);
    if (id === undefined) return;
    const children = join(path, "children");
    try {
      await directory(children);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
      throw e;
    }
    for (const name of (await readdir(children)).sort())
      if (name.endsWith(".nomi")) await visit(join(children, name), id);
  };
  if (standalone) await visit(standalone);
  else
    for (const name of (await readdir(root)).sort())
      if (name.endsWith(".nomi")) await visit(join(root, name));
}

// The transaction already owns a fully validated tree. Compare its actual
// bytes before committing, without decoding and rebuilding a second library.
export async function packageTreeMatches(root: string, tree: PackageTree) {
  let index = 0;
  let matches = true;
  await walkPackages(root, undefined, async (path) => {
    const entry = tree.entries[index++];
    if (!matches || !entry || entry.path !== path) {
      matches = false;
      return;
    }
    const check = async ([name, bytes]: [string, Buffer]) => {
      if (!(await packageFile(path, name, bytes.length)).equals(bytes))
        matches = false;
    };
    await inBatches([...entry.files], check);
    // As on the first read, recheck sources and finish with the manifest.
    await inBatches(entry.sourcePaths, (name) =>
      check([name, entry.files.get(name)!]),
    );
    await check(["document.json", entry.files.get("document.json")!]);
    return entry.manifest.packageId;
  });
  return matches && index === tree.entries.length;
}

export async function readPackageTree(
  root: string,
  standalone?: string,
  signal?: AbortSignal,
): Promise<PackageTree> {
  signal?.throwIfAborted();
  const entries: ReadPackage[] = [],
    ids = new Set<string>();
  await walkPackages(root, standalone, async (path, parentId) => {
    const entry = await readPackage(path, signal);
    if (ids.has(entry.manifest.packageId))
      throw Error("发现重复文稿包身份，请使用独立副本导入。");
    ids.add(entry.manifest.packageId);
    entry.parentId = parentId;
    entries.push(entry);
    return entry.manifest.packageId;
  });
  const boards = entries.filter((e) => e.manifest.kind === "board");
  if (boards.length > 1 || (!standalone && boards.length !== 1))
    throw Error("工作区需要且只能有一个画布文稿包。");
  const board = boards[0] ?? entries[0];
  if (!board) throw Error("没有可读取的文稿包。");
  const notes = entries.filter((e) => e.manifest.kind === "note");
  const order = new Map(board.manifest.noteOrder.map((id, i) => [id, i]));
  notes.sort(
    (a, b) =>
      (order.get(a.manifest.packageId) ?? Infinity) -
      (order.get(b.manifest.packageId) ?? Infinity),
  );
  // A physical parent's childOrder is authoritative for that sibling group.
  const byId = new Map(entries.map((e) => [e.manifest.packageId, e]));
  const groups = new Map<string | undefined, number[]>();
  notes.forEach((e, i) => {
    const group = groups.get(e.parentId);
    if (group) group.push(i);
    else groups.set(e.parentId, [i]);
  });
  for (const [parentId, slots] of groups) {
    const parent = parentId ? byId.get(parentId) : undefined;
    const order =
      parent?.manifest.childOrder ??
      (board.manifest.kind === "board" ? board.manifest.childOrder : []);
    const siblings = slots.map((i) => notes[i]);
    const ranks = new Map(order.map((id, index) => [id, index]));
    const rank = (id: string) => ranks.get(id) ?? Infinity;
    siblings.sort(
      (a, b) => rank(a.manifest.packageId) - rank(b.manifest.packageId),
    );
    slots.forEach((slot, i) => {
      notes[slot] = siblings[i];
    });
  }
  // Keep global note array order when topology/order has not changed; physical nesting determines parentId.
  let noteValues = notes.map((e) => {
    const note = { ...e.document.notes[0] };
    const baseline = e.manifest.publishedTitle;
    if (e.document.title !== baseline) {
      if (note.title !== baseline && note.title !== e.document.title)
        throw Error("文稿包中的两个标题同时变化，请统一标题后重试。");
      note.title = e.document.title;
    }
    if (basename(e.path) !== e.manifest.fileName && note.title !== baseline)
      throw Error("文件包名称和内部标题同时变化，请先统一标题。");
    delete note.parentId;
    if (e.parentId) note.parentId = e.parentId;
    if (basename(e.path) !== e.manifest.fileName)
      note.title = basename(e.path).replace(/\.nomi$/, "");
    return note;
  });
  if (standalone && board.manifest.kind === "board") {
    const actual = new Map(noteValues.map((n) => [n.id, n]));
    noteValues = [
      ...board.document.notes.map((n) => actual.get(n.id) ?? n),
      ...noteValues.filter(
        (n) => !board.document.notes.some((old) => old.id === n.id),
      ),
    ];
  }
  const canonical = new Map<string, CanvasBlock>();
  const owners = new Map<string, string>();
  for (const e of entries)
    for (const b of e.document.blocks)
      if (!e.manifest.references[b.id]) {
        if (canonical.has(b.id))
          throw Error("多个文稿包声明拥有同一个内容块。");
        canonical.set(b.id, b);
        owners.set(b.id, e.manifest.packageId);
      }
  for (const e of entries)
    for (const b of e.document.blocks) {
      const owner = e.manifest.references[b.id];
      if (owner && ids.has(owner) && owners.get(b.id) !== owner)
        throw Error("共享内容所有者与引用不一致。");
      if (!canonical.has(b.id)) canonical.set(b.id, b); // Standalone portable snapshot; no inaccessible original required.
    }
  const blockOrder = [
    ...board.document.blocks.map((b) => b.id),
    ...canonical.keys(),
  ];
  const blocks = [...new Set(blockOrder)]
    .filter((id) => canonical.has(id))
    .map((id) => canonical.get(id)!);
  const assets = new Map<string, CanvasAsset>(),
    originals = new Map<string, Buffer>();
  for (const e of [board, ...entries.filter((e) => e !== board)])
    for (const a of e.document.assets) {
      const old = assets.get(a.id);
      if (old && JSON.stringify(old) !== JSON.stringify(a))
        throw Error("附件身份冲突。");
      assets.set(a.id, a);
      originals.set(a.id, e.assets.get(a.id)!);
    }
  const contents = new Set([
    ...blocks.map((b) => b.id),
    ...noteValues.map((n) => n.id),
  ]);
  const placements = board.document.board.placements.filter((p) =>
    contents.has(p.content),
  );
  const pids = new Set(placements.map((p) => p.id));
  const document = parseCanvasDocument({
    ...board.document,
    notes: noteValues,
    blocks,
    assets: [...assets.values()],
    board: {
      ...board.document.board,
      placements,
      ...(board.document.board.connectors
        ? {
            connectors: board.document.board.connectors.filter(
              (c) =>
                (!c.from.placement || pids.has(c.from.placement)) &&
                (!c.to.placement || pids.has(c.to.placement)),
            ),
          }
        : {}),
    },
  });
  return { entries, board, document, originals };
}
export function planPackages(
  document: CanvasDocument,
  previous: PackageTree | undefined,
  originals: Map<string, Buffer>,
) {
  const oldOwners = new Map<string, string>();
  for (const e of previous?.entries ?? [])
    for (const b of e.document.blocks)
      if (!e.manifest.references[b.id])
        oldOwners.set(b.id, e.manifest.packageId);
  const owners = new Map<string, string>();
  const blocksById = new Map(document.blocks.map((b) => [b.id, b]));
  const notesById = new Map(document.notes.map((n) => [n.id, n]));
  const previousById = new Map(
    previous?.entries.map((e) => [e.manifest.packageId, e]),
  );
  const children = new Map<string | undefined, string[]>();
  for (const note of document.notes) {
    const group = children.get(note.parentId);
    if (group) group.push(note.id);
    else children.set(note.parentId, [note.id]);
    for (const id of note.blocks) {
      if (!owners.has(id) || oldOwners.get(id) === note.id)
        owners.set(id, note.id);
    }
  }
  for (const block of document.blocks) {
    if (!owners.has(block.id)) owners.set(block.id, document.id);
  }
  const paths = new Map<string, string>([[document.id, "画布.nomi"]]);
  const used = new Map<string, Set<string>>([["", new Set(["画布.nomi"])]]);
  const pathFor = (id: string): string => {
    if (paths.has(id)) return paths.get(id)!;
    const note = notesById.get(id)!;
    const parent = note.parentId ? pathFor(note.parentId) + "/children" : "";
    const names = used.get(parent) ?? new Set<string>();
    used.set(parent, names);
    const base = packageName(note.title);
    let name = base,
      i = 1;
    while (names.has(name.toLowerCase()))
      name = base.replace(/\.nomi$/, ` (${++i}).nomi`);
    names.add(name.toLowerCase());
    const path = parent ? parent + "/" + name : name;
    paths.set(id, path);
    return path;
  };
  const result = new Map<
    string,
    { path: string; files: Map<string, Buffer> }
  >();
  const refs = (blocks: CanvasBlock[], id: string) =>
    Object.fromEntries(
      blocks
        .filter((b) => owners.get(b.id) !== id)
        .map((b) => [b.id, owners.get(b.id)!]),
    );
  // Board contains explicitly referenced portable snapshots; note packages own note content.
  result.set(document.id, {
    path: "画布.nomi",
    files: encodePackage(
      document,
      "board",
      document.id,
      "画布.nomi",
      refs(document.blocks, document.id),
      children.get(undefined) ?? [],
      document.notes.map((n) => n.id),
      originals,
      previous?.board.manifest,
      previous?.board.files,
    ),
  });
  for (const n of document.notes) {
    const blocks = n.blocks.map((id) => blocksById.get(id)!);
    const assetIds = new Set(blocks.flatMap(blockAssetIds));
    if (n.icon?.type === "image") assetIds.add(n.icon.asset);
    const { parentId: _, ...note } = n;
    const contents = new Set([n.id, ...n.blocks]);
    const placements = document.board.placements.filter((p) =>
      contents.has(p.content),
    );
    const ids = new Set(placements.map((p) => p.id));
    const oldPackage = previousById.get(n.id);
    const doc: CanvasDocument = {
      ...oldPackage?.document,
      schema: document.schema,
      id: document.id,
      title: n.title,
      revision: 1,
      notes: [note],
      blocks,
      assets: document.assets.filter((a) => assetIds.has(a.id)),
      board: {
        ...oldPackage?.document.board,
        id: document.board.id,
        placements,
        ...(document.board.connectors
          ? {
              connectors: document.board.connectors.filter(
                (c) =>
                  (!c.from.placement || ids.has(c.from.placement)) &&
                  (!c.to.placement || ids.has(c.to.placement)),
              ),
            }
          : {}),
      },
    };
    const path = pathFor(n.id);
    result.set(n.id, {
      path,
      files: encodePackage(
        doc,
        "note",
        n.id,
        basename(path),
        refs(blocks, n.id),
        children.get(n.id) ?? [],
        [],
        originals,
        oldPackage?.manifest,
        oldPackage?.files,
      ),
    });
  }
  return result;
}
