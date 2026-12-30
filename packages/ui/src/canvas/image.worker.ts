import { checkCandidate } from "./imageQuality";
import { encodePng } from "./pngEncoder";
import { resizeBitmap } from "./imageResize";
import {
  canCompressImage,
  canEncodeImage,
  type ImageSize,
} from "./imageDimensions";
import {
  isLosslessWebp,
  rotateJpeg,
  stillFormat,
  type CompressionPreset,
  type EncodedImage,
  type EncodingResult,
} from "./imageCodec";

const send = (result: EncodingResult) => self.postMessage(result);
async function encode({
  blob,
  rotate,
  resize,
  limit,
  width,
  height,
  batch,
  preset,
  heicBytes,
}: {
  blob: Blob;
  rotate: boolean;
  resize?: ImageSize;
  limit: number;
  width: number;
  height: number;
  batch?: boolean;
  preset?: CompressionPreset;
  heicBytes?: number;
}) {
  // A full-size ImageIO PNG is a temporary pixel source. Compare each
  // output to the HEIC original and never offer PNG re-encoding for it.
  const headerOnly = heicBytes !== undefined;
  if (headerOnly && (rotate || resize || blob.type !== "image/png"))
    return send("unsupported");
  const bytes = new Uint8Array(
    await (headerOnly ? blob.slice(0, 32) : blob).arrayBuffer(),
  );
  const mime = headerOnly ? "image/png" : stillFormat(bytes);
  if (!mime || mime !== blob.type) return send("unsupported");
  const fits = rotate || resize ? canEncodeImage : canCompressImage;
  if (mime === "image/png") {
    // Legacy attachments may lack dimensions. Reject oversized IHDRs
    // before the browser allocates a bitmap.
    const header = new DataView(bytes.buffer);
    if (!fits({ width: header.getUint32(16), height: header.getUint32(20) }))
      return send("tooLarge");
  }
  if (rotate && mime === "image/jpeg") {
    const jpeg = rotateJpeg(bytes);
    if (jpeg && jpeg.size <= limit) {
      const check = await createImageBitmap(jpeg);
      const ok = check.width === height && check.height === width;
      check.close();
      if (ok)
        return send({
          blob: jpeg,
          width: height,
          height: width,
          quality: "lossless",
        });
    }
  }
  const bitmap = await createImageBitmap(blob);
  if (batch || headerOnly) {
    width = bitmap.width;
    height = bitmap.height;
  }
  if (!fits(bitmap)) {
    bitmap.close();
    return send("tooLarge");
  }
  if (bitmap.width !== width || bitmap.height !== height) {
    bitmap.close();
    return send("unsupported");
  }
  if (resize) {
    if (
      resize.width > width ||
      resize.height > height ||
      Math.max(resize.width, resize.height) >= Math.max(width, height)
    ) {
      bitmap.close();
      return send("failed");
    }
    let scaled: OffscreenCanvas;
    try {
      scaled = resizeBitmap(bitmap, resize);
    } finally {
      bitmap.close();
    }
    const output = await scaled.convertToBlob({ type: mime, quality: 0.93 });
    if (!output.size || output.type !== mime) return send("failed");
    if (output.size > limit) return send("tooLarge");
    return send({ blob: output, ...resize, quality: "high" });
  }
  const canvas = new OffscreenCanvas(
    rotate ? height : width,
    rotate ? width : height,
  );
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw Error();
  if (rotate) context.setTransform(0, 1, -1, 0, height, 0);
  context.drawImage(bitmap, 0, 0);
  bitmap.close();

  // Avoid a second full-resolution RGBA allocation just to test alpha.
  function opaque() {
    for (let y = 0; y < height; y += 128) {
      const { data } = context!.getImageData(
        0,
        y,
        width,
        Math.min(128, height - y),
      );
      for (let i = 3; i < data.length; i += 4)
        if (data[i] !== 255) return false;
    }
    return true;
  }
  let sentThumbnail = false;
  async function offer(
    output: Blob,
    quality: EncodedImage["quality"],
    qualified?: boolean,
  ) {
    const image = {
      blob: output,
      width: canvas.width,
      height: canvas.height,
      quality,
      qualified,
    };
    if (rotate || preset || sentThumbnail) return send(image);
    // Decode only a thumbnail for each chip.
    const scale = Math.min(1, 120 / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale)),
      h = Math.max(1, Math.round(height * scale));
    const thumb = new OffscreenCanvas(w, h);
    if (batch) {
      // One small original per table row, using the already decoded pixels.
      thumb.getContext("2d")!.drawImage(canvas, 0, 0, w, h);
      sentThumbnail = true;
      return send({ ...image, thumbnail: await thumb.convertToBlob() });
    }
    const bitmap = await createImageBitmap(output, {
      resizeWidth: w,
      resizeHeight: h,
    });
    thumb.getContext("2d")!.drawImage(bitmap, 0, 0);
    bitmap.close();
    send({ ...image, thumbnail: await thumb.convertToBlob() });
  }
  async function candidate(
    type: string,
    quality: EncodedImage["quality"],
    value?: number,
  ) {
    if (
      preset &&
      (type !== "image/" + preset.format || quality !== preset.quality)
    )
      return false;
    const output =
      !rotate && type === "image/png"
        ? await encodePng(
            context!,
            bytes,
            quality === "smart" ? "smart" : "lossless",
          )
        : await canvas.convertToBlob({ type, quality: value });
    if (!output) return false;
    if (preset && (output.type !== type || !output.size))
      throw Error("Image encoding failed");
    if (
      output.type !== type ||
      !output.size ||
      output.size > limit ||
      (!rotate && output.size >= (heicBytes ?? blob.size))
    )
      return false;
    if (type === "image/webp" && quality === "lossless") {
      // quality=1 is only lossless in some encoders. Check the actual codec.
      if (!isLosslessWebp(new Uint8Array(await output.arrayBuffer())))
        return false;
    }
    if (rotate) {
      await offer(output, quality);
      return true;
    }
    const qualified = await checkCandidate(context!, output, quality);
    // An invalid decode or alpha change disqualifies even manual selection.
    // Keep explicit JPEG/WebP choices available for subjective comparison.
    if (qualified === undefined || (type === "image/png" && !qualified))
      return false;
    await offer(
      output,
      quality,
      qualified &&
        !(mime === "image/png" && bytes[24] > 8 && quality !== "lossless"),
    );
    return true;
  }
  if (rotate) {
    if (mime === "image/png" && (await candidate("image/png", "lossless")))
      return;
    if (await candidate("image/webp", "lossless", 1)) return;
    if (mime !== "image/png" && (await candidate("image/png", "lossless")))
      return;
    return send("tooLarge");
  }
  let completed = false;
  let failed = false;
  async function attempt(...args: Parameters<typeof candidate>) {
    try {
      await candidate(...args);
      completed = true;
    } catch (error) {
      // A codec can reject a particular size. Keep other valid choices.
      if (preset) throw error;
      failed = true;
    }
  }
  if ((!preset || preset.format === "jpeg") && opaque()) {
    await attempt("image/jpeg", "high", 0.93);
    await attempt("image/jpeg", "balanced", 0.84);
  }
  // The lossy WebP bitstream only has 14 bits per dimension.
  if (Math.max(width, height) <= 16383) {
    await attempt("image/webp", "high", 0.91);
    await attempt("image/webp", "balanced", 0.83);
  }
  if (
    !headerOnly &&
    mime === "image/png" &&
    (!preset || preset.format === "png")
  ) {
    await attempt("image/png", "smart");
    await attempt("image/png", "lossless");
  }
  // A batch with no smaller option is normal. If every codec threw,
  // let the batch retry this image instead of silently dropping it.
  send(batch && failed && !completed ? "failed" : "done");
}
self.onmessage = (event) => void encode(event.data).catch(() => send("failed"));
