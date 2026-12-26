import type { NoteMatch } from "./note-search";
import { revealNoteBody } from "./reveal-note-body";

let activeSearch = 0;

export function afterReading(id: string, onRead: () => void) {
  const route = "#/notes?note=" + encodeURIComponent(id);
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
    if (
      location.hash === route &&
      !document.hidden &&
      document.querySelector(`[data-search-note="${CSS.escape(id)}"]`)
    )
      onRead();
  }, 15000);
  function cancel() {
    clearTimeout(timer);
    controller.abort();
  }
  window.addEventListener(
    "hashchange",
    () => {
      if (location.hash !== route) cancel();
    },
    { signal: controller.signal },
  );
  document.addEventListener("visibilitychange", cancel, {
    signal: controller.signal,
  });
}

// Resolve the target only after the chosen article and its rich editors mount.
// DOM ranges keep the temporary highlight out of Markdown, Undo and the caret.
export function openSearchMatch({ note, passage, terms }: NoteMatch) {
  const request = ++activeSearch;
  const route = "#/notes?note=" + encodeURIComponent(note.id);
  location.hash = route;
  CSS.highlights?.delete("nomi-search");
  if (!passage) return;
  const deadline = performance.now() + 2500;
  function reveal() {
    if (request !== activeSearch || location.hash !== route || !passage) return;
    const row = revealNoteBody(note.id)?.querySelector<HTMLElement>(
      `[data-writing-block="${CSS.escape(passage.blockId)}"]`,
    );
    const content = row?.textContent?.toLowerCase();
    if (
      !terms.some((term) => content?.includes(term)) &&
      performance.now() < deadline
    ) {
      requestAnimationFrame(reveal);
      return;
    }
    if (!row) return;
    const lines = [
      ...row.querySelectorAll<HTMLElement>("p,h1,h2,h3,h4,h5,h6,td,th,pre,li"),
    ];
    const line =
      lines.find((el) =>
        el.textContent?.toLowerCase().includes(passage.lower),
      ) ??
      lines.find((el) =>
        terms.some((t) => el.textContent?.toLowerCase().includes(t)),
      ) ??
      row;
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    const ranges: Range[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      const text = node.data.toLowerCase();
      for (const term of terms) {
        const at = text.indexOf(term);
        if (at < 0 || at + term.length > node.length) continue;
        const range = new Range();
        range.setStart(node, at);
        range.setEnd(node, at + term.length);
        ranges.push(range);
      }
    }
    const pane = row.closest(".notes-scroll");
    const rect =
      ranges[0]?.getBoundingClientRect() ?? line.getBoundingClientRect();
    if (pane)
      pane.scrollTop +=
        rect.top - pane.getBoundingClientRect().top - pane.clientHeight * 0.38;
    if (ranges.length && CSS.highlights) {
      CSS.highlights.set("nomi-search", new Highlight(...ranges));
      setTimeout(() => {
        if (request === activeSearch) CSS.highlights.delete("nomi-search");
      }, 2200);
    }
  }
  requestAnimationFrame(reveal);
}
