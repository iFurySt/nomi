// Split only paragraphs carrying a layout marker. Keep original UTF-16
// positions on every leaf: Duo edits the source through these positions.
type Point = { line: number; column: number; offset?: number };
type Block = {
  type: string;
  url?: string;
  value?: string;
  position?: { start: Point; end: Point };
  children?: Block[];
  data?: Record<string, unknown>;
};

export function remarkAlignment() {
  return (root: Block, file: { value: unknown }) => {
    const source = String(file.value);
    if (!source.includes("[](#nomi-align/")) return;
    function direction(node?: Block) {
      if (node?.type !== "link" || node.children?.length || !node.position)
        return;
      return /^\[\]\(#nomi-align\/(center|right)\)$/.exec(
        source.slice(node.position.start.offset, node.position.end.offset),
      )?.[1];
    }
    function visit(block: Block): Block[] {
      if (block.type === "root" || block.type === "blockquote") {
        block.children = block.children?.flatMap(visit);
        return [block];
      }
      if (
        !block.position ||
        !["paragraph", "heading"].includes(block.type) ||
        !block.children?.some(direction)
      )
        return [block];
      const result: Block[] = [];
      let start = block.position.start;
      let children: Block[] = [];
      function flush(end: Point) {
        const align = direction(children[0]);
        const row = { ...block, position: { start, end }, children };
        if (align) {
          const marker = children.shift()!;
          row.data = { hProperties: { style: "text-align:" + align } };
          if (!children.length)
            children.push({
              type: "text",
              value: "",
              position: {
                start: marker.position!.end,
                end: marker.position!.end,
              },
            });
        }
        result.push(row);
        children = [];
      }
      for (const child of block.children) {
        if (
          child.type !== "text" ||
          !child.value?.includes("\n") ||
          child.position?.start.offset == null
        ) {
          children.push(child);
          continue;
        }
        let point = child.position.start;
        const lines = child.value.split("\n");
        for (let i = 0; i < lines.length; i++) {
          const value = lines[i];
          if (i === lines.length - 1) {
            if (value)
              children.push({
                ...child,
                value,
                position: { start: point, end: child.position.end },
              });
            break;
          }
          const newline = source.indexOf("\n", point.offset);
          if (newline < 0 || newline >= child.position.end.offset!)
            return [block];
          const offset = newline - Number(source[newline - 1] === "\r");
          const end = {
            line: point.line,
            column: point.column + offset - point.offset!,
            offset,
          };
          if (value)
            children.push({ ...child, value, position: { start: point, end } });
          flush(end);
          const next = newline + 1;
          const skip =
            source.slice(next).match(/^(?:>[ \t]?)+/)?.[0].length ?? 0;
          point = start = {
            line: end.line + 1,
            column: skip + 1,
            offset: next + skip,
          };
        }
      }
      flush(block.position.end);
      return result;
    }
    visit(root);
  };
}
