import { randomUUID } from "node:crypto";
import { zipSync, strToU8, type Zippable } from "fflate";
import { xml, type Chapter } from "./markup";

export const faces = ["Regular", "Bold", "Italic", "BoldItalic"];
export type Fonts = { license: string; files: Record<string, Uint8Array> };
export type Figure = { mime: string; bytes: Uint8Array };
export function inline(mime: string, bytes: Uint8Array) {
  return `data:${mime};base64,${Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64")}`;
}
function style(fonts: Fonts, book: boolean) {
  return (
    faces
      .map((face) => {
        const name = "Spectral-" + face + ".ttf";
        const url = book
          ? "fonts/" + name
          : inline("font/ttf", fonts.files[name]);
        return `@font-face{font-family:Spectral;font-style:${face.includes("Italic") ? "italic" : "normal"};font-weight:${face.includes("Bold") ? 700 : 400};src:url("${url}") format("truetype")}`;
      })
      .join("\n") +
    `
body{font-family:Spectral,"PingFang SC","Noto Sans CJK SC",sans-serif;line-height:1.6;max-width:36em;margin:auto;overflow-wrap:anywhere;${book ? "" : "font-size:18px;padding:2.5em 1.3em;color:#262626;background:white;"}}
h1,h2,h3,h4,h5,h6{font-weight:700;line-height:1.23;margin:1.15em 0 .42em;break-after:avoid;page-break-after:avoid}
h1{font-size:1.78em;margin:0 0 .65em}h2{font-size:1.56em}h3{font-size:1.33em}
p,ul,ol,li,pre,blockquote{margin:0 0 .85em;orphans:2;widows:2}ul,ol{padding-left:1.4em}
blockquote{border-left:3px solid #999;padding-left:1em}
pre,code{font: .9em/1.5 monospace;white-space:pre-wrap}pre{padding:.8em;background:rgba(128,128,128,.1)}
pre code{font-size:1em}a{color:#3e6fae}table{border-collapse:collapse;width:100%;font-size:.9em;margin-bottom:1em}
th,td{padding:.35em .5em;text-align:left;border:1px solid #aaaaaa}tr{break-inside:avoid}
.row{margin:.55em auto;text-align:center;page-break-inside:avoid;break-inside:avoid}
figure{display:inline-block;vertical-align:top;margin:0;padding:0;box-sizing:border-box;page-break-inside:avoid;break-inside:avoid}
figure+figure{padding-left:.5em}figcaption{font-size:.84em;margin-top:.28em;text-align:center;opacity:.8}
img{display:block;width:100%;max-width:100%;height:auto;max-height:78vh;object-fit:contain}
footer{margin-top:3em;text-align:center;font-size:.8em}
@media screen and (max-width:32em){.row{break-inside:auto;page-break-inside:auto}figure{display:block;width:100%!important;margin:.5em auto;padding:0!important}}
@media print{body{max-width:none;padding:0;font-size:11.5pt}img{max-height:220mm}h1,h2,h3{break-after:avoid}a{color:inherit}}
`
  );
}
export function standalone(title: string, article: string, fonts: Fonts) {
  const policy =
    "default-src 'none'; style-src 'unsafe-inline'; img-src data: 'self'; font-src data:; base-uri 'none'; form-action 'none'";
  return `<!doctype html><html lang="zh-Hans"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${xml(title)}</title><style>/* ${fonts.license} */\n${style(fonts, false)}</style></head><body>${article}</body></html>`;
}

export function epub(
  title: string,
  article: string,
  chapters: Chapter[],
  fonts: Fonts,
  images: Map<string, Figure>,
) {
  const id = "urn:uuid:" + randomUUID();
  const files: Zippable = {
    mimetype: [strToU8("application/epub+zip"), { level: 0 }],
    "META-INF/container.xml": strToU8(
      '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    ),
    "META-INF/com.apple.ibooks.display-options.xml": strToU8(
      '<display_options><platform name="*"><option name="specified-fonts">true</option></platform></display_options>',
    ),
  };
  const manifest: string[] = [];
  function add(
    key: string,
    path: string,
    mime: string,
    data: string | Uint8Array,
    props = "",
  ) {
    const bytes = typeof data === "string" ? strToU8(data) : data;
    files["EPUB/" + path] = mime.startsWith("image/")
      ? [bytes, { level: 0 }]
      : bytes;
    manifest.push(
      `<item id="${key}" href="${path}" media-type="${mime}"${props ? ` properties="${props}"` : ""}/>`,
    );
  }
  function page(name: string, label: string, body: string, props = "") {
    add(
      name,
      name + ".xhtml",
      "application/xhtml+xml",
      `<!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-Hans" lang="zh-Hans"><head><title>${xml(label)}</title><link href="reading.css" rel="stylesheet" type="text/css"/></head><body>${body}</body></html>`,
      props,
    );
  }
  const toc = chapters.length ? chapters : [{ id: "start", title }];
  page(
    "nav",
    "目录",
    `<nav epub:type="toc"><h1>目录</h1><ol>${toc.map((c) => `<li><a href="article.xhtml#${c.id}">${xml(c.title)}</a></li>`).join("")}</ol></nav>`,
    "nav",
  );
  page(
    "article",
    title,
    article +
      '<footer><a href="nav.xhtml">目录</a> · <a href="license.xhtml">Spectral 字体许可</a></footer>',
    article.includes("<math ") ? "mathml" : "",
  );
  page(
    "license",
    "Spectral",
    `<h1>Spectral</h1><pre>${xml(fonts.license)}</pre>`,
  );
  add("styles", "reading.css", "text/css", style(fonts, true));
  for (const [name, data] of Object.entries(fonts.files))
    add(name.split(".")[0], "fonts/" + name, "font/ttf", data);
  let index = 0;
  for (const [path, image] of images)
    add("image" + ++index, path, image.mime, image.bytes);
  files["EPUB/book.opf"] = strToU8(
    `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">${id}</dc:identifier><dc:title>${xml(title)}</dc:title><dc:language>zh-Hans</dc:language><meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, "Z")}</meta></metadata><manifest>${manifest.join("")}</manifest><spine><itemref idref="article"/><itemref idref="nav" linear="no"/><itemref idref="license" linear="no"/></spine></package>`,
  );
  return zipSync(files);
}
