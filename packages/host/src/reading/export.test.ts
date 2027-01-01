import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { strFromU8, strToU8, unzipSync } from "fflate";
import {
  createCanvasDocument,
  type CanvasAsset,
} from "../../../core/src/canvas/index";
import { faces } from "./book";
import { exportReading, type ReadingIO } from "./export";

function fixture() {
  const doc = createCanvasDocument(),
    note = doc.notes[0];
  note.title = "湖边 & Lake";
  doc.notes[1].parentId = note.id;
  doc.blocks[0] = {
    id: note.blocks[0],
    type: "markdown",
    source:
      "## 湖岸\n\n[引用](#nomi-note/document.home/note.questions/inline.block)\n\n[链接](https://example.org/?a=1&b=2)\n\n<script>evil()</script>\n\n[bad](javascript:evil) ![remote](https://example.org/remote.jpg)",
  };
  const data = new Map<string, Uint8Array>();
  const io: ReadingIO = {
    asset: async (a) => data.get(a.id)!,
    fonts: async () => ({
      license: "OFL",
      files: Object.fromEntries(
        faces.map((face) => ["Spectral-" + face + ".ttf", strToU8(face)]),
      ),
    }),
    print: async (html) => {
      expect(html).toContain("Spectral");
      return strToU8("%PDF");
    },
    convert: async () => {
      throw Error("Unexpected conversion");
    },
  };
  function add(name: string, image = false) {
    const bytes = image
      ? Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
          "base64",
        )
      : strToU8("private-" + name);
    const meta: CanvasAsset = {
      id: "asset." + data.size,
      name,
      mime: image ? "image/png" : "text/plain",
      sha256: createHash("sha256").update(bytes).digest("hex"),
      bytes: bytes.length,
    };
    data.set(meta.id, bytes);
    doc.assets.push(meta);
    const id = "block." + meta.id;
    doc.blocks.push(
      image
        ? { id, asset: meta.id, type: "image", caption: "晨光 & 湖岸" }
        : { id, asset: meta.id, type: "file" },
    );
    note.blocks.push(id);
    return meta;
  }
  return { doc, note, io, add };
}

test("single note HTML and EPUB embed local illustrations and omit private state and active content", async () => {
  const { doc, note, io, add } = fixture();
  add("Lake view.png", true);
  const html = await exportReading(doc, note.id, { format: "html" }, io);
  expect(html.name).toBe("湖边 & Lake.html");
  const web = strFromU8(html.bytes);
  expect(web).toContain("data:image/png;base64,");
  expect(web).toContain("font-family:Spectral");
  add("other.txt");
  const book = await exportReading(doc, note.id, { format: "epub" }, io);
  expect(book.name).toBe("湖边 & Lake.epub");
  const files = unzipSync(book.bytes);
  expect(Object.keys(files)[0]).toBe("mimetype");
  expect(strFromU8(files.mimetype)).toBe("application/epub+zip");
  expect(files["EPUB/images/fig1.png"]).toBeDefined();
  expect(strFromU8(files["EPUB/nav.xhtml"])).toContain("湖岸");
  const article = strFromU8(files["EPUB/article.xhtml"]);
  expect(article).toContain("other.txt");
  for (const text of [web, article]) {
    expect(text).toContain("晨光 &amp; 湖岸");
    expect(text).toContain("引用");
    expect(text).toContain('href="https://example.org/?a=1&amp;b=2"');
    expect(text).not.toMatch(
      /<script>|javascript:|remote\.jpg|private-|document\.home|note\.questions|温度/,
    );
  }
});

test("plain MD stays a single file, image packages use portable paths and verified originals", async () => {
  const { doc, note, io, add } = fixture();
  const run = () => exportReading(doc, note.id, { format: "md" }, io);
  const plain = await run();
  expect(plain.name).toBe("湖边 & Lake.md");
  expect(strFromU8(plain.bytes)).not.toContain("#nomi-note");
  add("a (b).png", true);
  const image = unzipSync((await run()).bytes);
  expect(strFromU8(image[plain.name])).toContain("assets/a%20%28b%29.png");
  add("../assets/A.txt");
  add("memo.txt");
  add("MEMO.txt");
  for (const format of ["html", "md"] as const) {
    const result = await exportReading(doc, note.id, { format }, io);
    expect(result.name).toBe("湖边 & Lake.zip");
    const files = unzipSync(result.bytes);
    expect(Object.keys(files)).toHaveLength(5);
    expect(Object.keys(files).every((key) => !key.includes("../"))).toBe(true);
    expect(strFromU8(files["files/MEMO-2.txt"])).toBe("private-MEMO.txt");
    const text = strFromU8(files[note.title + "." + format]);
    expect(text).toContain("files/MEMO-2.txt");
    expect(text).toContain("assets/a%20%28b%29.png");
  }
});
test("originals are opt-in for PDF and EPUB and missing files are never silently skipped", async () => {
  const { doc, note, io, add } = fixture();
  add("private.txt");
  const run = (includeOriginals?: boolean) =>
    exportReading(doc, note.id, { format: "pdf", includeOriginals }, io);
  expect(
    strFromU8(unzipSync((await run(true)).bytes)[note.title + ".pdf"]),
  ).toBe("%PDF");
  io.asset = async () => strToU8("unverified");
  expect((await run()).name).toBe(note.title + ".pdf");
  await expect(run(true)).rejects.toThrow("verification failed");
  add("photo.png", true);
  await expect(run(false)).rejects.toThrow("verification failed");
});
test("static summaries do not carry executable programs", async () => {
  const { doc, note, io } = fixture();
  note.blocks.push("interactive.temperature");
  const result = await exportReading(doc, note.id, { format: "md" }, io);
  expect(result.warnings).toHaveLength(1);
  expect(strFromU8(result.bytes)).toContain("静态摘要");
  expect(strFromU8(result.bytes)).not.toContain("interactive.temperature");
});
