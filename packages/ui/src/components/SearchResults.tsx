import { memo, useEffect, useMemo, useState, type ReactNode } from "react";
import type { FileText } from "lucide-react";
import type { CanvasRepository } from "@nomi/platform";
import { useLanguage } from "../i18n/language";
import type { NoteMatch } from "../writing/note-search";
import { NoteIcon } from "../writing/NoteIcon";

export type SearchResult = {
  id: string;
  title: string;
  detail?: string;
  shortcut?: string;
  Icon: typeof FileText;
  match?: NoteMatch;
  choose: () => void;
};

function highlighted(text: string, terms: string[]) {
  if (!terms.length) return text;
  const lower = text.toLowerCase();
  const pieces: ReactNode[] = [];
  let start = 0;
  while (start < text.length) {
    let next = text.length,
      size = 0;
    for (const term of terms) {
      const at = lower.indexOf(term, start);
      if (at >= 0 && (at < next || (at === next && term.length > size))) {
        next = at;
        size = term.length;
      }
    }
    pieces.push(text.slice(start, next));
    if (size)
      pieces.push(<mark key={next}>{text.slice(next, next + size)}</mark>);
    start = next + size;
  }
  return pieces;
}

type Group = { label: string; items: SearchResult[] };
type Row = { result: SearchResult; top: number; height: number; index: number };
type Controls = {
  repository: CanvasRepository;
  onHighlight: (index: number) => void;
  onChoose: (index: number) => void;
};

const Option = memo(function Option({
  result,
  top,
  height,
  index,
  selected,
  position,
  size,
  repository,
  onHighlight,
  onChoose,
}: Row & Controls & { selected: boolean; position: number; size: number }) {
  return (
    <button
      type="button"
      role="option"
      id={"workspace-result-" + result.id}
      aria-posinset={position + 1}
      aria-setsize={size}
      style={{ top, height }}
      aria-selected={selected}
      tabIndex={-1}
      className={result.match?.snippet ? "search-body-result" : undefined}
      title={result.title}
      onPointerMove={(event) => {
        // Chromium can re-target a stationary pointer when rows move under it.
        if (
          !selected &&
          event.pointerType !== "touch" &&
          (event.movementX || event.movementY)
        )
          onHighlight(index);
      }}
      onClick={() => onChoose(index)}
    >
      {result.match?.note.icon ? (
        <NoteIcon note={result.match.note} repository={repository} />
      ) : (
        <result.Icon size={16} strokeWidth={1.7} />
      )}
      <span className="search-result-title">
        {highlighted(result.title, result.match?.terms ?? [])}
      </span>
      {result.match?.snippet && (
        <small className="search-snippet">
          {highlighted(result.match.snippet, result.match.terms)}
        </small>
      )}
      {result.detail && (
        <small className="search-result-parent">{result.detail}</small>
      )}
      {result.shortcut && <kbd>{result.shortcut}</kbd>}
    </button>
  );
});

// The dialog is at most 504px tall. Keep a screen above and below the
// current scroll range so normal wheel events don't need a React commit.
const page = 512;
const labelHeight = 31;

function layout(groups: Group[], narrow: boolean) {
  let index = 0,
    offset = 0;
  return groups
    .filter((group) => group.items.length)
    .map(({ label, items }) => {
      const start = index;
      const origin = offset + labelHeight;
      let height = 0;
      const rows = items.map((result) => {
        const top = height;
        const h = result.match?.snippet ? 54 : narrow ? 44 : 35;
        height += h;
        return { result, height: h, top, index: index++ };
      });
      offset = origin + height;
      return { label, start, origin, height, rows };
    });
}

function firstAt(rows: Row[], y: number) {
  let lo = 0,
    hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid].top + rows[mid].height <= y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function SearchResults({
  groups,
  active,
  emptyLabel,
  ...controls
}: Controls & { groups: Group[]; active: number; emptyLabel: string }) {
  const { t } = useLanguage();
  const [media] = useState(() => matchMedia("(max-width: 599px)"));
  const [narrow, setNarrow] = useState(media.matches);
  const [band, setBand] = useState(0);
  useEffect(() => {
    const resize = () => setNarrow(media.matches);
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, [media]);
  const sections = useMemo(() => layout(groups, narrow), [groups, narrow]);

  return (
    <div
      className="search-results"
      onScroll={(event) =>
        setBand(Math.floor(event.currentTarget.scrollTop / page))
      }
    >
      <div
        id="workspace-search-results"
        role="listbox"
        aria-label={t("搜索结果")}
      >
        {sections.map(({ label, rows, height, start, origin }) => {
          const first = firstAt(rows, (band - 1) * page - origin);
          const end = firstAt(rows, (band + 3) * page - origin);
          const visible = rows.slice(first, end);
          // Keep aria-activedescendant and keyboard wrap targets mounted,
          // even after scrolling well beyond the selected item.
          const selected = active - start;
          if (rows[selected]) {
            if (selected < first) visible.unshift(rows[selected]);
            else if (selected >= end) visible.push(rows[selected]);
          }
          return (
            <div role="group" aria-label={label} key={label}>
              <div
                className="search-group-label"
                style={{ height: labelHeight }}
                aria-hidden="true"
              >
                {label}
              </div>
              <div style={{ position: "relative", height }}>
                {visible.map((row) => (
                  <Option
                    key={row.result.id}
                    {...row}
                    {...controls}
                    selected={row.index === active}
                    position={row.index - start}
                    size={rows.length}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {!sections.length && (
        <p role="status" className="search-empty">
          {emptyLabel}
        </p>
      )}
    </div>
  );
}
