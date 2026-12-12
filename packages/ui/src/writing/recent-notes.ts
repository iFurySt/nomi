import { searchHistory } from "./search-history";

function storageKey(profile: string, documentId: string) {
  return JSON.stringify(["nomi.recent-notes", profile, documentId]);
}

export function recentNoteIds(profile: string, documentId: string): string[] {
  try {
    const ids = JSON.parse(
      localStorage.getItem(storageKey(profile, documentId)) || "[]",
    );
    return Array.isArray(ids)
      ? ids.filter((id) => typeof id === "string").slice(0, 5)
      : [];
  } catch {
    return [];
  }
}

export function recordNoteVisit(
  profile: string,
  documentId: string,
  id: string,
) {
  const ids = recentNoteIds(profile, documentId);
  if (ids[0] === id) return;
  searchHistory(profile, documentId).visit(id);
  try {
    localStorage.setItem(
      storageKey(profile, documentId),
      JSON.stringify(
        [id, ...ids.filter((previous) => previous !== id)].slice(0, 5),
      ),
    );
  } catch {
    // Navigation remains available when local preferences cannot be saved.
  }
}
