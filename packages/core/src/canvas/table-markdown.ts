import { scalarFormats, type ScalarFormat } from "./column-format";
type TableKind = ScalarFormat | "text";
const typesComment = /^<!-- nomi-table-types: ([a-z]+(?:,[a-z]+)*) -->\r?\n/;

export function tableTypePrefix(kinds: TableKind[]) {
  return kinds.some((kind) => kind !== "text") && kinds.length <= 200
    ? "<!-- nomi-table-types: " + kinds.join(",") + " -->\n"
    : "";
}

export function readWritingTableLayout(source: string) {
  const match = typesComment.exec(source);
  const layout = readTableLayout(source.slice(match?.[0].length ?? 0));
  if (!match) return layout && { ...layout, kinds: undefined };
  const kinds = match[1].split(",");
  if (
    kinds.length > 200 ||
    kinds.some(
      (kind) =>
        kind !== "text" && !scalarFormats.includes(kind as ScalarFormat),
    )
  )
    return;
  return {
    headers: layout?.headers,
    widths: layout?.widths,
    kinds: kinds as TableKind[],
    prefix: match[0] + (layout?.prefix ?? ""),
  };
}

export const tableWidthComment =
  /^<!-- nomi-table-widths: (\[(?:null|[1-9]\d*)(?:,(?:null|[1-9]\d*))*\]) -->\r?\n/;
export function readTableWidths(source: string): (number | null)[] | undefined {
  const match = tableWidthComment.exec(source);
  if (!match) return;
  const widths: (number | null)[] = JSON.parse(match[1]);
  if (
    widths.length > 200 ||
    widths.some((w) => w !== null && (w < 48 || w > 4000))
  )
    return;
  return widths;
}
export function tableWidthPrefix(widths: (number | null)[], newline = "\n") {
  return widths.length <= 200 && widths.some(Boolean)
    ? `<!-- nomi-table-widths: ${JSON.stringify(widths)} -->${newline}`
    : "";
}

// Keep the GFM separator and first row intact even when only the left
// column is highlighted. The optional header line precedes the width line.
const headerComment = /^<!-- nomi-table-headers: (none|column|both) -->\r?\n/;
export function readTableLayout(source: string) {
  const header = headerComment.exec(source);
  const rest = source.slice(header?.[0].length ?? 0);
  const widths = readTableWidths(rest);
  if (!header && !widths) return;
  const prefix =
    (header?.[0] ?? "") + (widths ? tableWidthComment.exec(rest)![0] : "");
  return { prefix, widths, headers: header?.[1] };
}

// The GFM cells already contain the portable values. Strip only a recognised
// editor prefix adjacent to a table, never the same text in a fenced example.
export function portableTableMarkdown(source: string) {
  if (!source.includes("<!-- nomi-table-")) return source;
  const lines = source.split(/(?<=\n)/);
  let fence: string | undefined;
  const output: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const ticks = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (ticks) {
      if (!fence) fence = ticks;
      else if (ticks.startsWith(fence) && line.trim() === ticks)
        fence = undefined;
    }
    if (!fence && line.startsWith("<!-- nomi-table-")) {
      const layout = readWritingTableLayout(lines.slice(i, i + 3).join(""));
      if (layout) {
        const count = layout.prefix.split("\n").length - 1;
        if (
          /^\|[^\n]+\|\s*$/.test(lines[i + count] ?? "") &&
          /^\|(?:[ \t]*:?-+:?[ \t]*\|)+\s*$/.test(lines[i + count + 1] ?? "")
        ) {
          i += count - 1;
          continue;
        }
      }
    }
    output.push(line);
  }
  return output.join("");
}
