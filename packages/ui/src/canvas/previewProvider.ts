import { isRasterMime } from "../../../core/src/canvas/raster";
import { delimitedFormat } from "./tableSample";

import type { PreviewProvider } from "../../../core/src/preview";

const types = {
  pdf: "pdf",
  xlsx: "xlsx",
  docx: "docx",
  pptx: "pptx",
  epub: "epub",
  zip: "zip",
  "7z": "7z",
  mp3: "audio",
  wav: "audio",
  m4a: "audio",
  ogg: "audio",
  flac: "audio",
  mp4: "video",
  webm: "video",
  mov: "video",
  m4v: "video",
  gpx: "geo",
  geojson: "geo",
  kml: "geo",
  json: "json",
  md: "markdown",
  markdown: "markdown",
  txt: "text",
  log: "text",
} as const;
const mimeTypes: Record<string, keyof typeof types> = {
  "application/pdf": "pdf",
  "text/markdown": "md",
  "application/json": "json",
  "application/geo+json": "geojson",
  "application/gpx+xml": "gpx",
  "application/vnd.google-earth.kml+xml": "kml",
  "application/zip": "zip",
  "application/x-7z-compressed": "7z",
  "application/epub+zip": "epub",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "docx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation":
    "pptx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
};
type Kind =
  (typeof types)[keyof typeof types] | "code" | "CSV" | "TSV" | "image";
export const fileProvider: PreviewProvider<
  { name: string; mime: string; bytes: number },
  Kind
> = {
  resolve(meta) {
    const format = delimitedFormat(meta);
    if (format) return format;
    const mime = meta.mime.toLowerCase().split(";")[0].trim();
    const ext = meta.name.includes(".")
      ? meta.name.split(".").at(-1)!.toLowerCase()
      : "";
    if (isRasterMime(mime) || /^(png|jpe?g|gif|webp|avif)$/.test(ext))
      return "image";
    const kind = Object.hasOwn(types, ext)
      ? types[ext as keyof typeof types]
      : types[mimeTypes[mime]];
    if (kind === "audio" || kind === "video") return kind;
    if (mime.startsWith("audio/")) return "audio";
    if (ext === "ts" && mime === "video/mp2t")
      return meta.bytes <= 256 * 1024 ? "code" : undefined;
    if (mime.startsWith("video/")) return "video";
    if (kind && !["json", "markdown", "text", "geo"].includes(kind))
      return kind;
    if (meta.bytes > (kind === "geo" ? 1024 : 256) * 1024) return;
    if (kind) return kind;
    if (
      /^(js|jsx|ts|tsx|py|rb|rs|go|swift|java|sh|bash|sql|yaml|yml|xml|css|cpp|c|cs|php|kt|toml|ini|mdx|r)$/.test(
        ext,
      ) ||
      /\/(javascript|xml|yaml)$/.test(mime)
    )
      return "code";
    if (mime === "text/plain") return "text";
  },
};
