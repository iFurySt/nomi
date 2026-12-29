// Display formats. Pixel editing and note icons have narrower capabilities.
const extensions = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
} as const;

type RasterMime = keyof typeof extensions;

export function isRasterMime(mime: string): mime is RasterMime {
  return Object.hasOwn(extensions, mime);
}

// HEIC needs the native decoder. Keep it out of Chromium and remote MIME lists.
export function isHeifMime(mime?: string): mime is "image/heic" | "image/heif" {
  return mime === "image/heic" || mime === "image/heif";
}

export function heifMime(asset: { name: string; mime: string }) {
  const mime = asset.mime.split(";")[0].trim().toLowerCase();
  if (isHeifMime(mime)) return mime;
  if (!mime || mime === "application/octet-stream") {
    if (/\.heic$/i.test(asset.name)) return "image/heic";
    if (/\.heif$/i.test(asset.name)) return "image/heif";
  }
}

export function isHeifAsset(asset: { name: string; mime: string }) {
  return !!heifMime(asset);
}

export function assetExtension(mime: string) {
  if (isHeifMime(mime)) return mime.slice(6);
  if (isRasterMime(mime)) return extensions[mime];
  if (mime === "application/pdf") return "pdf";
}

// Bound reads even when a file advertises a very large ISO BMFF box.
export const RASTER_HEADER_BYTES = 256;

export function rasterMime(
  bytes: Uint8Array,
  fileSize = bytes.length,
): RasterMime | "image/heic" | "image/heif" | undefined {
  const b = bytes.subarray(0, RASTER_HEADER_BYTES);
  if (b[0] === 255 && b[1] === 216 && b[2] === 255) return "image/jpeg";
  const header = String.fromCharCode(...b);
  if (header.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (header.startsWith("GIF87a") || header.startsWith("GIF89a"))
    return "image/gif";
  if (header.startsWith("RIFF") && header.startsWith("WEBP", 8))
    return "image/webp";
  if (b.length < 16 || !header.startsWith("ftyp", 4)) return;
  const size = new DataView(b.buffer, b.byteOffset, b.length).getUint32(0);
  if (size < 16 || size % 4 || size > fileSize) return;
  // Only the major brand and compatible brands identify AVIF. Offset 12
  // is the minor version. HEIC and MP4 also use ftyp.
  let heic = false;
  for (let i = 8; i + 4 <= Math.min(size, b.length); i += 4) {
    if (i === 12) continue;
    const brand = header.slice(i, i + 4);
    if (brand === "avif" || brand === "avis") return "image/avif";
    if (["heic", "heix", "heim", "heis"].includes(brand)) heic = true;
  }
  if (heic) return "image/heic";
}
