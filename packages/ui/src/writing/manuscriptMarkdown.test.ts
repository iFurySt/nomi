import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import { WritingStarterKit } from "./WritingStarterKit";
import { ManuscriptMarkdown } from "./manuscriptMarkdown";
import { BlockMath } from "@tiptap/extension-mathematics";
import { TableKit } from "@tiptap/extension-table";
import { WritingTable } from "./WritingTable";

const md = new ManuscriptMarkdown([
  WritingStarterKit,
  BlockMath,
  TableKit.configure({ table: false }),
  WritingTable,
]);
describe("manuscript line endings", () => {
  it.each([
    "A\nB",
    "A\n\nB",
    "A\n\n\nB",
    "A\n\n\n\nB",
    "\nA",
    "A\n",
    "A\n\n",
    "\n\nA\n\n",
    "\n",
    "\n\n",
    "A\r\nB",
    "A\r\n\r\nB",
    "**A**\n*B*",
    "中\n🌱\n\n末",
    "\n\nA\n\nB\n\n",
    "A\n[link](https://example.org)\nB",
    "A\n\rB",
  ])("preserves every line in %j", (source) => {
    const doc = md.parse(source);
    expect(doc.content?.map((n) => n.type)).toEqual(
      source.split(/\r\n?|\n/).map(() => "paragraph"),
    );
    expect(md.serialize(doc)).toBe(source.replace(/\r\n?/g, "\n"));
    expect(md.parse(md.serialize(doc))).toEqual(doc);
  });
  it("counts whitespace-only lines and extra rows around structures", () => {
    expect(md.serialize(md.parse("A\n    \nB"))).toBe("A\n\nB");
    const source = "A\n\n\n# Title\n\n\nB";
    expect(md.serialize(md.parse(source))).toBe(source);
  });
  it.each(["- xzzx\n  - child\n- bb", "1. ABC\n   1. child\n2. DEF"])(
    "keeps the first empty nested item on reopen in %j",
    (source) => {
      const doc = md.parse(source);
      const nested = doc.content![0].content![0].content![1];
      nested.content![0].content = [{ type: "paragraph", content: [] }];
      const saved = md.serialize(doc);
      expect(saved).toBe(source.replace("child", "&nbsp;"));
      expect(md.parse(saved)).toEqual(doc);
    },
  );
  it("keeps an explicit inline break", () => {
    const source = "A  \nB";
    const doc = md.parse(source);
    expect(doc.content).toHaveLength(1);
    expect(doc.content![0].content![1].type).toBe("hardBreak");
    expect(md.serialize(doc)).toBe(source);
  });
  it.each([
    "1. ABC\n2. \n3. ——-",
    "1. ABC\n2.\n3. ——-",
    "1. ABC\n2. ",
    "- ABC\n- \n- DEF",
    "1. Parent\n   1. ABC\n   2. \n   3. DEF",
  ])("keeps an editable paragraph in empty list items in %j", (source) => {
    const doc = md.parse(source);
    // listItem requires a leading paragraph, even when it has no text.
    getSchema([WritingStarterKit]).nodeFromJSON(doc).check();
    expect(md.parse(md.serialize(doc))).toEqual(doc);
  });
  it.each([
    "# Heading\n\nA\n\nB",
    "- item\n- next\n\nAfter",
    "\u0060\u0060\u0060js\nconst a=1\n\nconst b=2\n\u0060\u0060\u0060",
    "$$\na+b\n$$",
    "| H |\n| --- |\n| X |",
    "> Quote",
  ])("retains structure %j", (block) => {
    const doc = md.parse("Start\n\n" + block + "\n\nEnd");
    const saved = md.serialize(doc);
    expect(md.parse(saved)).toEqual(doc);
    expect(doc.content![1].type).not.toBe("paragraph");
  });
});
