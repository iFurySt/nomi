import { describe, it, expect } from "vitest";
import { MarkdownManager } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import { WritingTable, readTableWidths } from "./WritingTable";

const manager = () =>
  new MarkdownManager({
    extensions: [
      StarterKit,
      TableKit.configure({ table: false }),
      WritingTable,
    ],
  });
describe("table column layout persistence", () => {
  it("round-trips column widths with ordinary GFM cell contents", () => {
    const md = manager();
    const source =
      "<!-- nomi-table-widths: [180,320] -->\n| Symbol | Meaning |\n| --- | --- |\n| Q | Query |";
    const doc = md.parse(source);
    expect(doc.content?.[0].type).toBe("table");
    expect(
      doc.content?.[0].content?.[1].content?.map((c) => c.attrs?.colwidth),
    ).toEqual([[180], [320]]);
    const saved = md.serialize(doc);
    expect(saved).toContain("<!-- nomi-table-widths: [180,320] -->");
    expect(md.parse(saved)).toEqual(doc);
  });
  it.each(["none", "column", "both"])(
    "round-trips %s headers alongside widths",
    (headers) => {
      const md = manager();
      const comment = `<!-- nomi-table-headers: ${headers} -->`;
      const table = "| A | B |\n| --- | --- |\n| 1 | 2 |";
      const doc = md.parse(
        `${comment}\n<!-- nomi-table-widths: [120,180] -->\n${table}\n\n${table}`,
      );
      expect(doc.content?.[0].attrs?.headers).toBe(headers);
      expect(doc.content?.[1].attrs?.headers).toBeUndefined();
      const saved = md.serialize(doc);
      expect(saved.split(comment)).toHaveLength(2);
      expect(saved).toContain("<!-- nomi-table-widths: [120,180] -->");
      expect(md.parse(saved)).toEqual(doc);
    },
  );
  it("keeps the first row after deleting the original structural header", () => {
    const md = manager();
    const doc = md.parse(
      "<!-- nomi-table-headers: column -->\n| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |",
    );
    doc.content![0].content!.shift();
    const saved = md.serialize(doc);
    expect(saved).toMatch(/-->\n\| 1 +\| 2 +\|/);
    expect(md.parse(saved).content?.[0].content).toHaveLength(2);
  });
  it("leaves legacy tables without metadata", () => {
    const md = manager();
    expect(
      md.serialize(md.parse("| A | B |\n| --- | --- |\n| 1 | 2 |")),
    ).not.toContain("nomi-table-widths");
  });
  it("accepts missing widths and rejects unsafe dimensions", () => {
    expect(readTableWidths("<!-- nomi-table-widths: [null,120] -->\n")).toEqual(
      [null, 120],
    );
    expect(
      readTableWidths("<!-- nomi-table-widths: [0,999999] -->\n"),
    ).toBeUndefined();
  });
});

it("persists types alongside layout without coercing old or rich cells", () => {
  const md = manager();
  const prefix =
    "<!-- nomi-table-types: text,date,number,time,datetime -->\n<!-- nomi-table-headers: both -->\n<!-- nomi-table-widths: [120,null,null,null,160] -->\n";
  const source =
    prefix +
    "| Item | When | Count | Time | Start |\n| --- | --- | --- | --- | --- |\n| **one** | 2022-04 | -2.75 | 11:05 | 2026-03-11T18:00 |";
  const doc = md.parse(source);
  expect(
    doc.content?.[0].content?.[1].content?.map((c) => c.attrs?.columnKind),
  ).toEqual([undefined, "date", "number", "time", "datetime"]);
  const saved = md.serialize(doc);
  expect(saved).toContain(prefix);
  expect(saved).toContain("2022-04");
  expect(md.parse(saved)).toEqual(doc);
});
