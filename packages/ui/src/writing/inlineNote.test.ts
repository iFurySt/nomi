import { MarkdownManager } from "@tiptap/markdown";
import { expect, it } from "vitest";
import { WritingStarterKit } from "./WritingStarterKit";
import { InlineNote, referenceMarkdown } from "./inlineNote";

const md = new MarkdownManager({ extensions: [WritingStarterKit, InlineNote] });
const attrs = {
  documentId: "doc.a",
  noteId: "note.x",
  id: "ref.1",
  title: "节点 [A] & $ + 📚",
};
const value = referenceMarkdown({ type: "note-reference", ...attrs });
it("keeps inline references between text and other links across Markdown round trips", () => {
  const doc = md.parse("见 " + value + " 后接 [网页](https://example.org)");
  const nodes = doc.content![0].content!;
  expect(nodes[1]).toMatchObject({ type: "inlineNote", attrs });
  expect(nodes[2].text).toBe(" 后接 ");
  expect(nodes[3].marks![0].type).toBe("link");
  expect(md.parse(md.serialize(doc))).toEqual(doc);
});
it("leaves code, external links and unrelated fragments alone", () => {
  for (const source of [
    "`" + value + "`",
    "[外链](https://site.test/#nomi-note/a/b/c)",
    "[目录](#section)",
    "[错误](#nomi-note/a/b/c/d)",
  ]) {
    expect(
      md
        .parse(source)
        .content![0].content!.some((n) => n.type === "inlineNote"),
    ).toBe(false);
  }
});
