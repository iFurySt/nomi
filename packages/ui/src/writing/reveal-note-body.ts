// Block navigation can arrive before the requested note has mounted. The caller
// retries while React opens its body, leaving the saved default view intact.
export const revealBodyEvent = "nomi:reveal-note-body";
export function revealNoteBody(id: string) {
  const page = document.querySelector<HTMLElement>(
    `[data-search-note="${CSS.escape(id)}"]`,
  );
  if (!page || page.closest('[data-note-view="document"]')) return page;
  window.dispatchEvent(new CustomEvent(revealBodyEvent, { detail: id }));
  return null;
}
