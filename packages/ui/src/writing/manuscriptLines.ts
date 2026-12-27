// A draft consisting only of horizontal whitespace is disposable. A Return
// represents an authored row even if the rest of the block is still empty.
export function emptyDraft(source: string) {
  return !source.trim() && !/[\r\n]/.test(source);
}

// Tiptap and the protected Markdown preview both consume one LF between
// prose rows. A structural block owns its Markdown separator, as on Duo.
export function emptyRows(breaks: number, before?: string, after?: string) {
  if (!before && !after) return breaks + 1;
  if (!before || !after) return breaks;
  return Math.max(
    0,
    breaks - (before === "paragraph" && after === "paragraph" ? 1 : 2),
  );
}

type Block = {
  type: string;
  value?: string;
  position?: { start: { line: number }; end: { line: number } };
  children?: Block[];
};

// ReactMarkdown normally drops whitespace between blocks. Restore only
// top-level rows, leaving source positions for links and task toggles intact.
export function remarkManuscriptLines() {
  return (root: Block, file: { value: unknown }) => {
    const rows: Block[] = [];
    let previous: Block | undefined;
    function gap(next?: Block) {
      const from = previous?.position?.end.line ?? 1;
      const to =
        next?.position?.start.line ??
        String(file.value).split(/\r\n?|\n/).length;
      const count = emptyRows(to - from, previous?.type, next?.type);
      for (let i = 0; i < count; i++)
        rows.push({ type: "paragraph", children: [{ type: "break" }] });
    }
    for (const block of root.children ?? []) {
      gap(block);
      previous = block;
      if (block.type !== "paragraph" || !block.children) {
        rows.push(block);
        continue;
      }
      let children: Block[] = [];
      for (const node of block.children) {
        if (node.type !== "text" || !node.value?.includes("\n")) {
          children.push(node);
          continue;
        }
        for (const [index, value] of node.value.split(/\r?\n/).entries()) {
          if (index) {
            rows.push({ ...block, children });
            children = [];
          }
          if (value) children.push({ ...node, value });
        }
      }
      rows.push({ ...block, children });
    }
    gap();
    root.children = rows;
  };
}
