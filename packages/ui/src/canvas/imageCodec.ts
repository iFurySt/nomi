// Inspect container chunks, never search compressed pixels for marker strings.
// A still-frame encoder must not silently flatten an animation.
export function isLosslessWebp(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (
    let i = 12;
    i + 8 <= bytes.length;
    i += 8 + view.getUint32(i + 4, true) + (bytes[i + 4] & 1)
  ) {
    // Extended WebP can have ICC or alpha chunks before the pixels.
    if (view.getUint32(i) === 0x5650384c) return true;
    if (view.getUint32(i) === 0x56503820) return false;
  }
  return false;
}

export function stillFormat(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 16) return;
  const tag = (i: number) => String.fromCharCode(...bytes.subarray(i, i + 4));
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
    return "image/jpeg";
  if (tag(0) === "RIFF" && tag(8) === "WEBP") {
    for (
      let i = 12;
      i + 8 <= bytes.length;
      i += 8 + view.getUint32(i + 4, true) + (bytes[i + 4] & 1)
    ) {
      if (
        tag(i) === "ANIM" ||
        tag(i) === "ANMF" ||
        (tag(i) === "VP8X" && bytes[i + 8] & 2)
      )
        return;
    }
    return "image/webp";
  }
  if (view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a)
    return;
  for (let i = 8; i + 12 <= bytes.length; i += 12 + view.getUint32(i)) {
    if (tag(i + 4) === "acTL") return;
    if (tag(i + 4) === "IDAT") return "image/png";
  }
}

// Rotate JPEGs by composing the EXIF transform, leaving the DCT data intact.
// Preserve mirror states, byte order, and the rest of the camera metadata.
export function rotateJpeg(bytes: Uint8Array<ArrayBuffer>) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let insert = 2;
  for (let i = 2; i + 4 <= bytes.length && bytes[i] === 255;) {
    const marker = bytes[i + 1];
    if (marker === 0xda || marker === 0xd9) break;
    const end = i + 2 + v.getUint16(i + 2);
    if (end <= i + 4 || end > bytes.length) return;
    if (marker === 0xe0) insert = end;
    if (marker === 0xe1 && v.getUint32(i + 4) === 0x45786966) {
      const start = i + 10;
      const le = v.getUint16(start) === 0x4949;
      if (v.getUint16(start + 2, le) !== 42) return;
      const dir = start + v.getUint32(start + 4, le);
      if (dir < start + 8 || dir + 2 > end) return;
      const last = dir + 2 + v.getUint16(dir, le) * 12;
      if (last > end) return;
      for (let entry = dir + 2; entry < last; entry += 12) {
        if (v.getUint16(entry, le) !== 274) continue;
        if (
          v.getUint16(entry + 2, le) !== 3 ||
          v.getUint32(entry + 4, le) !== 1
        )
          return;
        const next = [0, 6, 7, 8, 5, 2, 3, 4, 1][v.getUint16(entry + 8, le)];
        if (!next) return;
        v.setUint16(entry + 8, next, le);
        return new Blob([v], { type: "image/jpeg" });
      }
      return;
    }
    i = end;
  }
  const exif = new Uint8Array([
    255, 225, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1,
    1, 18, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0,
  ]);
  return new Blob([bytes.slice(0, insert), exif, bytes.slice(insert)], {
    type: "image/jpeg",
  });
}

export type CompressionPreset =
  | { format: "png"; quality: "smart" | "lossless" }
  | {
      format: "jpeg" | "webp";
      quality: "high" | "balanced";
    };
export type EncodedImage = {
  blob: Blob;
  thumbnail?: Blob;
  width: number;
  height: number;
  quality: CompressionPreset["quality"];
  qualified?: boolean;
};
export type EncodingResult =
  EncodedImage | "done" | "failed" | "unsupported" | "tooLarge";
