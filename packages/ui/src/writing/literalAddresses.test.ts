import { MarkdownManager } from "@tiptap/markdown";
import { describe, expect, it } from "vitest";
import { WritingStarterKit } from "./WritingStarterKit";
import { AddressEscape, escapeLiteralAddresses } from "./literalAddresses";

describe("unlinked addresses", () => {
  const md = new MarkdownManager({
    extensions: [WritingStarterKit, AddressEscape],
  });
  it.each(["https://www.example.org", "www.example.org", "test@example.org"])(
    "keeps %s plain after saving and reopening",
    (text) => {
      const doc = md.parse("前 **地址** 后");
      doc.content![0].content![1].text = text;
      const saved = md.serialize(escapeLiteralAddresses(structuredClone(doc)));
      expect(md.parse(saved)).toEqual(doc);
    },
  );
  it("leaves code and ordinary links intact", () => {
    const doc = md.parse(
      "[https://example.org](https://example.org) and `a@example.org`\n\n```\nwww.example.org\n```",
    );
    expect(escapeLiteralAddresses(structuredClone(doc))).toEqual(doc);
  });
});
