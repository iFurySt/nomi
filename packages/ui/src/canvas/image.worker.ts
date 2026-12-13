import { resizeBitmap } from "./imageResize";
import { canEncodeImage, type ImageSize } from "./imageDimensions";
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
}: {
  blob: Blob;
  rotate: boolean;
  resize?: ImageSize;
  limit: number;
  width: number;
  height: number;
  batch?: boolean;
  preset?: CompressionPreset;
}) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const mime = stillFormat(bytes);
  if (!mime || mime !== blob.type) return send("unsupported");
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
  if (batch) {
    width = bitmap.width;
    height = bitmap.height;
    if (!canEncodeImage(bitmap)) {
      bitmap.close();
      return send("tooLarge");
    }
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
  async function offer(output: Blob, quality: EncodedImage["quality"]) {
    const image = {
      blob: output,
      width: canvas.width,
      height: canvas.height,
      quality,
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
    const output = await canvas.convertToBlob({ type, quality: value });
    if (preset && (output.type !== type || !output.size))
      throw Error("Image encoding failed");
    if (
      output.type !== type ||
      !output.size ||
      output.size > limit ||
      (!rotate && output.size >= blob.size)
    )
      return false;
    if (type === "image/webp" && quality === "lossless") {
      // quality=1 is only lossless in some encoders. Check the actual codec.
      if (!isLosslessWebp(new Uint8Array(await output.arrayBuffer())))
        return false;
    }
    await offer(output, quality);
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
  if (preset?.format !== "webp" && opaque()) {
    await candidate("image/jpeg", "high", 0.93);
    await candidate("image/jpeg", "balanced", 0.84);
  }
  await candidate("image/webp", "high", 0.91);
  await candidate("image/webp", "balanced", 0.83);
  send("done");
}
self.onmessage = (event) => void encode(event.data).catch(() => send("failed"));
