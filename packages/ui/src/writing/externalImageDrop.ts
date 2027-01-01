import {
  assetExtension,
  CANVAS_ASSET_BYTES,
  isHeifMime,
  isRasterMime,
  rasterMime,
} from "@nomi/core";

// Read only the source of a single dragged image. A template keeps the markup
// inert, including srcset, scripts and other resources. Never fetch the link
// wrapping an image or the URL of an ordinary dragged bookmark.
function imageSource(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const images = template.content.querySelectorAll("img");
  if (images.length !== 1 || template.content.textContent?.trim()) return;
  return images[0].getAttribute("src")?.trim();
}

export function externalDrop(data: DataTransfer, drop: boolean) {
  // The protected drag store can advertise Files without exposing any MIME
  // types. Only read files and HTML at drop, preferring the actual originals.
  const files = drop ? Array.from(data.files) : [];
  const hasFiles = drop ? files.length > 0 : data.types.includes("Files");
  if (!hasFiles) {
    if (!window.nomiPreview || !data.types.includes("text/html")) return;
    const src = drop ? imageSource(data.getData("text/html")) : undefined;
    if (drop && !src) return;
    return { files, images: 1, listCandidate: true, web: true, src };
  }

  const types = drop
    ? files.map((file) => file.type)
    : Array.from(data.items)
        .filter((item) => item.kind === "file")
        .map((item) => item.type);
  let unknown = !types.length;
  const listCandidate = types.every((type) => {
    const mime = type.toLowerCase();
    if (!mime || mime === "application/octet-stream") {
      unknown = true;
      return true;
    }
    return (
      isRasterMime(mime) ||
      mime === "image/svg+xml" ||
      (!!window.nomiPreview?.heic && isHeifMime(mime))
    );
  });
  return {
    files,
    images: listCandidate && !unknown ? types.length : 0,
    listCandidate,
    web: false,
  };
}

// Called synchronously from a trusted drop while the desktop preview bridge
// has user activation. It enforces public HTTPS, redirect and size limits.
export async function droppedWebImage(src: string): Promise<File[]> {
  try {
    let bytes: Uint8Array;
    if (/^data:image\/(png|jpeg|gif|webp|avif);base64,/i.test(src)) {
      if (src.length > (CANVAS_ASSET_BYTES * 4) / 3 + 64) throw Error();
      bytes = Uint8Array.from(atob(src.slice(src.indexOf(",") + 1)), (c) =>
        c.charCodeAt(0),
      );
    } else {
      if (!/^https:\/\//i.test(src)) throw Error();
      const result = await window.nomiPreview!.load(src);
      if (!isRasterMime(result.mime)) throw Error();
      bytes = result.bytes;
    }
    const mime = rasterMime(bytes);
    if (!mime || !isRasterMime(mime) || bytes.length > CANVAS_ASSET_BYTES)
      throw Error();
    return [
      new File([new Uint8Array(bytes)], "image." + assetExtension(mime), {
        type: mime,
      }),
    ];
  } catch {
    throw Error("无法读取网页图片，请将图片保存到本机后再拖入。");
  }
}
