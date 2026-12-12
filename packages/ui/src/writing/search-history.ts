// Only aggregate visits and choices. A 30-day half-life lets new habits take over.
export type SearchBoost = { visits: number; preference: number };
type Signal = { id: string; query: string; score: number; time: number };
const halfLife = 30 * 86400000;
function weight(signal: Signal, now: number) {
  return signal.score * 2 ** (-Math.max(0, now - signal.time) / halfLife);
}

export function normalizeQuery(text: string) {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

export function searchHistory(
  profile: string,
  documentId: string,
  now = Date.now(),
  storage?: Pick<Storage, "getItem" | "setItem">,
) {
  const key = JSON.stringify(["nomi.search-history.v1", profile, documentId]);
  let entries: Signal[] = [];
  try {
    const data = JSON.parse((storage ?? localStorage).getItem(key) || "[]");
    if (Array.isArray(data))
      entries = data.filter(
        (s) =>
          typeof s?.id === "string" &&
          typeof s.query === "string" &&
          Number.isFinite(s.score) &&
          Number.isFinite(s.time) &&
          weight(s, now) > 0.05,
      );
  } catch {
    /* Private mode can disable local preferences. */
  }

  function add(id: string, query: string, gain: number) {
    const previous = entries.find((s) => s.id === id && s.query === query);
    const score = Math.min(24, gain + (previous ? weight(previous, now) : 0));
    entries = [
      { id, query, score, time: now },
      ...entries.filter((s) => s !== previous),
    ].slice(0, 2048);
    try {
      (storage ?? localStorage).setItem(key, JSON.stringify(entries));
    } catch {
      /* A full preferences store must not block opening a note. */
    }
  }
  return {
    recent() {
      return entries.filter((s) => !s.query).map((s) => s.id);
    },
    visit(id: string) {
      add(id, "", 1);
    },
    choose(id: string, text: string, position: number) {
      const query = normalizeQuery(text);
      if (!query || query.length > 128) return;
      // A quick correction should discount the previous choice more strongly.
      // Competing choices fade even after an old favourite hit the cap.
      const last = entries.find((s) => s.query === query);
      for (const s of entries)
        if (s.query === query && s.id !== id)
          s.score *= s === last && now - last.time < 5000 ? 0.25 : 0.75;
      add(id, query, position > 0 ? 1.35 : 1);
    },
    read(id: string, text: string) {
      const query = normalizeQuery(text);
      const last = entries.find((s) => s.query === query);
      if (query && last?.id === id) add(id, query, 0.5);
    },
    boosts(text: string) {
      const query = normalizeQuery(text);
      const scores = new Map<string, SearchBoost>();
      for (const s of entries) {
        const count = weight(s, now);
        let bonus = 0;
        if (!s.query) bonus = 6 * (1 - Math.exp(-count / 8));
        else if (s.query === query) bonus = 25 * (1 - Math.exp(-count / 4));
        else if (query.length >= 2 && s.query.startsWith(query))
          bonus =
            12 * (query.length / s.query.length) * (1 - Math.exp(-count / 4));
        if (!bonus) continue;
        const boost = scores.get(s.id) ?? { visits: 0, preference: 0 };
        // Related prefixes can suggest a shortcut, but never stack into one.
        if (s.query) boost.preference = Math.max(boost.preference, bonus);
        else boost.visits = bonus;
        scores.set(s.id, boost);
      }
      return scores;
    },
  };
}
