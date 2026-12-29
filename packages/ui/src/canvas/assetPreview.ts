import {
  canvasAssetDigest,
  heicPreviewBlob,
  type CanvasRepository,
} from "@nomi/platform";
import { isSvgAsset, isHeifAsset, type CanvasAsset } from "@nomi/core";
import { rememberDimensions, type ImageSize } from "./imageDimensions";

type Preview = {
  size?: ImageSize;
  url: string;
  blob?: Blob;
  originalUrl?: string;
  previewBytes?: number;
  error?: string;
};
function cost(preview: Preview) {
  return (preview.blob?.size ?? 0) + (preview.previewBytes ?? 0);
}
type Entry = {
  retired?: boolean;
  timer?: ReturnType<typeof setTimeout>;
  listeners: Set<() => void>;
  preview?: Preview;
};

// One verified local original per repository and asset version. A layout edit
// can move an image to a different React parent without changing its bytes.
type Repository = Pick<CanvasRepository, "asset">;
type Cache = {
  entries: Map<string, Entry>;
  idle: Map<string, Entry>;
  bytes: number;
};
const active = new WeakMap<Repository, Cache>();
const maxIdleBytes = 64 * 1024 * 1024;
const maxIdleImages = 64;
const idleTime = 5 * 60 * 1000;

function wake(cache: Cache, key: string, entry: Entry) {
  if (!cache.idle.delete(key)) return;
  clearTimeout(entry.timer);
  cache.bytes -= cost(entry.preview!);
}

function release(cache: Cache, key: string) {
  const entry = cache.entries.get(key);
  if (!entry || entry.listeners.size) return;
  wake(cache, key, entry);
  cache.entries.delete(key);
  if (entry.preview?.url) URL.revokeObjectURL(entry.preview.url);
  if (entry.preview?.originalUrl)
    URL.revokeObjectURL(entry.preview.originalUrl);
}

export function clearAssetPreviews(repository: Repository) {
  const cache = active.get(repository);
  if (!cache) return;
  active.delete(repository);
  for (const key of cache.entries.keys()) release(cache, key);
}

export function assetPreview(
  repository: Repository,
  documentId: string,
  meta: CanvasAsset,
) {
  const { id, sha256, bytes, mime } = meta;
  const svg = isSvgAsset(meta);
  const heif = isHeifAsset(meta) && !!globalThis.window?.nomiPreview?.heic;
  const key = JSON.stringify([documentId, id, sha256, bytes, mime, svg, heif]);

  async function load(entry: Entry) {
    try {
      const blob = await repository.asset(id, sha256);
      if (!blob) throw Error("附件原件暂不可用。");
      if (!entry.listeners.size) return;
      if (blob.size !== bytes || (await canvasAssetDigest(blob)) !== sha256)
        throw Error("附件校验未通过，原件保持不变。");
      if (!entry.listeners.size) return;
      // A failed native decode still leaves the verified original downloadable.
      const display = heif
        ? await heicPreviewBlob(blob).catch(() => undefined)
        : undefined;
      if (!entry.listeners.size) return;
      const original = URL.createObjectURL(
        svg ? blob.slice(0, blob.size, "image/svg+xml") : blob,
      );
      entry.preview = display
        ? {
            blob,
            url: URL.createObjectURL(display),
            originalUrl: original,
            previewBytes: display.size,
          }
        : { blob, url: original };
    } catch (error) {
      entry.preview = {
        url: "",
        error: error instanceof Error ? error.message : "附件原件暂不可用。",
      };
    }
    for (const listener of entry.listeners) listener();
  }

  return {
    // Hand an already hashed worker result directly to the next render.
    prime(blob: Blob, size: ImageSize) {
      const cache = active.get(repository);
      if (!cache || cache.entries.has(key)) return;
      const entry: Entry = {
        listeners: new Set(),
        preview: { blob, size, url: URL.createObjectURL(blob) },
      };
      cache.entries.set(key, entry);
      entry.timer = setTimeout(() => release(cache, key), 1000);
    },
    retire() {
      const cache = active.get(repository);
      const entry = cache?.entries.get(key);
      if (cache && entry) {
        entry.retired = true;
        release(cache, key);
      }
    },
    snapshot: () => active.get(repository)?.entries.get(key)?.preview,
    loaded(url: string, size: ImageSize) {
      const entry = active.get(repository)?.entries.get(key);
      if (!entry?.preview || entry.preview.url !== url || entry.preview.size)
        return;
      rememberDimensions(meta, size);
      entry.preview = { ...entry.preview, size };
      for (const listener of entry.listeners) listener();
    },
    subscribe(listener: () => void) {
      let cache = active.get(repository);
      if (!cache) {
        cache = { entries: new Map(), idle: new Map(), bytes: 0 };
        active.set(repository, cache);
      }
      const { entries } = cache;
      let entry = entries.get(key);
      if (!entry) {
        entry = { listeners: new Set([listener]) };
        entries.set(key, entry);
        void load(entry);
      } else {
        wake(cache, key, entry);
        entry.listeners.add(listener);
      }
      return () => {
        entry.listeners.delete(listener);
        if (entry.listeners.size) return;
        // Let the replacement row subscribe in this commit before releasing.
        queueMicrotask(() => {
          if (entry.listeners.size || entries.get(key) !== entry) return;
          if (cache.idle.has(key)) return;
          // Only keep successfully decoded images. Never retain failures or
          // pending requests, and don't evict an image that's still displayed.
          if (
            entry.retired ||
            active.get(repository) !== cache ||
            !entry.preview?.size ||
            !entry.preview.blob
          ) {
            release(cache, key);
            return;
          }
          cache.idle.set(key, entry);
          cache.bytes += cost(entry.preview);
          entry.timer = setTimeout(() => release(cache, key), idleTime);
          while (cache.bytes > maxIdleBytes || cache.idle.size > maxIdleImages)
            release(cache, cache.idle.keys().next().value!);
        });
      };
    },
  };
}
