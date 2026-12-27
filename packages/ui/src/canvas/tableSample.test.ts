import { describe, expect, it } from "vitest";
import { delimitedTable } from "../writing/tableOutput";
import { delimitedFormat, readTableSample } from "./tableSample";

describe("delimited file previews", () => {
  it("recognizes imported files without treating Excel workbooks as CSV", () => {
    for (const mime of [
      "",
      "application/octet-stream",
      "text/plain",
      "application/vnd.ms-excel",
    ]) {
      expect(delimitedFormat({ name: "清单.CSV", mime })).toBe("CSV");
    }
    expect(
      delimitedFormat({ name: "file.bin", mime: "Text/CSV; charset=utf-8" }),
    ).toBe("CSV");
    expect(
      delimitedFormat({ name: "file", mime: "text/tab-separated-values" }),
    ).toBe("TSV");
    expect(delimitedFormat({ name: "file.TSV", mime: "" })).toBe("TSV");
    expect(
      delimitedFormat({ name: "file.xls", mime: "application/vnd.ms-excel" }),
    ).toBeUndefined();
  });
  it.each(["CSV", "TSV"] as const)(
    "reads Nomi %s output without evaluating, coercing or normalizing fields",
    async (format) => {
      const rows = [
        ["编号", "内容", "备注"],
        ["0001", 'a,"b"\tc', "第一行\r\n第二行"],
        ["=1+1", "<em>text</em>", ""],
      ];
      const blob = new Blob([
        "\ufeff",
        delimitedTable(rows, format === "CSV" ? "," : "\t"),
      ]);
      expect(await readTableSample(blob, format)).toEqual({
        rows,
        columns: 3,
        partial: false,
      });
    },
  );
  it("handles mixed newlines, sparse records, UTF-16 and a trailing delimiter", async () => {
    const bytes = Buffer.from("\ufeff字,符\r1\n,,\r\n2,", "utf16le");
    expect(await readTableSample(new Blob([bytes]), "CSV")).toEqual({
      rows: [["字", "符"], ["1"], ["", "", ""], ["2", ""]],
      columns: 3,
      partial: false,
    });
  });
  it("limits the DOM and never presents a split record as complete", async () => {
    const wide = Array(50).fill("a").join(",");
    const sample = await readTableSample(
      new Blob([(wide + "\n").repeat(101)]),
      "CSV",
    );
    expect(sample.rows).toHaveLength(100);
    expect(sample.columns).toBe(32);
    expect(sample.partial).toBe(true);
    const prefix = new Blob(['a,b\n1,"', "中".repeat(400000), '"']);
    expect(await readTableSample(prefix, "CSV")).toEqual({
      rows: [["a", "b"]],
      columns: 2,
      partial: true,
    });
    const long = await readTableSample(new Blob(["a".repeat(4000)]), "CSV");
    expect(long.partial).toBe(true);
    expect(long.rows[0][0].endsWith("…")).toBe(true);
  });
  it("falls back for empty, malformed or binary data", async () => {
    for (const input of [
      "",
      'a,"b',
      '"abc"x,2',
      "a\0b",
      new Uint8Array([255]),
    ]) {
      await expect(readTableSample(new Blob([input]), "CSV")).rejects.toThrow();
    }
  });
});
