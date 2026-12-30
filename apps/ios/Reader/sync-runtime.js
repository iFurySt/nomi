export function structuredClone(value) {
  return JSON.parse(JSON.stringify(value));
}

export class TextEncoder {
  encode(text) {
    let length = 0;
    for (const ch of text) {
      const code = ch.codePointAt(0);
      length += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
    }
    return { length };
  }
}
