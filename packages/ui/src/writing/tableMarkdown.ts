// GFM remains readable elsewhere; the optional comment stores only layout.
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

// Tiptap serializes multiline GFM cells with a plain <br>. This exact spelling
// is represented by hardBreak; other HTML must keep the protected-source path.
export function withoutTableBreaks(source: string) {
  return source
    .split("\n")
    .map((line) =>
      /^\s*\|.*\|\s*$/.test(line) ? line.replace(/<br\s*\/?>/gi, "") : line,
    )
    .join("\n");
}
type MarkdownNode = { type: string; value?: string; children?: MarkdownNode[] };
export function remarkTableBreaks() {
  return (tree: MarkdownNode) => {
    const visit = (node: MarkdownNode, inCell = false) => {
      if (
        inCell &&
        node.type === "html" &&
        /^<br\s*\/?>$/i.test(node.value ?? "")
      ) {
        node.type = "break";
        delete node.value;
      }
      node.children?.forEach((child) =>
        visit(child, inCell || node.type === "tableCell"),
      );
    };
    visit(tree);
  };
}
