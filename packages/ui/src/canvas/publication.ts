import { slideLayout, type Slide } from "./slide";
// Read only the requested XML parts. Never extract paths onto disk or load relationships over the network.
const utf8 = new TextDecoder("utf-8", { fatal: true });
const maxPart = 3 * 1024 * 1024;
export function zipDirectory(buffer: ArrayBuffer) {
  const view = new DataView(buffer),
    u16 = (p: number) => view.getUint16(p, true),
    u32 = (p: number) => view.getUint32(p, true);
  let end = buffer.byteLength - 22;
  while (
    end >= Math.max(0, buffer.byteLength - 65557) &&
    (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== buffer.byteLength)
  )
    end--;
  if (
    end < Math.max(0, buffer.byteLength - 65557) ||
    u16(end + 4) ||
    u16(end + 6) ||
    u16(end + 10) > 4096
  )
    throw Error();
  const entries = new Map<
    string,
    {
      size: number;
      bytes: () => Promise<Uint8Array<ArrayBuffer>>;
      read: () => Promise<string>;
    }
  >();
  let at = u32(end + 16),
    names = 0;
  for (let i = 0; i < u16(end + 10); i++) {
    if (u32(at) !== 0x02014b50) throw Error();
    const flags = u16(at + 8),
      method = u16(at + 10),
      compressed = u32(at + 20),
      size = u32(at + 24),
      len = u16(at + 28),
      offset = u32(at + 42);
    names += len;
    if (names > 512 * 1024 || len > 4096) throw Error();
    const path = utf8.decode(new Uint8Array(buffer, at + 46, len));
    if (entries.has(path)) throw Error();
    entries.set(path, {
      size,
      async read() {
        return utf8.decode(await this.bytes());
      },
      async bytes() {
        if (flags & 1 || size > maxPart || u32(offset) !== 0x04034b50)
          throw Error();
        const start = offset + 30 + u16(offset + 26) + u16(offset + 28);
        const bytes = new Uint8Array(buffer, start, compressed);
        if (method === 0 && compressed === size) return bytes;
        if (method !== 8) throw Error();
        const reader = new Blob([bytes])
          .stream()
          .pipeThrough(new DecompressionStream("deflate-raw"))
          .getReader();
        const out = new Uint8Array(size);
        let n = 0;
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            out.set(value, n);
            n += value.length;
          }
        } finally {
          void reader.cancel().catch(() => {});
        }
        if (n !== size) throw Error();
        return out;
      },
    });
    at += 46 + len + u16(at + 30) + u16(at + 32);
    if (at > end) throw Error();
  }
  return entries;
}
export function xml(text: string) {
  if (
    /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text) ||
    text.split("<", 100001).length > 100000
  )
    throw Error();
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.querySelector("parsererror")) throw Error();
  return doc;
}
export const elements = (root: Document | Element, name: string) =>
  Array.from(root.getElementsByTagNameNS("*", name));
const attr = (el: Element, name: string) => el.getAttribute(name) ?? "";
const text = (el: Element, tag: string) =>
  elements(el, tag)
    .map((x) => x.textContent)
    .join("");
function resolve(base: string, ref: string) {
  const url = new URL(ref, "https://local.invalid/" + base);
  if (url.origin !== "https://local.invalid") throw Error();
  return decodeURIComponent(url.pathname.slice(1));
}
export type Page = { label: string; read: () => Promise<string[][] | Slide> };
export async function publication(blob: Blob, kind: string): Promise<Page[]> {
  const entries = zipDirectory(await blob.arrayBuffer());
  const part = async (name: string) => xml(await entries.get(name)!.read());
  if (kind === "zip")
    return [
      {
        label: "ZIP",
        read: async () =>
          Array.from(entries, ([name, e]) => [
            name,
            e.size.toLocaleString() + " B",
          ]),
      },
    ];
  if (kind === "xlsx") {
    const book = await part("xl/workbook.xml");
    const rels = elements(
      await part("xl/_rels/workbook.xml.rels"),
      "Relationship",
    );
    const strings = entries.has("xl/sharedStrings.xml")
      ? elements(await part("xl/sharedStrings.xml"), "si").map((x) =>
          text(x, "t"),
        )
      : [];
    return elements(book, "sheet")
      .slice(0, 100)
      .map((sheet) => ({
        label: attr(sheet, "name"),
        async read() {
          const rel = rels.find((x) => attr(x, "Id") === attr(sheet, "r:id"))!;
          const doc = await part(
            resolve("xl/workbook.xml", attr(rel, "Target")),
          );
          let remaining = maxPart;
          return elements(doc, "row")
            .slice(0, 101)
            .map((r) => {
              const row: string[] = [];
              for (const c of elements(r, "c")) {
                const ref = attr(c, "r").match(/^[A-Z]+/)?.[0];
                const index = ref
                  ? [...ref].reduce(
                      (n, x) => n * 26 + x.charCodeAt(0) - 64,
                      0,
                    ) - 1
                  : row.length;
                const v = text(c, "v"),
                  type = attr(c, "t");
                if (index < 33) {
                  const value =
                    type === "s"
                      ? (strings[Number(v)] ?? "")
                      : type === "inlineStr"
                        ? text(c, "t")
                        : v || text(c, "f");
                  if ((remaining -= value.length) < 0) throw Error();
                  row[index] = value;
                }
              }
              return row;
            });
        },
      }));
  }
  let paths: string[];
  let slideSize: Element | undefined;
  if (kind === "epub") {
    const path = attr(
      elements(await part("META-INF/container.xml"), "rootfile")[0],
      "full-path",
    );
    const book = await part(path);
    const items = new Map(
      elements(book, "item").map((x) => [attr(x, "id"), attr(x, "href")]),
    );
    paths = elements(book, "itemref")
      .slice(0, 500)
      .map((x) => resolve(path, items.get(attr(x, "idref"))!));
  } else if (kind === "pptx") {
    const rels = elements(
      await part("ppt/_rels/presentation.xml.rels"),
      "Relationship",
    );
    const slides = new Map(rels.map((r) => [attr(r, "Id"), attr(r, "Target")]));
    const presentation = await part("ppt/presentation.xml");
    slideSize = elements(presentation, "sldSz")[0];
    paths = elements(presentation, "sldId")
      .slice(0, 500)
      .map((s) =>
        resolve("ppt/presentation.xml", slides.get(attr(s, "r:id"))!),
      );
  } else paths = ["word/document.xml"];
  return paths.map((path, i) => ({
    label: String(i + 1),
    async read() {
      const raw = await entries.get(path)!.read();
      const doc = xml(
        kind === "epub" ? raw.replace(/<!DOCTYPE html\s*>/i, "") : raw,
      );
      const body = kind === "epub" ? elements(doc, "body")[0] : doc;
      const nodes =
        kind === "epub"
          ? Array.from(body.querySelectorAll("h1,h2,h3,h4,p,li,pre,blockquote"))
          : elements(body, "p");
      const rows: string[][] = [];
      let remaining = maxPart;
      for (const p of nodes) {
        if (rows.length > 500) break;
        const value = (kind === "epub" ? p.textContent : text(p, "t"))?.trim();
        if (!value) continue;
        if ((remaining -= value.length) < 0) throw Error();
        const style =
          elements(p, "pStyle")[0]?.getAttribute("w:val") ?? p.localName;
        rows.push([
          value,
          /^(heading|title|h[1-4])/i.test(style) ? "heading" : "paragraph",
        ]);
      }
      if (kind === "pptx") {
        // Show a local raster illustration with the slide text. Linked pictures,
        // vector drawings, macros and external relationships are never opened.
        const id = elements(doc, "blip")[0]?.getAttribute("r:embed");
        const relPath = path.replace(/([^/]+)$/, "_rels/$1.rels");
        const relations = entries.has(relPath)
          ? elements(await part(relPath), "Relationship").filter(
              (r) => attr(r, "TargetMode") !== "External",
            )
          : [];
        let image: string | undefined;
        if (id) {
          const rel = relations.find((r) => attr(r, "Id") === id);
          if (rel) {
            const picture = entries.get(resolve(path, attr(rel, "Target")));
            if (picture && picture.size <= maxPart) {
              const bytes = await picture.bytes();
              const mime =
                bytes[0] === 137 && bytes[1] === 80
                  ? "image/png"
                  : bytes[0] === 255 && bytes[1] === 216
                    ? "image/jpeg"
                    : undefined;
              if (mime) {
                const data = await new Promise<string>((ok, fail) => {
                  const reader = new FileReader();
                  reader.onload = () => ok(String(reader.result));
                  reader.onerror = () => fail(Error());
                  reader.readAsDataURL(new Blob([bytes], { type: mime }));
                });
                image = data;
              }
            }
          }
        }
        if (slideSize) {
          const relation = relations.find((r) =>
            attr(r, "Type").endsWith("/slideLayout"),
          );
          const layout = relation
            ? await part(resolve(path, attr(relation, "Target"))).catch(
                () => undefined,
              )
            : undefined;
          const slide = slideLayout(doc, layout, slideSize, image);
          if (slide) return slide;
        }
        if (image) rows.push([image, "picture"]);
      }
      return rows;
    },
  }));
}
