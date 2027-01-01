import { isRasterMime, isHeifMime } from "./raster";
import {
  replaceImage,
  replaceImages,
  type ImageCrop,
  type ReplaceImage,
} from "./image-edit";
import {
  replaceRecordText,
  type RecordTextChange,
  recordSource,
  type CollectionRecords,
} from "./collection-records";
import {
  isCollectionBlock,
  defaultCollection,
  type CollectionSettings,
} from "./collection";
import { restoreNoteTree, type TrashedNotes } from "./note-trash";
import { isNoteTime } from "./note-times";
import { columnFormats } from "./column-format";
import { propertyKey, type NoteProperty } from "./note-properties";
import { noteSubtreeIds } from "./note-tree";
import {
  mergeCanvasAssets,
  blockAssetIds,
  type EmbeddedCanvasBlock,
} from "./embedded-canvas";
import { parseInteractiveProgram, temperatureProgram } from "../interactive";
import type {
  InteractiveProgram,
  StoredInteractiveProgram,
} from "../interactive";
export type NoteIcon =
  { type: "emoji"; value: string } | { type: "image"; asset: string };
const emojiSegments = new Intl.Segmenter("en", { granularity: "grapheme" });
export interface CanvasNote {
  createdAt?: string;
  editedAt?: string;
  id: string;
  title: string;
  parentId?: string;
  icon?: NoteIcon;
  properties?: NoteProperty[];
  collection?: CollectionSettings;
  indexView?: string;
  /** Adjacent block references displayed side-by-side in this note only. */
  columnRows?: string[][];
  blocks: string[];
}
export const CANVAS_SHAPES = [
  "rounded-rectangle",
  "stadium",
  "diamond",
  "rectangle",
  "ellipse",
  "cylinder",
  "chevron",
  "tag",
  "parallelogram",
  "trapezoid",
  "callout",
  "speech-bubble",
  "right-triangle",
  "triangle",
  "star",
  "hexagon",
  "pentagon",
  "octagon",
  "arrow-left",
  "arrow-right",
  "arrow-both",
  "cloud",
  "brace-left",
  "brace-right",
  "cross",
  "cube",
  "document",
  "text",
] as const;
export type CanvasShape = (typeof CANVAS_SHAPES)[number];
export interface CanvasShapeStyle {
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeOpacity?: number;
  strokeWidth?: number;
  strokeStyle?: "solid" | "dashed" | "dotted";
  rotation?: 0 | 90 | 180 | 270;
  flipX?: boolean;
  flipY?: boolean;
  text?: CanvasLabelStyle & {
    verticalAlign?: "top" | "middle" | "bottom";
    rotate?: boolean;
    list?: "none" | "bullet" | "number" | "quote";
  };
}
export type NoteBlock = Exclude<CanvasBlock, { type: "shape" }>;

export function requireNoteBlock(block: CanvasBlock): NoteBlock {
  if (block.type === "shape") throw Error("形状只能放在画布中。");
  return block;
}

// One-based list item in document order within a Markdown block. Keep
// the asset as an independent block for captions, Canvas and older clients.
export type ImageListItem = { block: string; item: number };

export type CanvasBlock =
  | EmbeddedCanvasBlock
  | {
      id: string;
      type: "markdown";
      source: string;
      collection?: CollectionSettings;
      records?: CollectionRecords;
    }
  | {
      id: string;
      type: "note-reference";
      documentId: string;
      noteId: string;
      title: string;
    }
  | {
      id: string;
      type: "shape";
      shape: CanvasShape;
      text: string;
      tone: "neutral" | "sage" | "sand" | "blue";
      shapeStyle?: CanvasShapeStyle;
    }
  | { id: string; type: "interactive"; program: StoredInteractiveProgram }
  | {
      id: string;
      type: "image";
      asset: string;
      caption?: string;
      imageEdit?: {
        originalBytes: number;
        originalMime: string;
        compressed: boolean;
      };
      imageCrop?: ImageCrop;
      imageListItem?: ImageListItem;
      imageWidth?: number;
      imageAlign?: "left" | "right";
    }
  | {
      id: string;
      type: "file";
      asset: string;
      imageCrop?: ImageCrop;
      imageListItem?: ImageListItem;
      imageWidth?: number;
      imageAlign?: "left" | "right";
    };
// Imported SVGs are kept as file blocks, including older generic MIME types.
export function isSvgAsset(meta: Pick<CanvasAsset, "mime" | "name">) {
  const mime = meta.mime.split(";")[0].trim().toLowerCase();
  return (
    mime === "image/svg+xml" ||
    (/\.svg$/i.test(meta.name) &&
      [
        "",
        "application/octet-stream",
        "application/xml",
        "text/xml",
        "text/plain",
      ].includes(mime))
  );
}

export interface CanvasAsset {
  id: string;
  name: string;
  mime: string;
  bytes: number;
  sha256: string;
  width?: number;
  height?: number;
}
export interface Placement {
  id: string;
  content: string;
  x: number;
  y: number;
  width: number;
  /** Omitted for content-driven height (including existing documents). */
  height?: number;
  locked?: boolean;
  group?: string;
}
export interface CanvasDocument {
  schema: "nomi-document-ir/draft-1";
  id: string;
  title: string;
  revision: number;
  notes: CanvasNote[];
  blocks: CanvasBlock[];
  assets: CanvasAsset[];
  board: {
    id: string;
    placements: Placement[];
    connectors?: CanvasConnector[];
  };
}
export type CanvasSide = "n" | "e" | "s" | "w";
export interface CanvasPoint {
  x: number;
  y: number;
}
export type CanvasEndpoint =
  | { placement: string; side: CanvasSide; anchor?: CanvasPoint; point?: never }
  | { point: CanvasPoint; side: CanvasSide; placement?: never; anchor?: never };
export const CANVAS_HEADS = [
  "none",
  "arrow",
  "triangle",
  "triangle-open",
  "diamond",
  "diamond-open",
  "circle",
  "circle-open",
  "bar",
  "crowfoot",
  "crowfoot-bar",
  "crowfoot-circle",
  "circle-bar",
  "cross",
] as const;
export type CanvasHead = (typeof CANVAS_HEADS)[number];
export interface CanvasLabelStyle {
  color?: string;
  size?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  align?: "left" | "center" | "right";
  link?: string;
}
export interface CanvasConnector {
  id: string;
  from: CanvasEndpoint;
  to: CanvasEndpoint;
  routing: "curve" | "elbow" | "rounded" | "straight";
  style: "solid" | "dashed" | "dotted";
  startArrow: boolean;
  endArrow: boolean;
  label: string;
  startHead?: CanvasHead;
  endHead?: CanvasHead;
  color?: string;
  opacity?: number;
  width?: number;
  aboveShapes?: boolean;
  lineJumps?: boolean;
  locked?: boolean;
  waypoints?: CanvasPoint[];
  labelStyle?: CanvasLabelStyle;
}
export interface CanvasCamera {
  x: number;
  y: number;
  zoom: number;
}
export const CANVAS_DOCUMENT_BYTES = 2 * 1024 * 1024;
// Local libraries aggregate many independent notes. Embedded scenes keep the smaller canvas budget.
export const LIBRARY_DOCUMENT_BYTES = 16 * 1024 * 1024;
export const LIBRARY_COLLECTION_ITEMS = 65_536;
export const CANVAS_ASSET_BYTES = 20 * 1024 * 1024;
const bad = (message: string): never => {
  throw Error(message);
};
const record = (v: unknown): Record<string, any> => {
  if (!v || typeof v !== "object" || Array.isArray(v)) bad("应为对象。");
  return v as Record<string, any>;
};
const list = (v: unknown, max = 200): any[] => {
  if (!Array.isArray(v) || v.length > max) bad("对象数量超出画布上限。");
  return v as any[];
};
const text = (v: unknown, max: number) => {
  if (typeof v !== "string" || v.length > max) bad("文本过长或类型错误。");
};
export function validateNoteTitle(title: unknown) {
  text(title, 200);
}
export function withImageCaption(
  block: CanvasBlock | undefined,
  caption: string,
) {
  if (block?.type !== "image") return bad("图片块已不存在。");
  const value = caption.trim() ? caption : undefined;
  if (value !== undefined) text(value, 2000);
  if (block.caption === value) return block;
  const next = { ...block };
  if (value === undefined) delete next.caption;
  else next.caption = value;
  return next;
}
const id = (v: unknown) => {
  if (
    typeof v !== "string" ||
    !/^[a-zA-Z][\w.-]{0,95}$/.test(v) ||
    ["constructor", "prototype", "__proto__"].includes(v)
  )
    bad("对象标识无效。");
};
export function validateProperties(properties: unknown) {
  if (properties !== undefined) {
    const keys = new Set<string>(),
      propertyIds = new Set<string>();
    for (const item of list(properties, LIBRARY_COLLECTION_ITEMS)) {
      const field = record(item);
      id(field.id);
      text(field.key, 200);
      if (
        field.format !== undefined &&
        (field.type !== "text" || !columnFormats.includes(field.format))
      )
        bad("文稿属性格式无效。");
      if (field.type !== "multi") text(field.value, 10000);
      const name = propertyKey(field.key);
      if (
        !name ||
        /[\r\n]/.test(field.key) ||
        keys.has(name) ||
        propertyIds.has(field.id)
      )
        bad("文稿属性名称不能为空或重复。");
      keys.add(name);
      propertyIds.add(field.id);
      if (field.type === "select" || field.type === "multi") {
        const options = list(field.options, LIBRARY_COLLECTION_ITEMS);
        if (!options.length || new Set(options).size !== options.length)
          bad("选项不能为空或重复。");
        for (const option of options) {
          text(option, 10000);
          if (!option.trim() || /[\r\n]/.test(option)) bad("选项无效。");
        }
        if (field.optionMeta !== undefined) {
          const meta = list(field.optionMeta, options.length);
          const ids = new Set<string>();
          if (meta.length !== options.length) bad("选项信息数量不匹配。");
          for (const entry of meta) {
            const { id, tone } = record(entry);
            text(id, 10008);
            if (!id || ids.has(id) || !Number.isInteger(tone) || tone < 0 || tone > 9)
              bad("选项标识或颜色无效。");
            ids.add(id);
          }
        }
        const values =
          field.type === "multi"
            ? list(field.value, options.length)
            : field.value
              ? [field.value]
              : [];
        const allowed = new Set(options);
        if (
          new Set(values).size !== values.length ||
          values.some((v) => !allowed.has(v))
        )
          bad("所选值不在选项中。");
      } else if (field.type !== "text" || field.options !== undefined || field.optionMeta !== undefined)
        bad("文稿属性类型无效。");
    }
  }
}
function validateRecords(raw: unknown) {
  const data = record(raw);
  if (data.titleKey !== undefined) text(data.titleKey, 200);
  list(data.fields, LIBRARY_COLLECTION_ITEMS);
  validateProperties(data.fields);
  const ids = new Set<string>(),
    links = new Set<string>();
  for (const item of list(data.rows, LIBRARY_COLLECTION_ITEMS)) {
    const r = record(item);
    id(r.id);
    if (ids.has(r.id)) bad("集合行 ID 重复。");
    ids.add(r.id);
    if (r.noteId !== undefined) {
      id(r.noteId);
      if (
        links.has(r.noteId) ||
        r.title !== undefined ||
        r.properties !== undefined
      )
        bad("集合引用无效。");
      links.add(r.noteId);
    } else {
      text(r.title, 200000);
      for (const t of [r.createdAt, r.editedAt])
        if (t !== undefined && !isNoteTime(t)) bad("集合时间无效。");
      validateProperties(r.properties);
    }
  }
}
function validateCollection(raw: unknown) {
  const settings = record(raw);
  if (settings.name !== undefined) text(settings.name, 100);
  const ids = new Set<string>();
  for (const entry of list(settings.views, 100)) {
    const view = record(entry);
    id(view.id);
    if (ids.has(view.id) || !["board", "table", "list"].includes(view.layout))
      bad("文稿集合视图无效。");
    ids.add(view.id);
    if (view.name !== undefined) text(view.name, 100);
    if (view.group !== undefined) id(view.group);
    if (view.hidden !== undefined)
      list(view.hidden, LIBRARY_COLLECTION_ITEMS).forEach(id);
    if (view.sort !== undefined) {
      const sort = record(view.sort);
      if (sort.field !== "$title") id(sort.field);
      if (typeof sort.descending !== "boolean") bad("排序方向无效。");
    }
    if (view.filter !== undefined) {
      const filter = record(view.filter);
      id(filter.field);
      text(filter.value, 10000);
    }
  }
  if (!ids.has(settings.active)) bad("集合视图不存在。");
}
const finite = (v: unknown, lo: number, hi: number) => {
  if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi)
    bad("坐标或尺寸超出范围。");
};
/** Shared JSON safety budget; extension fields never become executable capabilities. */
export function validateDocumentJSON(
  raw: unknown,
  maxBytes = CANVAS_DOCUMENT_BYTES,
  library = false,
): number {
  // Reject non-JSON values / unsafe keys before cloning or interpreting nested programs.
  const maxValues = library ? 1_000_000 : 40_000;
  const maxArray = library ? LIBRARY_COLLECTION_ITEMS : 2048;
  let visited = 0;
  const json = (v: unknown, depth = 0): void => {
    if (depth > 48 || ++visited > maxValues) bad("文档嵌套或对象数量过大。");
    if (typeof v === "string" && v.length >= CANVAS_DOCUMENT_BYTES)
      bad("单个文档字段过长。");
    if (v === null || typeof v === "string" || typeof v === "boolean") return;
    if (typeof v === "number") {
      if (!Number.isFinite(v)) bad("文档中存在无效数字。");
      return;
    }
    if (Array.isArray(v)) {
      if (v.length > maxArray) bad("数组过长。");
      v.forEach((x) => json(x, depth + 1));
      return;
    }
    const o = record(v);
    if (![Object.prototype, null].includes(Object.getPrototypeOf(o)))
      bad("仅接受 JSON 数据。");
    for (const [k, x] of Object.entries(o)) {
      if (["__proto__", "constructor", "prototype"].includes(k))
        bad("不安全的字段。");
      json(x, depth + 1);
    }
  };
  json(raw);
  const bytes = new TextEncoder().encode(JSON.stringify(raw)).length;
  if (bytes > maxBytes) bad("文档超过 JSON 大小限制。");
  return bytes;
}
export function parseCanvasDocument(raw: unknown): CanvasDocument {
  return validateCanvasDocument(raw, true);
}
/** For newly decoded JSON exclusively owned by the caller. Apply every
 * validation rule, but avoid cloning a second private copy. */
export function validateOwnedCanvasDocument(raw: unknown): CanvasDocument {
  return validateCanvasDocument(raw, false);
}
/** A synchronized block can arrive independently of the parent document. */
export function parseEmbeddedCanvasBlock(raw: unknown): EmbeddedCanvasBlock {
  validateDocumentJSON(raw, LIBRARY_DOCUMENT_BYTES, true);
  const block = record(raw);
  id(block.id);
  if (block.type !== "canvas") bad("不是画布块。");
  validateEmbeddedScene(block);
  return block as EmbeddedCanvasBlock;
}

function validateEmbeddedScene(b: Record<string, any>): void {
  if (b.preview !== undefined) {
    const preview = record(b.preview);
    finite(preview.width, 20, 100);
    finite(preview.height, 160, 1200);
  }
  validateCanvasDocument(record(b.scene), false, true);
}
// Only reuse the measured size for immutable editor snapshots. Validation itself
// always measures its input, including mutable imports and external writes.
const validatedBytes = new WeakMap<CanvasDocument, number>();
export function validatedSnapshotBytes(snapshot: CanvasDocument) {
  return validatedBytes.get(snapshot);
}

function validateCanvasDocument(
  raw: unknown,
  clone: boolean,
  embedded = false,
): CanvasDocument {
  const maxBytes = embedded ? CANVAS_DOCUMENT_BYTES : LIBRARY_DOCUMENT_BYTES;
  if (typeof raw === "string") {
    if (raw.length > maxBytes) bad("文档超过 JSON 大小限制。");
    try {
      raw = JSON.parse(raw);
    } catch {
      bad("文档不是合法 JSON。");
    }
  }
  const bytes = validateDocumentJSON(raw, maxBytes, !embedded);
  // Additive fields are opaque data: retain them for forward-compatible saves.
  const p = record(raw);
  if (p.schema !== "nomi-document-ir/draft-1")
    bad("不支持此文档版本，原内容保持不变。");
  id(p.id);
  text(p.title, 200);
  if (!Number.isSafeInteger(p.revision) || p.revision < 1)
    bad("文档 revision 无效。");
  const ids = new Set<string>();
  const identity = (value: unknown) => {
    id(value);
    if (ids.has(value as string)) bad("对象 ID 重复。");
    ids.add(value as string);
  };
  identity(p.id);
  const assets = list(p.assets, embedded ? 64 : LIBRARY_COLLECTION_ITEMS);
  const assetIds = new Set<string>();
  for (const a of assets) {
    const asset = record(a);
    identity(asset.id);
    assetIds.add(asset.id);
    text(asset.name, 255);
    text(asset.mime, 128);
    if (!Number.isInteger(asset.bytes)) bad("附件长度无效。");
    finite(asset.bytes, 0, CANVAS_ASSET_BYTES);
    if (!/^[a-f0-9]{64}$/.test(asset.sha256)) bad("附件摘要无效。");
    if (asset.width !== undefined) finite(asset.width, 1, 32768);
    if (asset.height !== undefined) finite(asset.height, 1, 32768);
  }
  const blocks = list(p.blocks, embedded ? 200 : LIBRARY_COLLECTION_ITEMS);
  const contentIds = new Set<string>();
  for (const entry of blocks) {
    const b = record(entry);
    identity(b.id);
    contentIds.add(b.id);
    if (b.type === "markdown") {
      text(b.source, 200000);
      if (b.collection !== undefined) validateCollection(b.collection);
      if (b.records !== undefined) {
        if (!b.collection) bad("集合记录缺少视图。");
        validateRecords(b.records);
      }
    } else if (b.type === "canvas") {
      if (embedded) bad("画布内不能再次嵌入画布。");
      validateEmbeddedScene(b);
      for (const a of (b.scene as CanvasDocument).assets) {
        const original = assets.find((p) => p.id === a.id);
        if (
          !original ||
          original.sha256 !== a.sha256 ||
          original.bytes !== a.bytes ||
          original.mime !== a.mime
        )
          bad("画布附件引用无效。");
      }
    } else if (b.type === "note-reference") {
      id(b.documentId);
      id(b.noteId);
      text(b.title, 200);
    } else if (b.type === "shape") {
      if (
        !CANVAS_SHAPES.includes(b.shape) ||
        !["neutral", "sage", "sand", "blue"].includes(b.tone)
      )
        bad("形状样式无效。");
      text(b.text, 4000);
      if (b.shapeStyle !== undefined) {
        const s = record(b.shapeStyle);
        for (const k of ["fill", "stroke"])
          if (
            s[k] !== undefined &&
            s[k] !== "none" &&
            !/^#[a-fA-F0-9]{6}$/.test(s[k])
          )
            bad("形状颜色无效。");
        for (const k of ["fillOpacity", "strokeOpacity"])
          if (s[k] !== undefined) finite(s[k], 0, 1);
        if (s.strokeWidth !== undefined) finite(s.strokeWidth, 0, 8);
        if (
          s.strokeStyle !== undefined &&
          !["solid", "dashed", "dotted"].includes(s.strokeStyle)
        )
          bad("形状线型无效。");
        if (s.rotation !== undefined && ![0, 90, 180, 270].includes(s.rotation))
          bad("形状旋转无效。");
        for (const k of ["flipX", "flipY"])
          if (s[k] !== undefined && typeof s[k] !== "boolean")
            bad("形状翻转无效。");
        if (s.text !== undefined) {
          const t = record(s.text);
          if (t.color !== undefined && !/^#[a-fA-F0-9]{6}$/.test(t.color))
            bad("形状文字颜色无效。");
          if (t.size !== undefined) finite(t.size, 10, 96);
          for (const k of ["bold", "italic", "underline", "strike", "rotate"])
            if (t[k] !== undefined && typeof t[k] !== "boolean")
              bad("形状文字样式无效。");
          if (
            t.align !== undefined &&
            !["left", "center", "right"].includes(t.align)
          )
            bad("文字对齐无效。");
          if (
            t.verticalAlign !== undefined &&
            !["top", "middle", "bottom"].includes(t.verticalAlign)
          )
            bad("文字垂直对齐无效。");
          if (
            t.list !== undefined &&
            !["none", "bullet", "number", "quote"].includes(t.list)
          )
            bad("文字列表无效。");
          if (t.link !== undefined) {
            text(t.link, 2048);
            if (t.link && !/^https?:\/\/[^\s]+$/.test(t.link))
              bad("链接仅支持 HTTP / HTTPS。");
          }
        }
      }
    } else if (b.type === "interactive") {
      // A saved definition is data. Parsing it here would make every other
      // block depend on the capabilities of the current DIL renderer.
      const program = record(b.program);
      if (Object.hasOwn(program, "source")) {
        if (typeof program.source !== "string" || Object.keys(program).length !== 1)
          bad("交互块需要唯一的 DIL 源码。");
      } else if (typeof program.schema !== "string" || !program.schema)
        bad("交互块缺少格式标识。");
    } else if (b.type === "image" || b.type === "file") {
      if (b.caption !== undefined) text(b.caption, 2000);
      if (b.type === "image" && b.imageEdit !== undefined) {
        const edit = record(b.imageEdit);
        finite(edit.originalBytes, 1, CANVAS_ASSET_BYTES);
        if (
          !Number.isInteger(edit.originalBytes) ||
          typeof edit.compressed !== "boolean" ||
          (!isHeifMime(edit.originalMime) &&
            !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(
              edit.originalMime,
            ))
        )
          bad("图片来源无效。");
      }
      if (b.imageCrop !== undefined) {
        const { left, top, right, bottom } = record(b.imageCrop);
        for (const edge of [left, top, right, bottom]) finite(edge, 0, 1);
        if (left + right >= 1 || top + bottom >= 1) bad("图片裁剪范围无效。");
      }
      if (b.imageListItem !== undefined) {
        const anchor = record(b.imageListItem);
        id(anchor.block);
        if (!Number.isSafeInteger(anchor.item) || anchor.item < 1)
          bad("图片列表位置无效。");
      }
      if (
        b.imageListItem !== undefined ||
        b.imageCrop !== undefined ||
        b.imageWidth !== undefined ||
        b.imageAlign !== undefined
      ) {
        if (b.imageWidth !== undefined) finite(b.imageWidth, 10, 100);
        if (
          b.imageAlign !== undefined &&
          !["left", "right"].includes(b.imageAlign)
        )
          bad("图片对齐方式无效。");
        const meta = assets.find((a) => a.id === b.asset);
        if (b.type === "file" && (!meta || !isSvgAsset(meta)))
          bad("只有图片可以设置裁剪、宽度和对齐方式。");
      }
      if (!assetIds.has(b.asset)) bad("附件引用不存在。");
      if (b.type === "image") {
        const mime = assets.find((a) => a.id === b.asset).mime;
        if (!isRasterMime(mime) && !isHeifMime(mime))
          bad("图片格式不支持安全预览。");
      }
    } else bad("不支持此内容类型，不能丢弃后保存。");
  }
  const notes = list(p.notes, embedded ? 100 : LIBRARY_COLLECTION_ITEMS);
  const blocksById = new Map(blocks.map((b) => [b.id, b]));
  for (const entry of notes) {
    const n = record(entry);
    for (const time of [n.createdAt, n.editedAt])
      if (time !== undefined && !isNoteTime(time)) bad("文稿时间无效。");
    if (n.collection !== undefined) validateCollection(n.collection);
    if (n.indexView !== undefined) id(n.indexView);
    if (n.columnRows !== undefined) {
      const seen = new Set<string>();
      for (const row of list(n.columnRows, LIBRARY_COLLECTION_ITEMS)) {
        if (list(row, LIBRARY_COLLECTION_ITEMS).length < 2)
          bad("并排布局需要至少两列。");
        for (const ref of row) {
          id(ref);
          if (seen.has(ref) || seen.size >= LIBRARY_COLLECTION_ITEMS)
            bad("并排布局引用无效。");
          seen.add(ref);
        }
      }
    }
    validateProperties(n.properties);
    if (n.icon !== undefined) {
      const icon = record(n.icon);
      if (icon.type === "emoji") {
        text(icon.value, 64);
        if (
          Array.from(emojiSegments.segment(icon.value)).length !== 1 ||
          !/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(
            icon.value,
          )
        )
          bad("文稿图标需要一个 Emoji。");
      } else if (icon.type === "image") {
        const asset = assets.find((a) => a.id === icon.asset);
        if (
          !asset ||
          !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(
            asset.mime,
          )
        )
          bad("文稿图标图片引用无效。");
      } else bad("不支持此文稿图标类型。");
    }
    if (n.parentId !== undefined) id(n.parentId);
    identity(n.id);
    contentIds.add(n.id);
    validateNoteTitle(n.title);
    const children = list(n.blocks, embedded ? 200 : LIBRARY_COLLECTION_ITEMS);
    if (new Set(children).size !== children.length)
      bad("笔记包含重复内容引用。");
    for (const id of children) {
      const block = blocksById.get(id);
      if (!block) bad("笔记包含无效内容引用。");
      requireNoteBlock(block);
    }
  }
  const byId = new Map(notes.map((n) => [n.id, n]));
  const verified = new Set<string>();
  for (const note of notes) {
    const seen = new Set<string>([note.id]);
    let parent = note.parentId;
    while (parent !== undefined && !verified.has(parent)) {
      if (seen.has(parent)) bad("文稿层级不能循环引用。");
      seen.add(parent);
      const ancestor = byId.get(parent);
      if (!ancestor) bad("父文稿已不存在。");
      parent = ancestor.parentId;
    }
    for (const id of seen) verified.add(id);
  }
  const board = record(p.board);
  identity(board.id);
  for (const entry of list(board.placements)) {
    const place = record(entry);
    identity(place.id);
    if (!contentIds.has(place.content)) bad("摆放引用不存在。");
    finite(place.x, -1e6, 1e6);
    finite(place.y, -1e6, 1e6);
    const isShape = blocks.some(
      (b) => b.id === place.content && b.type === "shape",
    );
    finite(place.width, isShape ? 16 : 160, 1600);
    if (place.height !== undefined)
      finite(place.height, isShape ? 16 : 120, 2400);
    if (place.locked !== undefined && typeof place.locked !== "boolean")
      bad("锁定状态无效。");
    if (place.group !== undefined) id(place.group);
  }
  if (board.connectors !== undefined)
    for (const entry of list(board.connectors, 400)) {
      const c = record(entry);
      identity(c.id);
      const point = (v: unknown) => {
        const p = record(v);
        finite(p.x, -1e6, 1e6);
        finite(p.y, -1e6, 1e6);
      };
      const color = (v: unknown) => {
        if (typeof v !== "string" || !/^#[a-fA-F0-9]{6}$/.test(v))
          bad("连接颜色无效。");
      };
      for (const endpoint of [c.from, c.to]) {
        const e = record(endpoint);
        if (!["n", "e", "s", "w"].includes(e.side)) bad("连接端点无效。");
        if (e.point !== undefined) {
          if (e.placement !== undefined || e.anchor !== undefined)
            bad("端点不能同时绑定与自由定位。");
          point(e.point);
        } else if (
          !board.placements.some((p: Placement) => p.id === e.placement)
        )
          bad("连接端点无效。");
        if (e.anchor !== undefined) {
          const anchor = record(e.anchor);
          finite(anchor.x, 0, 1);
          finite(anchor.y, 0, 1);
        }
      }
      if (
        !["curve", "elbow", "rounded", "straight"].includes(c.routing) ||
        !["solid", "dashed", "dotted"].includes(c.style) ||
        typeof c.startArrow !== "boolean" ||
        typeof c.endArrow !== "boolean"
      )
        bad("连接样式无效。");
      for (const end of ["startHead", "endHead"])
        if (c[end] !== undefined && !CANVAS_HEADS.includes(c[end]))
          bad("端点标记无效。");
      if (c.color !== undefined) color(c.color);
      if (c.opacity !== undefined) finite(c.opacity, 0, 1);
      if (c.width !== undefined) finite(c.width, 1, 8);
      for (const flag of ["locked", "lineJumps", "aboveShapes"])
        if (c[flag] !== undefined && typeof c[flag] !== "boolean")
          bad("连接开关无效。");
      if (c.waypoints !== undefined) list(c.waypoints, 32).forEach(point);
      if (c.labelStyle !== undefined) {
        const l = record(c.labelStyle);
        if (l.color !== undefined) color(l.color);
        if (l.size !== undefined) finite(l.size, 10, 48);
        for (const flag of ["bold", "italic", "underline", "strike"])
          if (l[flag] !== undefined && typeof l[flag] !== "boolean")
            bad("文字格式无效。");
        if (
          l.align !== undefined &&
          !["left", "center", "right"].includes(l.align)
        )
          bad("文字对齐无效。");
        if (l.link !== undefined) {
          text(l.link, 2048);
          if (l.link && !/^https?:\/\/[^\s]+$/.test(l.link))
            bad("链接仅支持 HTTP / HTTPS。");
        }
      }
      text(c.label, 200);
    }
  const result = (clone ? structuredClone(p) : p) as CanvasDocument;
  if (!embedded) validatedBytes.set(result, bytes);
  return result;
}
export type CanvasCommand =
  | {
      type: "create_note";
      note: CanvasNote;
      block: Extract<CanvasBlock, { type: "markdown" }>;
      placement: Placement;
    }
  | { type: "set_markdown"; id: string; source: string; editedAt?: string }
  | ReplaceImage
  | { type: "set_image_align"; id: string; align: "left" | "center" | "right" }
  | { type: "set_image_crop"; id: string; crop: ImageCrop | null }
  | { type: "set_image_list_item"; id: string; anchor: ImageListItem | null }
  | { type: "set_image_width"; id: string; width: number | null }
  | { type: "set_image_caption"; id: string; caption: string }
  | { type: "add_note"; note: CanvasNote }
  | { type: "delete_note"; id: string }
  | { type: "restore_note"; entry: TrashedNotes }
  | { type: "move_note"; id: string; parentId: string | null; before?: string }
  | {
      type: "set_note_icon";
      id: string;
      icon: NoteIcon | null;
      asset?: CanvasAsset;
    }
  | {
      type: "set_collection";
      id: string;
      blockId?: string;
      settings: CollectionSettings;
    }
  | { type: "set_index_view"; id: string; target: string | null }
  | RecordTextChange
  | {
      type: "set_records";
      id: string;
      blockId: string;
      records: CollectionRecords;
    }
  | { type: "set_note_properties"; id: string; properties: NoteProperty[] }
  | { type: "rename_note"; id: string; title: string }
  | {
      type: "set_note_blocks";
      id: string;
      blocks: string[];
      columnRows?: string[][];
    }
  | { type: "set_shape_text"; id: string; text: string }
  | { type: "set_shape"; block: Extract<CanvasBlock, { type: "shape" }> }
  | { type: "set_canvas"; block: EmbeddedCanvasBlock }
  | { type: "set_interactive"; id: string; program: InteractiveProgram }
  | { type: "connect"; connector: CanvasConnector }
  | { type: "set_connector_label"; id: string; label: string }
  | { type: "update_connector"; connector: CanvasConnector }
  | { type: "remove_connector"; id: string }
  | {
      type: "reorder_connector";
      id: string;
      position: "front" | "back" | "forward" | "backward";
    }
  | {
      type: "reorder";
      id: string;
      position: "front" | "back" | "forward" | "backward";
    }
  | {
      type: "set_placement";
      id: string;
      locked?: boolean;
      group?: string | null;
    }
  | { type: "move"; id: string; x: number; y: number }
  | { type: "resize"; id: string; width: number; height?: number }
  | { type: "remove_placement"; id: string }
  | { type: "duplicate_placement"; id: string; newId: string }
  | { type: "place"; placement: Placement }
  | {
      type: "add_block";
      block: CanvasBlock;
      asset?: CanvasAsset;
      placement?: Placement;
      noteId?: string;
    };
/** The flat block order remains authoritative, including edits from older clients. */
export function noteColumnRows(note: CanvasNote): string[][] {
  if (!note.columnRows?.length) return [];
  const owner = new Map<string, string[]>();
  for (const group of note.columnRows)
    for (const ref of group) owner.set(ref, group);
  const result: string[][] = [];
  let current: string[] = [];
  let last: string[] | undefined;
  for (const ref of note.blocks) {
    const group = owner.get(ref);
    if (group !== last) current = [];
    last = group;
    if (!group) continue;
    current.push(ref);
    if (current.length === 2) result.push(current);
  }
  return result;
}

/** Call after removing or moving block references, never on read. */
export function clearMissingView(note: CanvasNote) {
  if (note.columnRows) {
    const groups = noteColumnRows(note);
    if (groups.length) note.columnRows = groups;
    else delete note.columnRows;
  }
  if (
    note.indexView &&
    note.indexView !== "children" &&
    !note.blocks.includes(note.indexView)
  )
    delete note.indexView;
}

/** Only a new or changed definition must compile. Unrelated edits, including
 * edits in an embedded scene, must leave unreadable blocks untouched. */
export function validateInteractiveEdits(
  before: CanvasDocument | undefined,
  after: CanvasDocument,
) {
  const previous = new Map(before?.blocks.map((b) => [b.id, b]));
  for (const block of after.blocks) {
    if (block.type !== "canvas" && block.type !== "interactive") continue;
    const old = previous.get(block.id);
    if (block.type === "canvas") {
      validateInteractiveEdits(
        old?.type === "canvas" ? old.scene : undefined,
        block.scene,
      );
    } else if (
      old?.type !== "interactive" ||
      JSON.stringify(old.program) !== JSON.stringify(block.program)
    ) {
      parseInteractiveProgram(block.program);
    }
  }
}

/** Atomic local transaction. This revision is not a CRDT frontier or cloud version. */
export function applyCanvasCommands(
  document: CanvasDocument,
  baseRevision: number,
  commands: CanvasCommand[],
): CanvasDocument {
  if (document.revision !== baseRevision)
    bad("文档已经改变，请重新读取后应用。");
  if (!commands.length || commands.length > 600) bad("修改数量无效。");
  if (commands.every((command) => command.type === "replace_image")) {
    return validateCanvasDocument(
      { ...replaceImages(document, commands), revision: document.revision + 1 },
      false,
    );
  }
  // Text edits keep unrelated blocks/programs stable for the renderer and Undo.
  // Still run the full validator, including size limits and embedded programs.
  if (commands.every((command) => command.type === "set_markdown")) {
    const replacements = new Map<string, CanvasBlock>();
    for (const command of commands) {
      const block = document.blocks.find((b) => b.id === command.id);
      if (block?.type !== "markdown") bad("文本块已不存在。");
      replacements.set(command.id, {
        ...block!,
        source: command.source,
      } as CanvasBlock);
    }
    return validateCanvasDocument(
      {
        ...document,
        revision: document.revision + 1,
        blocks: document.blocks.map(
          (block) => replacements.get(block.id) ?? block,
        ),
      },
      false,
    );
  }
  const next = structuredClone(document);
  for (const command of commands) {
    const place = () =>
      next.board.placements.find(
        (p) => p.id === ("id" in command ? command.id : ""),
      ) ?? bad("摆放已不存在。");
    switch (command.type) {
      case "set_interactive": {
        const block = next.blocks.find((b) => b.id === command.id);
        if (block?.type !== "interactive") bad("交互块已不存在。");
        if (block?.type === "interactive")
          block.program = parseInteractiveProgram(command.program);
        break;
      }
      case "set_canvas": {
        const index = next.blocks.findIndex(
          (b) => b.id === command.block.id && b.type === "canvas",
        );
        if (index < 0) bad("画布块已不存在。");
        next.blocks[index] = command.block;
        next.assets = mergeCanvasAssets(
          next.assets,
          command.block.scene.assets,
        );
        break;
      }
      case "set_shape_text": {
        const block = next.blocks.find((b) => b.id === command.id);
        if (block?.type !== "shape") return bad("形状已不存在。");
        block.text = command.text;
        break;
      }
      case "set_shape": {
        const index = next.blocks.findIndex(
          (b) => b.id === command.block.id && b.type === "shape",
        );
        if (index < 0) bad("形状已不存在。");
        next.blocks[index] = command.block;
        break;
      }
      case "connect":
        (next.board.connectors ??= []).push(command.connector);
        break;
      case "set_connector_label": {
        const link = next.board.connectors?.find((c) => c.id === command.id);
        if (!link) return bad("连接已不存在。");
        link.label = command.label;
        break;
      }
      case "update_connector": {
        const index =
          next.board.connectors?.findIndex(
            (c) => c.id === command.connector.id,
          ) ?? -1;
        if (index < 0) bad("连接已不存在。");
        next.board.connectors![index] = command.connector;
        break;
      }
      case "reorder_connector": {
        const links = next.board.connectors ?? [];
        const index = links.findIndex((c) => c.id === command.id);
        if (
          index < 0 ||
          !["front", "back", "forward", "backward"].includes(command.position)
        )
          bad("连接层级无效。");
        const [item] = links.splice(index, 1);
        if (
          command.position === "front" ||
          (command.position === "forward" && index === links.length)
        )
          item.aboveShapes = true;
        if (
          command.position === "back" ||
          (command.position === "backward" && index === 0)
        )
          delete item.aboveShapes;
        const target =
          command.position === "front"
            ? links.length
            : command.position === "back"
              ? 0
              : command.position === "forward"
                ? Math.min(links.length, index + 1)
                : Math.max(0, index - 1);
        links.splice(target, 0, item);
        break;
      }
      case "remove_connector":
        if (!next.board.connectors?.some((c) => c.id === command.id))
          bad("连接已不存在。");
        next.board.connectors = next.board.connectors!.filter(
          (c) => c.id !== command.id,
        );
        break;
      case "reorder": {
        const p = place();
        const index = next.board.placements.indexOf(p);
        if (
          !["front", "back", "forward", "backward"].includes(command.position)
        )
          bad("层级无效。");
        next.board.placements = next.board.placements.filter(
          (p) => p.id !== command.id,
        );
        const to =
          command.position === "front"
            ? next.board.placements.length
            : command.position === "back"
              ? 0
              : command.position === "forward"
                ? Math.min(next.board.placements.length, index + 1)
                : Math.max(0, index - 1);
        next.board.placements.splice(to, 0, p);
        break;
      }
      case "set_placement": {
        const p = place();
        if (command.locked !== undefined) p.locked = command.locked;
        if (command.group === null) delete p.group;
        else if (command.group !== undefined) p.group = command.group;
        break;
      }
      case "create_note":
        next.notes.push(command.note);
        next.blocks.push(command.block);
        next.board.placements.push(command.placement);
        break;
      case "add_note":
        next.notes.push(command.note);
        break;
      case "set_markdown": {
        const b = next.blocks.find((b) => b.id === command.id);
        if (b?.type !== "markdown") bad("文本块已不存在。");
        (b as Extract<CanvasBlock, { type: "markdown" }>).source =
          command.source;
        break;
      }
      case "replace_image": {
        Object.assign(next, replaceImage(next, command));
        break;
      }
      case "set_image_list_item":
      case "set_image_align":
      case "set_image_crop":
      case "set_image_width": {
        const block = next.blocks.find((b) => b.id === command.id);
        if (block?.type !== "image" && block?.type !== "file")
          return bad("图片块已不存在。");
        if (command.type === "set_image_list_item") {
          if (!command.anchor) delete block.imageListItem;
          else block.imageListItem = { ...command.anchor };
        } else if (command.type === "set_image_align") {
          if (command.align === "center") delete block.imageAlign;
          else block.imageAlign = command.align;
        } else if (command.type === "set_image_crop") {
          if (command.crop === null) delete block.imageCrop;
          else block.imageCrop = { ...command.crop };
        } else if (command.width === null) delete block.imageWidth;
        else block.imageWidth = command.width;
        break;
      }
      case "set_image_caption": {
        const index = next.blocks.findIndex((b) => b.id === command.id);
        next.blocks[index] = withImageCaption(
          next.blocks[index],
          command.caption,
        );
        break;
      }
      case "set_note_icon": {
        const note =
          next.notes.find((n) => n.id === command.id) ?? bad("文稿已不存在。");
        const previous =
          note.icon?.type === "image" ? note.icon.asset : undefined;
        if (command.asset) next.assets.push(command.asset);
        if (command.icon) note.icon = structuredClone(command.icon);
        else delete note.icon;
        if (
          previous &&
          !next.notes.some(
            (n) => n.icon?.type === "image" && n.icon.asset === previous,
          ) &&
          !next.blocks.some((b) => blockAssetIds(b).includes(previous))
        )
          next.assets = next.assets.filter((a) => a.id !== previous);
        break;
      }
      case "set_index_view":
      case "set_collection": {
        const note =
          next.notes.find((n) => n.id === command.id) ?? bad("文稿已不存在。");
        const target =
          command.type === "set_index_view" ? command.target : command.blockId;
        const block =
          target && target !== "children"
            ? next.blocks.find(
                (b) => b.id === target && note.blocks.includes(b.id),
              )
            : undefined;
        if (
          target &&
          target !== "children" &&
          !(command.type === "set_index_view" && block?.type === "canvas") &&
          !isCollectionBlock(block)
        )
          bad("文稿视图已不存在。");
        if (command.type === "set_index_view") {
          // Some older pages only have the "children" marker. Keep that
          // collection reachable after another view becomes the default.
          if (note.indexView === "children" && command.target !== "children")
            note.collection ??= defaultCollection();
          if (command.target) note.indexView = command.target;
          else delete note.indexView;
        } else if (block?.type === "markdown")
          block.collection = structuredClone(command.settings);
        else note.collection = structuredClone(command.settings);
        break;
      }
      case "set_record_text": {
        const block = next.blocks.find((b) => b.id === command.blockId);
        if (!isCollectionBlock(block) || !block.records)
          throw Error("普通集合已不存在。");
        block.records = replaceRecordText(block.records, command);
        block.source = recordSource(block.records);
        break;
      }
      case "set_records": {
        const owner = next.notes.find((n) => n.id === command.id);
        const block = next.blocks.find((b) => b.id === command.blockId);
        if (
          !owner?.blocks.includes(command.blockId) ||
          !isCollectionBlock(block) ||
          !block.records
        )
          throw Error("普通集合已不存在。");
        block.records = structuredClone(command.records);
        block.source = recordSource(command.records);
        break;
      }
      case "set_note_properties": {
        const note =
          next.notes.find((n) => n.id === command.id) ?? bad("文稿已不存在。");
        if (command.properties.length)
          note.properties = structuredClone(command.properties);
        else delete note.properties;
        break;
      }
      case "rename_note": {
        const n =
          next.notes.find((n) => n.id === command.id) ?? bad("笔记已不存在。");
        n.title = command.title;
        break;
      }
      case "move_note": {
        const note =
          next.notes.find((n) => n.id === command.id) ?? bad("文稿已不存在。");
        if (
          command.parentId &&
          noteSubtreeIds(next.notes, note.id).has(command.parentId)
        )
          bad("不能移入自身或子文稿。");
        if (command.parentId === null) delete note.parentId;
        else note.parentId = command.parentId;
        const before =
          command.before && next.notes.find((n) => n.id === command.before);
        if (
          command.before &&
          (!before ||
            before.id === note.id ||
            before.parentId !== note.parentId)
        )
          bad("目标顺序不是同级文稿。");
        next.notes = next.notes.filter((n) => n.id !== note.id);
        const index = before ? next.notes.indexOf(before) : next.notes.length;
        next.notes.splice(index, 0, note);
        break;
      }
      case "restore_note":
        restoreNoteTree(next, command.entry);
        break;
      case "delete_note": {
        const note =
          next.notes.find((n) => n.id === command.id) ?? bad("文稿已不存在。");
        const deletedNotes = noteSubtreeIds(next.notes, note.id);
        const deletedBlocks = new Set(
          next.notes
            .filter((n) => deletedNotes.has(n.id))
            .flatMap((n) => n.blocks),
        );
        const placements = new Set(
          next.board.placements
            .filter((p) => deletedNotes.has(p.content))
            .map((p) => p.id),
        );
        const deletedIcons = next.notes
          .filter((n) => deletedNotes.has(n.id))
          .flatMap((n) => (n.icon?.type === "image" ? [n.icon.asset] : []));
        next.notes = next.notes.filter((n) => !deletedNotes.has(n.id));
        next.board.placements = next.board.placements.filter(
          (p) => !placements.has(p.id),
        );
        if (next.board.connectors)
          next.board.connectors = next.board.connectors.filter(
            (c) =>
              !placements.has(c.from.placement ?? "") &&
              !placements.has(c.to.placement ?? ""),
          );
        const retained = new Set([
          ...next.notes.flatMap((n) => n.blocks),
          ...next.board.placements.map((p) => p.content),
        ]);
        const removed = next.blocks.filter(
          (b) => deletedBlocks.has(b.id) && !retained.has(b.id),
        );
        next.blocks = next.blocks.filter(
          (b) => !removed.some((r) => r.id === b.id),
        );
        const candidateAssets = new Set([
          ...deletedIcons,
          ...removed.flatMap(blockAssetIds),
        ]);
        next.assets = next.assets.filter(
          (a) =>
            !candidateAssets.has(a.id) ||
            next.blocks.some((b) => blockAssetIds(b).includes(a.id)) ||
            next.notes.some(
              (n) => n.icon?.type === "image" && n.icon.asset === a.id,
            ),
        );
        break;
      }
      case "set_note_blocks": {
        const note =
          next.notes.find((n) => n.id === command.id) ?? bad("笔记已不存在。");
        note.blocks = [...command.blocks];
        if (command.columnRows) note.columnRows = command.columnRows;
        clearMissingView(note);
        break;
      }
      case "move":
        Object.assign(place(), { x: command.x, y: command.y });
        break;
      case "resize":
        place().width = command.width;
        if (command.height !== undefined) place().height = command.height;
        break;
      case "remove_placement":
        place();
        next.board.placements = next.board.placements.filter(
          (p) => p.id !== command.id,
        );
        if (next.board.connectors)
          next.board.connectors = next.board.connectors.filter(
            (c) =>
              c.from.placement !== command.id && c.to.placement !== command.id,
          );
        break;
      case "duplicate_placement": {
        const p = place();
        next.board.placements.push({
          ...p,
          id: command.newId,
          x: p.x + 48,
          y: p.y + 48,
        });
        break;
      }
      case "place":
        next.board.placements.push(command.placement);
        break;
      case "add_block":
        next.blocks.push(command.block);
        if (command.asset) next.assets.push(command.asset);
        if (command.placement) next.board.placements.push(command.placement);
        if (command.noteId) {
          const n =
            next.notes.find((n) => n.id === command.noteId) ??
            bad("笔记已不存在。");
          n.blocks.push(command.block.id);
        }
        break;
      default:
        bad("未支持的文档命令。");
    }
  }
  next.revision++;
  const result = parseCanvasDocument(next);
  if (commands.some((c) => c.type === "add_block" || c.type === "set_canvas"))
    validateInteractiveEdits(document, result);
  return result;
}
export function newCanvasId(prefix: string) {
  return `${prefix}_${crypto.randomUUID()}`;
}
export type CanvasResizeDirection =
  "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";
/** World-space delta; the edge opposite the dragged edge remains fixed at limits. */
export function resizeCanvasPlacement(
  placement: Placement,
  measuredHeight: number,
  direction: CanvasResizeDirection,
  dx: number,
  dy: number,
  limits = { minWidth: 160, minHeight: 120, maxWidth: 1600, maxHeight: 2400 },
  preserveAspect = false,
): Pick<Placement, "x" | "y" | "width" | "height"> {
  const clamp = (n: number, min: number, max: number) =>
    Math.max(min, Math.min(max, n));
  const { x, y, width } = placement;
  const height = placement.height ?? measuredHeight;
  const west = direction.includes("w"),
    east = direction.includes("e"),
    north = direction.includes("n"),
    south = direction.includes("s");
  if (preserveAspect && direction.length === 2) {
    const sx = 1 + (west ? -dx : dx) / width;
    const sy = 1 + (north ? -dy : dy) / height;
    const requested = Math.abs(sx - 1) >= Math.abs(sy - 1) ? sx : sy;
    const scale = clamp(
      requested,
      Math.max(limits.minWidth / width, limits.minHeight / height),
      Math.min(
        limits.maxWidth / width,
        limits.maxHeight / height,
        west ? (x + width + 1e6) / width : Infinity,
        north ? (y + height + 1e6) / height : Infinity,
      ),
    );
    return {
      x: west ? x + width * (1 - scale) : x,
      y: north ? y + height * (1 - scale) : y,
      width: width * scale,
      height: height * scale,
    };
  }
  // Coordinates and dimensions are bounded together, preserving the fixed edge.
  const nextWidth = west
    ? clamp(
        width - dx,
        Math.max(limits.minWidth, x + width - 1e6),
        Math.min(limits.maxWidth, x + width + 1e6),
      )
    : east
      ? clamp(width + dx, limits.minWidth, limits.maxWidth)
      : width;
  const nextHeight = north
    ? clamp(
        height - dy,
        Math.max(limits.minHeight, y + height - 1e6),
        Math.min(limits.maxHeight, y + height + 1e6),
      )
    : south
      ? clamp(height + dy, limits.minHeight, limits.maxHeight)
      : placement.height;
  return {
    x: west ? x + width - nextWidth : x,
    y: north ? y + height - nextHeight! : y,
    width: nextWidth,
    ...(nextHeight !== undefined ? { height: nextHeight } : {}),
  };
}
/** Drag creation keeps its starting corner fixed, including reverse drags at limits. */
export function drawCanvasRect(
  start: { x: number; y: number },
  end: { x: number; y: number },
  square = false,
) {
  const dx = end.x - start.x,
    dy = end.y - start.y;
  const length = Math.max(Math.abs(dx), Math.abs(dy));
  const width = Math.max(20, Math.min(1600, square ? length : Math.abs(dx)));
  const height = square ? width : Math.max(20, Math.min(2400, Math.abs(dy)));
  return {
    x: start.x - (dx < 0 ? width : 0),
    y: start.y - (dy < 0 ? height : 0),
    width,
    height,
  };
}
export function screenToWorld(
  camera: CanvasCamera,
  point: { x: number; y: number },
) {
  return {
    x: (point.x - camera.x) / camera.zoom,
    y: (point.y - camera.y) / camera.zoom,
  };
}
export function zoomCanvasAt(
  camera: CanvasCamera,
  zoom: number,
  point: { x: number; y: number },
): CanvasCamera {
  const world = screenToWorld(camera, point),
    z = Math.max(0.2, Math.min(2.5, zoom));
  return { zoom: z, x: point.x - world.x * z, y: point.y - world.y * z };
}
export function createCanvasDocument(): CanvasDocument {
  return parseCanvasDocument({
    schema: "nomi-document-ir/draft-1",
    id: "document.home",
    title: "我的画布",
    revision: 1,
    notes: [
      { id: "note.start", title: "从一张画布开始", blocks: ["text.start"] },
      { id: "note.questions", title: "观察与问题", blocks: ["text.questions"] },
    ],
    blocks: [
      {
        id: "text.start",
        type: "markdown",
        source:
          "## 思考不必排成一条线\n\n这里是一篇完整笔记，旁边可以放图片、附件和交互块。\n\n- 双击空白处，新建一篇笔记\n- 拖动标题栏，重新组织内容\n- 点击编辑，继续写 Markdown 与公式\n\n**把相关的东西放在一起，让理解慢慢生长。**",
      },
      {
        id: "text.questions",
        type: "markdown",
        source:
          "### 调一调右边的温度\n\n温度 $\\tau$ 会改变概率分布：\n\n$$p_i=\\frac{e^{z_i/\\tau}}{\\sum_j e^{z_j/\\tau}}$$\n\n- [ ] 低温时，哪个 token 的概率最高？\n- [ ] 温度变大后，分布如何变化？\n\n在这里写下你的观察。",
      },
      {
        id: "interactive.temperature",
        type: "interactive",
        program: temperatureProgram,
      },
    ],
    assets: [],
    board: {
      id: "board.main",
      placements: [
        { id: "place.start", content: "note.start", x: 0, y: 0, width: 430 },
        {
          id: "place.questions",
          content: "note.questions",
          x: 0,
          y: 410,
          width: 430,
        },
        {
          id: "place.temperature",
          content: "interactive.temperature",
          x: 500,
          y: 0,
          width: 700,
        },
      ],
    },
  });
}
