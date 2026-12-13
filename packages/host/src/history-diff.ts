// Collapse equal runs around edits. Bound the alignment table even for pasted books.
function matches(a: string[], b: string[]) {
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

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
function split(s: string) {
  return Array.from(graphemes.segment(s), (x) => x.segment);
}

// The two arrays alternate unchanged and highlighted fragments, starting with unchanged.
function inline(before: string, after: string) {
  if (before.length + after.length > 8000) {
    const a = Array.from(before),
      b = Array.from(after);
    const { start, pairs } = matches(a, b);
    const [endA, endB] = pairs.at(-1)!;
    const window = (chars: string[], end: number) => [
      (start > 80 ? "…" : "") +
        chars.slice(Math.max(start - 80, 0), start).join(""),
      chars.slice(start, Math.min(end, start + 800)).join("") +
        (end - start > 800 ? "…" : ""),
      chars.slice(end, end + 80).join("") +
        (chars.length - end > 80 ? "…" : ""),
    ];
    return [window(a, endA), window(b, endB)];
  }
  const a = split(before),
    b = split(after);
  const { start, pairs } = matches(a, b);
  let i = start,
    j = start;
  const old = [a.slice(0, start).join("")],
    next = [b.slice(0, start).join("")];
  for (const [x, y] of pairs) {
    if (x > i || y > j) {
      old.push(a.slice(i, x).join(""), "");
      next.push(b.slice(j, y).join(""), "");
    }
    old[old.length - 1] += a[x] ?? "";
    next[next.length - 1] += b[y] ?? "";
    i = x + 1;
    j = y + 1;
  }
  old[old.length - 1] += a.slice(i).join("");
  next[next.length - 1] += b.slice(j).join("");
  return [old, next];
}

export function historyDiff(before: string, after: string) {
  if (before === after) return [];
  const a = before ? before.split("\n") : [],
    b = after ? after.split("\n") : [];
  const { start, pairs } = matches(a, b);
  const hunks: { line: number; before: string[]; after: string[] }[] = [];
  let i = start,
    j = start;
  for (const [x, y] of pairs) {
    if (x > i || y > j) {
      const [old, next] = inline(
        a.slice(i, x).join("\n"),
        b.slice(j, y).join("\n"),
      );
      hunks.push({
        line: j + 1,
        before: x > i ? old : [],
        after: y > j ? next : [],
      });
    }
    i = x + 1;
    j = y + 1;
  }
  return hunks;
}
