// Collapse equal runs around edits. Bound the alignment table even for pasted books.
export function matches(a: string[], b: string[]) {
  let start = 0,
    endA = a.length,
    endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const pairs: [number, number][] = [];
  const stride = endB - start + 1;
  const cells = (endA - start + 1) * stride;
  if (cells <= 250000) {
    const lcs = new Uint16Array(cells);
    for (let i = endA - 1; i >= start; i--)
      for (let j = endB - 1; j >= start; j--) {
        const k = (i - start) * stride + j - start;
        lcs[k] =
          a[i] === b[j]
            ? 1 + lcs[k + stride + 1]
            : Math.max(lcs[k + stride], lcs[k + 1]);
      }
    let i = start,
      j = start;
    while (i < endA && j < endB) {
      const k = (i - start) * stride + j - start;
      if (a[i] === b[j]) pairs.push([i++, j++]);
      else if (lcs[k + stride] >= lcs[k + 1]) i++;
      else j++;
    }
  }
  pairs.push([endA, endB]);
  return { start, pairs };
}

type Edit = {
  from: number;
  to: number;
  lines: string[];
  side: "local" | "remote";
};
function edits(base: string[], next: string[], side: Edit["side"]) {
  const { start, pairs } = matches(base, next);
  let i = start,
    j = start;
  const result: Edit[] = [];
  for (const [x, y] of pairs) {
    if (i < x || j < y)
      result.push({ from: i, to: x, lines: next.slice(j, y), side });
    i = x + 1;
    j = y + 1;
  }
  return result;
}

// For a single line, only splice two clearly separated replacement spans.
// Do not infer separate edits inside the same word, number or grapheme.
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
function mergeLine(base: string, left: string, right: string) {
  if (!left || !right || base.length + left.length + right.length > 8000)
    return;
  const split = (text: string) =>
    Array.from(segmenter.segment(text), (x) => x.segment);
  const a = split(base);
  function span(text: string) {
    const b = split(text);
    let i = 0,
      x = a.length,
      y = b.length;
    while (i < x && i < y && a[i] === b[i]) i++;
    while (x > i && y > i && a[x - 1] === b[y - 1]) {
      x--;
      y--;
    }
    return { from: i, to: x, value: b.slice(i, y).join("") };
  }
  const [l, r] = [span(left), span(right)].sort((x, y) => x.from - y.from);
  if (
    l.to >= r.from ||
    !/[\s，。！？；、]/u.test(a.slice(l.to, r.from).join(""))
  )
    return;
  return (
    a.slice(0, l.from).join("") +
    l.value +
    a.slice(l.to, r.from).join("") +
    r.value +
    a.slice(r.to).join("")
  );
}

// Cluster overlapping edits in ancestor coordinates. Even when a decision is
// needed, each candidate keeps the *other* side's independent changes.
export type TextPiece =
  | { fixed: string }
  | {
      fixed?: undefined;
      base: string;
      local: string | null;
      remote: string | null;
    };
export function textVersions(
  base: string,
  local: string,
  remote: string,
  disputed?: string[],
  pieces?: TextPiece[],
) {
  if (local === remote || remote === base) return { local, remote: local };
  if (local === base) return { local: remote, remote };
  if (
    !local ||
    !remote ||
    Math.max(base.length, local.length, remote.length) > 2_000_000
  ) {
    disputed?.push(base);
    pieces?.push({ base, local, remote });
    return { local, remote };
  }
  const lines = (s: string) => (s ? s.split("\n") : []);
  const a = lines(base);
  const changes = [
    ...edits(a, lines(local), "local"),
    ...edits(a, lines(remote), "remote"),
  ].sort((l, r) => l.from - r.from || l.to - r.to);
  const left: string[] = [],
    right: string[] = [];
  let last = 0;
  for (let i = 0; i < changes.length;) {
    const start = i,
      from = changes[i].from;
    let to = changes[i++].to;
    while (
      i < changes.length &&
      (changes[i].from < to ||
        (from === to && changes[i].from === from && changes[i].to === to))
    ) {
      to = Math.max(to, changes[i++].to);
    }
    const unchanged = a.slice(last, from).join("\n");
    if (last < from) {
      pieces?.push({ fixed: unchanged });
      left.push(unchanged);
      right.push(unchanged);
    }
    const group = changes.slice(start, i);
    const l = group.find((e) => e.side === "local"),
      r = group.find((e) => e.side === "remote");
    const merged =
      l &&
      r &&
      group.length === 2 &&
      to === from + 1 &&
      l.lines.length === 1 &&
      r.lines.length === 1
        ? mergeLine(a[from], l.lines[0], r.lines[0])
        : undefined;
    function append(out: string[], side: Edit["side"]) {
      if (merged !== undefined) {
        out.push(merged);
        return;
      }
      let pos = from;
      for (const e of group) {
        if (l && r && e.side !== side) continue;
        if (pos < e.from) out.push(a.slice(pos, e.from).join("\n"));
        if (e.lines.length) out.push(e.lines.join("\n"));
        pos = e.to;
      }
      if (pos < to) out.push(a.slice(pos, to).join("\n"));
    }
    const beforeLeft = left.length,
      beforeRight = right.length;
    append(left, "local");
    append(right, "remote");
    if (
      (disputed || pieces) &&
      l &&
      r &&
      JSON.stringify(left.slice(beforeLeft)) !==
        JSON.stringify(right.slice(beforeRight))
    ) {
      const original = a.slice(from, to).join("\n");
      disputed?.push(original);
      pieces?.push({
        base: original,
        local:
          left.length === beforeLeft ? null : left.slice(beforeLeft).join("\n"),
        remote:
          right.length === beforeRight
            ? null
            : right.slice(beforeRight).join("\n"),
      });
    } else if (pieces && left.length > beforeLeft)
      pieces.push({ fixed: left.slice(beforeLeft).join("\n") });
    last = to;
  }
  if (last < a.length) {
    const tail = a.slice(last).join("\n");
    pieces?.push({ fixed: tail });
    left.push(tail);
    right.push(tail);
  }
  return { local: left.join("\n"), remote: right.join("\n") };
}
