import type { CanvasDocument, CanvasNote } from "@nomi/core";
import { normalizeQuery, type SearchBoost } from "./search-history";

interface Passage {
  blockId: string;
  text: string;
  lower: string;
  heading: boolean;
}
interface Entry {
  title: string;
  sources: string[];
  blocks: string[];
  passages: Passage[];
  terms: Set<string>;
  length: number;
}
export interface NoteMatch {
  note: CanvasNote;
  score: number;
  terms: string[];
  preferred?: boolean;
  passage?: Passage;
  snippet?: string;
}

// Index individual Han characters so a phrase can begin anywhere in a sentence.
// Retain the original text for phrase verification, snippets and navigation.
const words = /\p{Script=Han}|(?:(?!\p{Script=Han})[\p{L}\p{N}])+/gu;
function tokens(text: string) {
  return text.match(words) ?? [];
}

function passagesFor(blockId: string, source: string): Passage[] {
  const passages: Passage[] = [];
  let fenced = false;
  for (const line of source.split("\n")) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    const text = (
      fenced
        ? line
        : line
            .replace(/!?\[([^\]]*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, "$1")
            .replace(/^\s*(?:#{1,6}|>|[-*+] (?:\[[ xX]\])?)\s*/, "")
            .replace(/\*\*|~~|`/g, "")
    )
      .trim()
      .replace(/\s+/g, " ");
    if (text)
      passages.push({
        blockId,
        text,
        lower: text.toLowerCase(),
        heading: !fenced && /^\s*#{1,6}\s/.test(line),
      });
  }
  return passages;
}

function oneEdit(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length > b.length) return oneEdit(b, a);
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] &&
      a[i + 1] === b[i] &&
      a.slice(i + 2) === b.slice(i + 2))
  );
}

function snippet(passage: Passage, terms: string[], offset?: number) {
  const at =
    offset ??
    Math.min(
      ...terms.map((t) => passage.lower.indexOf(t)).filter((i) => i >= 0),
    );
  const start = Math.max(0, at - 18);
  return (
    (start ? "…" : "") +
    passage.text.slice(start, start + 120) +
    (passage.text.length > start + 120 ? "…" : "")
  );
}

// Match a compact window in either order. Never join unrelated paragraphs.
function nearby(text: string, words: string[], width: number) {
  const positions = words.map((word) => text.indexOf(word));
  while (!positions.includes(-1)) {
    const start = Math.min(...positions);
    if (positions.every((pos, i) => pos + words[i].length <= start + width))
      return start;
    const i = positions.indexOf(start);
    positions[i] = text.indexOf(words[i], start + 1);
  }
  return -1;
}

export class NoteSearchIndex {
  private entries = new Map<string, Entry>();
  private postings = new Map<string, Set<string>>();
  private totalLength = 0;

  get empty() {
    return this.entries.size === 0;
  }

  private remove(id: string) {
    const entry = this.entries.get(id);
    if (!entry) return;
    for (const term of entry.terms) {
      const ids = this.postings.get(term)!;
      ids.delete(id);
      if (!ids.size) this.postings.delete(term);
    }
    this.totalLength -= entry.length;
    this.entries.delete(id);
  }

  update(library: Pick<CanvasDocument, "blocks" | "notes">) {
    const blocks = new Map(library.blocks.map((b) => [b.id, b]));
    const active = new Set(library.notes.map((n) => n.id));
    for (const id of this.entries.keys()) if (!active.has(id)) this.remove(id);
    for (const note of library.notes) {
      const previous = this.entries.get(note.id);
      const sources = note.blocks.map((id) => {
        const b = blocks.get(id);
        if (b?.type === "markdown") return b.source;
        if (b?.type === "shape") return b.text;
        if (b?.type === "image") return b.caption ?? "";
        return "";
      });
      const title = normalizeQuery(note.title);
      if (
        previous &&
        previous.title === title &&
        previous.sources.length === sources.length &&
        sources.every(
          (s, i) =>
            previous.blocks[i] === note.blocks[i] && previous.sources[i] === s,
        )
      )
        continue;
      this.remove(note.id);
      const passages = sources.flatMap((s, i) =>
        passagesFor(note.blocks[i], s),
      );
      const terms = new Set(tokens(title));
      let length = 0;
      for (const passage of passages) {
        const parts = tokens(passage.lower);
        length += parts.length;
        for (const term of parts) terms.add(term);
      }
      for (const term of terms) {
        let ids = this.postings.get(term);
        if (!ids) {
          ids = new Set();
          this.postings.set(term, ids);
        }
        ids.add(note.id);
      }
      this.entries.set(note.id, {
        title,
        sources,
        blocks: [...note.blocks],
        passages,
        terms,
        length,
      });
      this.totalLength += length;
    }
  }

  private candidates(term: string) {
    const parts = tokens(term);
    const word = parts[0];
    if (!word) return new Set(this.entries.keys());
    // A single common first character can occur in almost every document.
    const han = parts.filter((part) => /^\p{Script=Han}$/u.test(part));
    if (han.length) {
      const sets = han
        .map((char) => this.postings.get(char) ?? new Set<string>())
        .sort((a, b) => a.size - b.size);
      return new Set(
        [...sets[0]].filter((id) => sets.every((set) => set.has(id))),
      );
    }
    const ids = new Set<string>();
    for (const [token, notes] of this.postings)
      if (token.includes(word)) for (const id of notes) ids.add(id);
    return ids;
  }

  // Query-only expansion reuses the original postings and BM25. Keep these
  // results separate so a late native response cannot reshuffle literal hits.
  related(
    notes: CanvasNote[],
    needle: string,
    words: string[],
    literal: NoteMatch[],
    boosts?: Map<string, SearchBoost>,
    scope: "all" | "title" | "body" = "all",
  ): NoteMatch[] {
    if (
      words.length < 2 ||
      words.length > 5 ||
      words.some((w) => w.length < 2) ||
      new Set(words).size !== words.length ||
      words.join("") !== needle
    )
      return [];
    const seen = new Set(literal.map((m) => m.note.id));
    const width = needle.length + 12;
    const results: NoteMatch[] = [];
    for (const match of this.search(notes, words.join(" "), boosts, scope)) {
      if (seen.has(match.note.id)) continue;
      const entry = this.entries.get(match.note.id)!;
      if (scope !== "body" && nearby(entry.title, words, width) >= 0) {
        results.push(match);
        continue;
      }
      if (scope === "title") continue;
      for (const passage of entry.passages) {
        const start = nearby(passage.lower, words, width);
        if (start < 0) continue;
        results.push({
          ...match,
          passage,
          snippet: snippet(passage, words, start),
        });
        break;
      }
    }
    return results;
  }

  search(
    notes: CanvasNote[],
    query: string,
    boosts = new Map<string, SearchBoost>(),
    scope: "all" | "title" | "body" = "all",
  ) {
    const needle = normalizeQuery(query);
    if (!needle) return [];
    const terms = [...new Set(needle.split(" "))];
    const sets = terms.map((term) => this.candidates(term));
    const count = this.entries.size;
    const average = this.totalLength / count || 1;
    const idfs = sets.map((ids) =>
      Math.log(1 + (count - ids.size + 0.5) / (ids.size + 0.5)),
    );
    const maxIdf = idfs.reduce((sum, value) => sum + value, 0);
    const results: NoteMatch[] = [];
    for (const note of notes) {
      const entry = this.entries.get(note.id);
      if (!entry || !sets.every((ids) => ids.has(note.id))) continue;
      const title = scope === "body" ? "" : entry.title;
      const passages = scope === "title" ? [] : entry.passages;
      const length = entry.length;
      const titleHits = terms.filter((t) => title.includes(t)).length;
      const frequencies = terms.map(() => 0);
      let best: Passage | undefined;
      let bestScore = 0;
      for (const passage of passages) {
        let score = 0;
        for (const [i, term] of terms.entries()) {
          const at = passage.lower.indexOf(term);
          if (at < 0) continue;
          let exact = false;
          for (
            let pos = at;
            pos >= 0;
            pos = passage.lower.indexOf(term, pos + term.length)
          ) {
            const whole = !/[a-z0-9]/.test(
              passage.lower.charAt(pos - 1) +
                passage.lower.charAt(pos + term.length),
            );
            exact ||= whole;
            frequencies[i] += (whole ? 1 : 0.35) * (passage.heading ? 2 : 1);
          }
          score += 1 + (exact ? 0.25 : 0);
        }
        if (score && passage.heading) score += 0.4;
        if (score > bestScore) {
          best = passage;
          bestScore = score;
        }
      }
      if (terms.some((t, i) => !title.includes(t) && !frequencies[i])) continue;
      // BM25 with k1=1.2, b=0.75, normalized to a bounded 25-point contribution.
      const penalty = 1.2 * (0.25 + (0.75 * length) / average);
      const body =
        frequencies.reduce(
          (sum, tf, i) => sum + (idfs[i] * tf) / (tf + penalty),
          0,
        ) / maxIdf;
      const inTitle = titleHits === terms.length;
      const titleScore =
        title === needle
          ? 40
          : title.startsWith(needle)
            ? 33
            : title.includes(needle)
              ? 30
              : inTitle
                ? 27
                : (15 * titleHits) / terms.length;
      const { visits = 0, preference = 0 } = boosts.get(note.id) ?? {};
      // Repeated choices can turn even a body match into a quick-open shortcut.
      // Prefix inheritance alone cannot trigger this promotion.
      const preferred = preference >= 14;
      const score =
        (preferred ? Math.max(28, titleScore) : titleScore) +
        (inTitle || preferred ? 4 : 25) * body +
        visits +
        preference;
      const passage = inTitle ? undefined : best;
      results.push({
        note,
        terms,
        score,
        preferred,
        passage,
        snippet: passage && snippet(passage, terms),
      });
    }
    if (
      scope !== "body" &&
      !results.length &&
      /^[a-z0-9]{4,48}$/.test(needle)
    ) {
      for (const note of notes) {
        const title = this.entries.get(note.id)?.title ?? "";
        const word = tokens(title).find((word) => oneEdit(needle, word));
        if (word) {
          const { visits = 0, preference = 0 } = boosts.get(note.id) ?? {};
          results.push({
            note,
            terms: [word],
            score: visits + preference + (title === word ? 5 : 0),
          });
        }
      }
    }
    return results.sort(
      (a, b) =>
        Number(!!a.passage && !a.preferred) -
          Number(!!b.passage && !b.preferred) || b.score - a.score,
    );
  }
}
