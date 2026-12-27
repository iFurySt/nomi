import { revealHeadingHit } from "./headingFolds";
import { revealListHit } from "./writingFolds";

// Limit search to displayed note content. In particular, never index the
// sidebar, the outline, editor controls, or a link's underlying Markdown.
const content = [
  ".writing-title",
  ".asset-caption",
  ".code-caption",
  ":is(.tiptap,.writing-protected .canvas-markdown) :is(p,h1,h2,h3,h4,h5,h6,pre)",
  ".writing-protected .canvas-markdown :is(li,td,th)",
  ".note-link-title",
  ".pv-inline",
  ".pv-bookmark > a",
  ".record-preview",
  ".collection-text",
  ".collection-inherited",
  ".property-row :is(input,.property-scalar,.property-time,.property-chip)",
].join(",");

export type NoteHit = {
  element: HTMLElement;
  range?: AbstractRange & Pick<Range, "getBoundingClientRect">;
};

type Piece = { node: Text; from: number };
export type NoteRow = {
  element: HTMLElement;
  text: string;
  pieces?: Piece[];
};
export type NoteMatch = { row: NoteRow; from: number; to: number };

// A mark or syntax token can split a word. Save the mapping once for the
// lifetime of the unchanged document, without creating live browser ranges.
function readRow(element: HTMLElement): NoteRow | undefined {
  if (
    element.closest(
      '[hidden],[aria-hidden="true"],.record-cell[data-editing]',
    ) ||
    (element.matches("li,td,th") && element.querySelector("p"))
  )
    return;
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement
  )
    return { element, text: element.value };
  if (element.childNodes.length === 1 && element.firstChild instanceof Text)
    return {
      element,
      text: element.firstChild.data,
      pieces: [{ node: element.firstChild, from: 0 }],
    };
  if (element.querySelector(".property-empty,.record-empty")) return;
  const pieces: Piece[] = [];
  let text = "";
  function collect(node: Node) {
    if (node instanceof Text) {
      if (!node.length) return;
      pieces.push({ node, from: text.length });
      text += node.data;
    } else if (
      node instanceof HTMLElement &&
      node.matches('br,[hidden],[aria-hidden="true"],.katex,button,input')
    ) {
      text += "\n";
    } else {
      node.childNodes.forEach(collect);
    }
  }
  collect(element);
  return { element, text, pieces };
}

function yieldToInput() {
  const { scheduler } = window as Window & {
    scheduler?: { yield?: () => Promise<void> };
  };
  return (
    scheduler?.yield?.() ??
    new Promise<void>((resolve) => setTimeout(resolve, 0))
  );
}

export async function findInNote(
  article: HTMLElement,
  query: string,
  cache: NoteRow[] | undefined,
  signal: AbortSignal,
) {
  const matches: NoteMatch[] = [];
  const rows = cache ?? [];
  const elements = cache
    ? null
    : article.querySelectorAll<HTMLElement>(content);
  const length = elements?.length ?? rows.length;
  if (!query || /[\r\n]/.test(query)) return;
  // Uncased text (e.g. Chinese) can be searched directly. Avoid compiling
  // enormous regular expressions when a whole passage is pasted.
  const cased = /\p{Cased}/u.test(query);
  const pattern =
    cased && query.length < 16384
      ? new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu")
      : undefined;
  const fold = cased && !pattern;
  const needle = fold ? query.toLowerCase() : query;
  let deadline = performance.now() + 4;
  for (let i = 0; i < length; i++) {
    if ((i & 63) === 0 && performance.now() >= deadline) {
      await yieldToInput();
      if (signal.aborted) return;
      deadline = performance.now() + 4;
    }
    const row = elements ? readRow(elements[i]) : rows[i];
    if (!row?.text) continue;
    if (elements) rows.push(row);
    if (row.text.length < query.length) continue;
    const text = fold ? row.text.toLowerCase() : row.text;
    let offset = 0;
    while (true) {
      const from = pattern
        ? (pattern.exec(text)?.index ?? -1)
        : text.indexOf(needle, offset);
      if (from < 0) break;
      offset = pattern ? pattern.lastIndex : from + needle.length;
      matches.push({ row, from, to: offset });
      if ((matches.length & 511) === 0 && performance.now() >= deadline) {
        await yieldToInput();
        if (signal.aborted) return;
        deadline = performance.now() + 4;
      }
    }
  }
  return { rows, matches };
}

function locate(pieces: Piece[], at: number) {
  let low = 0,
    high = pieces.length;
  while (low + 1 < high) {
    const mid = (low + high) >>> 1;
    if (pieces[mid].from <= at) low = mid;
    else high = mid;
  }
  const { node, from } = pieces[low];
  return { node, at: at - from };
}

export function resolveHit({
  row: { element, pieces },
  from,
  to,
}: NoteMatch): NoteHit | undefined {
  if (!element.isConnected) return;
  if (!pieces) {
    const field = element as HTMLInputElement & {
      createValueRange?: (from: number, to: number) => NoteHit["range"];
    };
    if (to > field.value.length) return;
    return { element, range: field.createValueRange?.(from, to) };
  }
  const start = locate(pieces, from),
    end = locate(pieces, to - 1);
  // An edit can land between matching and the viewport observer callback.
  if (
    !start.node.isConnected ||
    !end.node.isConnected ||
    start.at >= start.node.length ||
    end.at >= end.node.length
  )
    return;
  const range = new Range();
  range.setStart(start.node, start.at);
  range.setEnd(end.node, end.at + 1);
  return { element, range };
}

// Navigation and totals cover the whole note. Only pay the browser's range
// tracking and paint costs for matches near the viewport in dense results.
export function highlightMatches(matches: NoteMatch[], pane: HTMLElement) {
  const all = CSS.highlights && new Highlight();
  const fallback = new Set<HTMLElement>();
  function add(match: NoteMatch) {
    const hit = resolveHit(match);
    if (hit?.range) all?.add(hit.range);
    else if (hit) {
      fallback.add(hit.element);
      hit.element.setAttribute("data-find-hit", "");
    }
    return hit?.range;
  }
  let observer: IntersectionObserver | undefined;
  type Group = { start: number; end: number; ranges: AbstractRange[] };
  const tall = new Set<Group>();
  function clear(group: Group) {
    for (const range of group.ranges) all?.delete(range);
    group.ranges = [];
  }
  function paint(group: Group, start = group.start, end = group.end) {
    for (let i = start; i < end; i++) {
      const range = add(matches[i]);
      if (range) group.ranges.push(range);
    }
  }
  // A single paragraph or code block can span hundreds of screens. Locate
  // its visible lines by bisection instead of measuring every occurrence.
  function paintTall() {
    if (!tall.size) return;
    const box = pane.getBoundingClientRect();
    for (const group of tall) {
      const boundary = (y: number) => {
        let lo = group.start,
          hi = group.end;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          const rect = resolveHit(matches[mid])?.range?.getBoundingClientRect();
          if (rect && rect.bottom < y) lo = mid + 1;
          else hi = mid;
        }
        return lo;
      };
      clear(group);
      paint(
        group,
        boundary(box.top - 320),
        Math.min(group.end, boundary(box.bottom + 320) + 1),
      );
    }
  }
  if (matches.length <= 256) {
    matches.forEach(add);
  } else {
    const groups = new Map<Element, Group>();
    observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          const group = groups.get(target)!;
          if (!isIntersecting) {
            tall.delete(group);
            clear(group);
          } else if (
            group.end - group.start > 512 &&
            matches[group.start].row.pieces
          ) {
            tall.add(group);
          } else paint(group);
        }
        paintTall();
      },
      { root: pane, rootMargin: "320px" },
    );
    for (let i = 0; i < matches.length;) {
      const start = i;
      const element = matches[i++].row.element;
      while (i < matches.length && matches[i].row.element === element) i++;
      groups.set(element, { start, end: i, ranges: [] });
      observer.observe(element);
    }
    pane.addEventListener("scroll", paintTall, true);
    window.addEventListener("resize", paintTall);
  }
  if (all) CSS.highlights.set("nomi-find", all);
  return () => {
    pane.removeEventListener("scroll", paintTall, true);
    window.removeEventListener("resize", paintTall);
    observer?.takeRecords();
    observer?.disconnect();
    CSS.highlights?.delete("nomi-find");
    for (const el of fallback) el.removeAttribute("data-find-hit");
  };
}

export function revealHit(hit: NoteHit, pane: HTMLElement, bar: HTMLElement) {
  revealHeadingHit(hit.element);
  revealListHit(hit.element);
  const bounds = () =>
    hit.range?.getBoundingClientRect() ?? hit.element.getBoundingClientRect();
  // Reveal the actual line, even in long code blocks and horizontally scrolled tables.
  for (
    let el: HTMLElement | null = hit.element;
    el && el !== pane;
    el = el.parentElement
  ) {
    if (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)
      continue;
    const rect = bounds(),
      box = el.getBoundingClientRect();
    if (rect.left < box.left || rect.right > box.right)
      el.scrollLeft += rect.left - box.left - el.clientWidth / 3;
    if (rect.top < box.top || rect.bottom > box.bottom)
      el.scrollTop += rect.top - box.top - el.clientHeight / 3;
  }
  const rect = bounds(),
    box = pane.getBoundingClientRect();
  const top = box.top + bar.offsetHeight + 20;
  if (rect.top < top || rect.bottom > box.bottom - 16)
    pane.scrollTop += rect.top - box.top - pane.clientHeight * 0.38;
  // The title may be too close to the start of the page to scroll clear.
  const target = bounds();
  bar.toggleAttribute(
    "data-bottom",
    target.top < top && target.right > bar.getBoundingClientRect().left,
  );
}
