import { Table, TableView } from "@tiptap/extension-table";
import type { JSONContent } from "@tiptap/core";

import {
  readWritingTableLayout as readTableLayout,
  tableTypePrefix,
  tableWidthPrefix,
  type ScalarFormat,
} from "@nomi/core";
import { Plugin } from "@tiptap/pm/state";
import { observeTableViewport } from "./tableViewport";
export { readTableWidths, tableWidthComment } from "./tableMarkdown";

export function tableWidths(node: JSONContent): (number | null)[] {
  return (node.content?.[0]?.content ?? []).flatMap((cell) =>
    Array.from(
      { length: cell.attrs?.colspan ?? 1 },
      (_, i) => cell.attrs?.colwidth?.[i] ?? null,
    ),
  );
}
// Column resizing owns the table DOM, including on attribute-only updates.
export class WritingTableView extends TableView {
  private stopObserving: () => void;

  constructor(...args: ConstructorParameters<typeof TableView>) {
    super(...args);
    this.table.dataset.headers = this.node.attrs.headers;
    this.stopObserving = observeTableViewport(this.dom);
  }
  destroy() {
    this.stopObserving();
  }
  update(node: TableView["node"]) {
    if (!super.update(node)) return false;
    if (this.table.dataset.headers !== node.attrs.headers)
      this.table.dataset.headers = node.attrs.headers;
    return true;
  }
}

export const WritingTable = Table.extend({
  // Carry the format with cells so native column moves and removals also
  // move/remove their definition. New rows start with empty cell attributes.
  addGlobalAttributes() {
    return [
      {
        types: ["tableCell", "tableHeader"],
        attributes: {
          columnKind: { default: null, rendered: false, parseHTML: () => null },
        },
      },
    ];
  },
  addProseMirrorPlugins() {
    return [
      ...(this.parent?.() ?? []),
      new Plugin({
        appendTransaction(transactions, old, state) {
          if (!transactions.some((tr) => tr.docChanged)) return;
          const tr = state.tr;
          state.doc.forEach((table, pos) => {
            if (
              table.type.name !== "table" ||
              old.doc.nodeAt(Math.min(pos, old.doc.content.size)) === table
            )
              return;
            const columns = new Map<number, ScalarFormat>();
            table.forEach((row) =>
              row.forEach((cell, _, index) => {
                if (cell.attrs.columnKind)
                  columns.set(index, cell.attrs.columnKind);
              }),
            );
            if (!columns.size) return;
            table.forEach((row, rowOffset) =>
              row.forEach((cell, offset, index) => {
                const kind = columns.get(index);
                if (kind && !cell.attrs.columnKind && cell.attrs.colspan === 1)
                  tr.setNodeAttribute(
                    pos + 2 + rowOffset + offset,
                    "columnKind",
                    kind,
                  );
              }),
            );
          });
          return tr.docChanged ? tr : undefined;
        },
      }),
    ];
  },
  addAttributes() {
    return {
      ...this.parent?.(),
      headers: {
        default: "row",
        parseHTML: (el) => {
          const value = el.dataset.headers;
          return value && ["none", "column", "both"].includes(value)
            ? value
            : "row";
        },
        renderHTML: ({ headers }) => ({ "data-headers": headers }),
      },
    };
  },
  parseMarkdown(token, helpers) {
    const node = this.parent!(token, helpers) as JSONContent;
    const layout = token.nomiLayout as ReturnType<typeof readTableLayout>;
    if (layout?.headers)
      node.attrs = { ...node.attrs, headers: layout.headers };
    const kinds = layout?.kinds;
    if (kinds && kinds.length === node.content?.[0]?.content?.length) {
      for (const row of node.content ?? [])
        row.content?.forEach((cell, i) => {
          if (kinds[i] !== "text")
            cell.attrs = { ...cell.attrs, columnKind: kinds[i] };
        });
    }
    const widths = layout?.widths;
    if (widths && node.content?.[0]?.content?.length === widths.length) {
      for (const row of node.content ?? []) {
        row.content?.forEach((cell, i) => {
          if (widths[i]) cell.attrs = { ...cell.attrs, colwidth: [widths[i]] };
        });
      }
    }
    return node;
  },
  renderMarkdown(node, helpers, context) {
    // After inserting above or deleting the first row, it may contain only
    // regular cells. GFM still needs that row above the separator, otherwise
    // the default serializer synthesizes an extra blank row on each reopen.
    const [first, ...rows] = node.content ?? [];
    const structural = first?.content?.every(
      (cell) => cell.type === "tableCell",
    )
      ? {
          ...node,
          content: [
            {
              ...first,
              content: first.content.map((cell) => ({
                ...cell,
                type: "tableHeader",
              })),
            },
            ...rows,
          ],
        }
      : node;
    const source = this.parent!(structural, helpers, context);
    const headers = node.attrs?.headers;
    const kinds = (first?.content ?? []).map(
      (cell) => cell.attrs?.columnKind ?? "text",
    );
    const prefix =
      tableTypePrefix(kinds) +
      (["none", "column", "both"].includes(headers)
        ? `<!-- nomi-table-headers: ${headers} -->\n`
        : "") +
      tableWidthPrefix(tableWidths(node));
    // The document serializer supplies separators between adjacent tables.
    return prefix + source.trim();
  },
  markdownTokenizer: {
    ...Table.config.markdownTokenizer!,
    name: "table",
    level: "block",
    start(source) {
      if (readTableLayout(source)) return 0;
      const start = Table.config.markdownTokenizer!.start;
      return typeof start === "function"
        ? start(source)
        : source.indexOf(start ?? "|");
    },
    tokenize(source, tokens, helper) {
      const layout = readTableLayout(source);
      if (layout) {
        const { prefix } = layout;
        const table = helper.blockTokens(source.slice(prefix.length))[0];
        if (table?.type === "table")
          return { ...table, raw: prefix + table.raw, nomiLayout: layout };
      }
      return Table.config.markdownTokenizer!.tokenize(source, tokens, helper);
    },
  },
});
