import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { ArrowDown, ArrowUp, Search, X } from "../components/icons";
import { HintButton } from "../components/Tooltip";
import {
  useShortcuts,
  workspaceShortcut,
} from "../components/workspace-shortcuts";
import { useLanguage } from "../i18n/language";
import {
  findInNote,
  highlightMatches,
  resolveHit,
  revealHit,
  type NoteMatch,
  type NoteRow,
} from "./findInNote";
import "./note-find.css";

const emptyMatches: NoteMatch[] = [];

function selectedText(pane: HTMLElement) {
  const target = document.activeElement;
  if (
    pane.contains(target) &&
    (target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement)
  )
    return target.value.slice(
      target.selectionStart ?? 0,
      target.selectionEnd ?? 0,
    );
  const selection = window.getSelection();
  if (
    selection &&
    pane.contains(selection.anchorNode) &&
    pane.contains(selection.focusNode)
  )
    return selection.toString();
  return "";
}

export function NoteFind({
  scroll,
}: {
  scroll: RefObject<HTMLDivElement | null>;
}) {
  const { t } = useLanguage();
  const { bindings } = useShortcuts();
  const bar = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const previous = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState<string>();
  const cache = useRef<NoteRow[] | undefined>(undefined);
  const [result, setResult] = useState<{
    query: string;
    matches: NoteMatch[];
  }>();
  const hits = result && result.query === query ? result.matches : emptyMatches;
  const searching = query !== result?.query;
  const [index, setIndex] = useState(0);
  const open = query !== undefined;
  const pending = useRef<((step: number) => void) | null>(null);
  const shouldReveal = useRef(false);

  function close() {
    setQuery(undefined);
    setResult(undefined);
    setIndex(0);
    if (bar.current?.contains(document.activeElement))
      previous.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    function key(event: KeyboardEvent) {
      const pane = scroll.current;
      if (
        !pane ||
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229
      )
        return;
      if (
        event.key === "Escape" &&
        bar.current &&
        (bar.current.contains(event.target as Node) ||
          pane.contains(event.target as Node))
      ) {
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.shiftKey ||
        event.altKey ||
        event.key.toLowerCase() !== "f" ||
        workspaceShortcut(event, bindings) ||
        document.querySelector(
          '[role="dialog"],[role="alertdialog"],[role="menu"][data-state="open"]',
        )
      )
        return;
      event.preventDefault();
      if (event.repeat) return;
      if (!bar.current?.contains(document.activeElement)) {
        previous.current =
          document.activeElement instanceof HTMLElement &&
          pane.contains(document.activeElement)
            ? document.activeElement
            : pane;
        const selection = selectedText(pane).trim();
        setQuery((old) =>
          selection && !selection.includes("\n") ? selection : (old ?? ""),
        );
      }
      input.current?.select();
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [scroll, bindings]);

  useLayoutEffect(() => {
    if (open) input.current?.select();
  }, [open]);

  useLayoutEffect(() => {
    const article =
      scroll.current?.querySelector<HTMLElement>(".writing-article");
    if (!article || !query) {
      cache.current = undefined;
      setResult(undefined);
      setIndex(0);
      return;
    }
    const controller = new AbortController();
    let timer: number | undefined;
    let running = false,
      dirty = false,
      initial = true;
    let steps = 0;
    const navigate = (step: number) => {
      steps += step;
      if (!running) schedule(0);
    };
    const run = async () => {
      timer = undefined;
      running = true;
      dirty = false;
      const next = await findInNote(
        article,
        query,
        cache.current,
        controller.signal,
      );
      if (!next || controller.signal.aborted) return;
      running = false;
      if (!dirty) cache.current = next.rows;
      const reset = initial;
      initial = false;
      const step = steps;
      steps = 0;
      pending.current = null;
      shouldReveal.current = reset || step !== 0;
      setResult({ query, matches: next.matches });
      setIndex((i) => {
        const size = next.matches.length;
        const start = reset ? 0 : Math.min(i, size - 1);
        return size ? (start + (step % size) + size) % size : 0;
      });
      if (dirty) schedule(120);
    };
    function schedule(delay: number) {
      pending.current = navigate;
      clearTimeout(timer);
      timer = window.setTimeout(run, delay);
    }
    // Changes during a scan get one follow-up pass. They never postpone
    // feedback for a paste or a new query.
    function changed() {
      cache.current = undefined;
      dirty = true;
      if (!running && timer === undefined) schedule(120);
    }
    schedule(0);
    const observer = new MutationObserver((records) => {
      if (
        records.some(
          ({ target }) =>
            !(
              target instanceof Element ? target : target.parentElement
            )?.closest('.writing-block-gutter,[aria-hidden="true"]'),
        )
      )
        changed();
    });
    observer.observe(article, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["hidden", "value", "data-editing"],
    });
    article.addEventListener("input", changed);
    return () => {
      clearTimeout(timer);
      controller.abort();
      pending.current = null;
      if (observer.takeRecords().length) cache.current = undefined;
      observer.disconnect();
      article.removeEventListener("input", changed);
    };
  }, [query, scroll]);

  useLayoutEffect(() => {
    if (hits.length && scroll.current)
      return highlightMatches(hits, scroll.current);
  }, [hits, scroll]);

  useLayoutEffect(() => {
    const hit = hits[index] && resolveHit(hits[index]);
    if (!hit || !bar.current || !scroll.current) {
      bar.current?.removeAttribute("data-bottom");
      return;
    }
    if (hit.range && CSS.highlights) {
      const active = new Highlight(hit.range);
      active.priority = 1;
      CSS.highlights.set("nomi-current", active);
    }
    if (!hit.range || hit.element.matches(".record-preview"))
      hit.element.setAttribute("data-find-current", "");
    if (shouldReveal.current && bar.current.contains(document.activeElement))
      revealHit(hit, scroll.current, bar.current);
    shouldReveal.current = false;
    return () => {
      CSS.highlights?.delete("nomi-current");
      if (!hit.range || hit.element.matches(".record-preview"))
        hit.element.removeAttribute("data-find-current");
    };
  }, [hits, index, scroll]);

  function move(step: number) {
    input.current?.focus();
    if (pending.current) return pending.current(step);
    if (!hits.length) return;
    shouldReveal.current = true;
    setIndex((i) => (i + step + hits.length) % hits.length);
    if (hits.length === 1 && scroll.current && bar.current) {
      const hit = resolveHit(hits[0]);
      if (hit) revealHit(hit, scroll.current, bar.current);
    }
  }

  if (!open) return null;
  return (
    <div
      className="note-find action-surface action-row action-compact"
      ref={bar}
      role="search"
      aria-label={t("Find in note")}
    >
      <Search size={16} aria-hidden="true" />
      <input
        ref={input}
        spellCheck={false}
        autoComplete="off"
        placeholder={t("Find in note")}
        aria-label={t("Find in note")}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (
            e.key !== "Enter" ||
            e.nativeEvent.isComposing ||
            e.keyCode === 229
          )
            return;
          e.preventDefault();
          e.stopPropagation();
          move(e.shiftKey ? -1 : 1);
        }}
      />
      {query && (
        <>
          <span className="note-find-count" role="status" aria-busy={searching}>
            {searching
              ? "…"
              : `${hits.length ? index + 1 : 0} / ${hits.length}`}
          </span>
          <HintButton
            aria-label={t("Previous match")}
            title={t("Previous match")}
            side="bottom"
            shortcut="Shift+Enter"
            disabled={!hits.length}
            onClick={() => move(-1)}
          >
            <ArrowUp size={16} />
          </HintButton>
          <HintButton
            aria-label={t("Next match")}
            title={t("Next match")}
            side="bottom"
            shortcut="Enter"
            disabled={!hits.length}
            onClick={() => move(1)}
          >
            <ArrowDown size={16} />
          </HintButton>
        </>
      )}
      <span className="action-divider" />
      <HintButton
        title={t("Close")}
        aria-label={t("Close")}
        side="bottom"
        shortcut="Escape"
        onClick={close}
      >
        <X size={16} />
      </HintButton>
    </div>
  );
}
