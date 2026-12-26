import { expect, it } from "vitest";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import {
  recordDoc,
  recordLinkRange,
  recordParts,
  recordSchema,
  recordSource,
  validRecordLink,
} from "./recordInline";

it.each([
  "",
  "  中英文 text  \n\n**plain**\n",
  "《[链接](https://example.org/A_(B))》与[同站](https://example.org)",
  "[one](https://example.org)[two](https://example.org)",
  "a [broken](https://example.org and [another](http://example.org)",
  "a <b> [ordinary](javascript:alert) & !",
  "测试 [a\\]b](https://example.org)\n",
])("preserves literal record text and links through editing: %s", (value) => {
  expect(recordSource(recordDoc(value))).toBe(value);
});
it("edits the entire linked title even when the cursor is in its middle", () => {
  const doc = recordDoc("中文\n[Example](https://example.org) end");
  const state = EditorState.create({
    doc,
    selection: TextSelection.create(doc, 6),
  });
  expect(recordLinkRange(state)).toEqual({
    from: 4,
    to: 11,
    text: "Example",
    href: "https://example.org",
  });
  expect(recordSource(state.tr.insertText("!").doc)).toBe(
    "中文\n[Ex!ample](https://example.org) end",
  );
});
it("keeps brackets and parentheses from breaking edited links", () => {
  const mark = recordSchema.mark("link", { href: "https://example.org/)" });
  const doc = EditorState.create({ doc: recordDoc("") }).tr.replaceWith(
    1,
    1,
    recordSchema.text("[a]b", [mark]),
  ).doc;
  expect(recordParts(recordSource(doc))).toEqual([
    { text: "[a]b", href: "https://example.org/%29" },
  ]);
});
it("only allows safe web addresses", () => {
  for (const link of [
    "javascript:alert(1)",
    "data:text/html,test",
    "https://",
    "http://x y",
    "file:///etc",
  ])
    expect(validRecordLink(link)).toBe(false);
});
