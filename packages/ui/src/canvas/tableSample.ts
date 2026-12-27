import type { CanvasAsset } from "@nomi/core";

export function delimitedFormat(meta: Pick<CanvasAsset, "name" | "mime">) {
  const mime = meta.mime.split(";")[0].trim().toLowerCase();
  if (mime === "text/tab-separated-values" || mime === "text/tsv") return "TSV";
  if (mime === "text/csv" || mime === "application/csv") return "CSV";
  // File pickers and imported packages often supply a generic or Excel MIME.
  if (/\.tsv$/i.test(meta.name)) return "TSV";
  if (/\.csv$/i.test(meta.name)) return "CSV";
}

export type DelimitedFormat = NonNullable<ReturnType<typeof delimitedFormat>>;
export type TableSample = {
  rows: string[][];
  columns: number;
  partial: boolean;
};

const maxBytes = 1024 * 1024;
const maxRows = 100;
const maxColumns = 32;
const maxFieldLength = 2048;

// Stop at complete records. A byte boundary may fall inside a UTF-8 sequence,
// a quoted newline, or a doubled quote. Never show a partial record as data.
export async function readTableSample(
  blob: Blob,
  format: DelimitedFormat,
): Promise<TableSample> {
  const bytes = new Uint8Array(await blob.slice(0, maxBytes).arrayBuffer());
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? "utf-16le"
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? "utf-16be"
        : "utf-8";
  const chopped = blob.size > bytes.length;
  const text = new TextDecoder(encoding, { fatal: true }).decode(bytes, {
    stream: chopped,
  });
  if (text.includes("\0")) throw Error("Binary data");

  const separator = format === "CSV" ? "," : "\t";
  const rows: string[][] = [];
  let row: string[] = [];
  let columns = 0;
  let partial = chopped;
  let i = 0;
  // A separator at EOF contributes an empty field. A final newline does not.
  while (i < text.length || row.length) {
    if (rows.length === maxRows) {
      partial = true;
      break;
    }
    const quoted = text[i] === '"';
    if (quoted) i++;
    const start = i;
    if (quoted) {
      while (i < text.length) {
        if (text[i] !== '"') i++;
        else if (text[i + 1] === '"') i += 2;
        else break;
      }
      if (i === text.length) {
        if (chopped) break;
        throw Error("Unclosed quoted field");
      }
    } else {
      while (
        i < text.length &&
        text[i] !== separator &&
        text[i] !== "\r" &&
        text[i] !== "\n"
      )
        i++;
    }
    if (row.length < maxColumns) {
      const raw = text.slice(start, i);
      const field = quoted ? raw.replaceAll('""', '"') : raw;
      if (field.length > maxFieldLength) {
        row.push(field.slice(0, maxFieldLength) + "…");
        partial = true;
      } else row.push(field);
    } else partial = true;
    if (quoted) i++;
    if (i === text.length && chopped) break;
    if (text[i] === separator) {
      i++;
      continue;
    }
    if (i < text.length) {
      if (text[i] !== "\r" && text[i] !== "\n")
        throw Error("Invalid quoted field");
      if (text[i++] === "\r" && text[i] === "\n") i++;
    }
    rows.push(row);
    columns = Math.max(columns, row.length);
    row = [];
  }
  if (!rows.length) throw Error("No complete records");
  return { rows, columns, partial };
}
