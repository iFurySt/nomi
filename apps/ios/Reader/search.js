import { NoteSearchIndex } from "../../../packages/ui/src/writing/note-search";
import {
  normalizeQuery,
  searchHistory,
} from "../../../packages/ui/src/writing/search-history";
import { canSegmentQuery } from "../../../packages/core/src/search-query";

const index = new NoteSearchIndex();
let notes = [];
// This standalone JSContext has no browser storage. Swift owns one bounded
// aggregate per library and never sends the note text to the preference store.
let signals = "[]";
const storage = {
  getItem: () => signals,
  setItem: (_, value) => {
    signals = value;
  },
};
function history() {
  return searchHistory("mobile", "library", Date.now(), storage);
}

export function restore(value) {
  signals = value;
}
export function record(action, id, query, position) {
  history()[action](id, query, position);
  return signals;
}
export function update(rows) {
  const blocks = [];
  notes = rows.map(({ id, title, sources }) => ({
    id,
    title,
    blocks: sources.map((source, i) => {
      const key = id + "/" + i;
      blocks.push({ id: key, type: "markdown", source });
      return key;
    }),
  }));
  index.update({ notes, blocks });
}
function result({ note, terms, snippet, passage, preferred }) {
  return {
    id: note.id,
    terms,
    snippet: snippet ?? "",
    body: !!passage && !preferred,
    block: passage ? Number(passage.blockId.split("/").pop()) : -1,
    line: passage?.text ?? "",
  };
}
export function search(query, scope) {
  if (!query.trim()) {
    const available = new Set(notes.map((n) => n.id));
    return history()
      .recent()
      .filter((id) => available.has(id))
      .slice(0, 5)
      .map((id) => ({ id, terms: [] }));
  }
  return index.search(notes, query, history().boosts(query), scope).map(result);
}
export function segmentationQuery(query) {
  const needle = normalizeQuery(query);
  return canSegmentQuery(needle) ? needle : "";
}
export function related(needle, scope, words, literalIDs) {
  const literal = literalIDs.map((id) => ({ note: { id } }));
  return index
    .related(notes, needle, words, literal, history().boosts(needle), scope)
    .map(result);
}
