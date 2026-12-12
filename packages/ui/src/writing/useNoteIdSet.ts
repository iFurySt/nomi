import { useEffect, useState } from "react";

// Device-only view preferences. Keep the set in memory if storage is unavailable.
export function useNoteIdSet(storageKey: string) {
  const [ids, setIds] = useState<Set<string>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "[]");
      return new Set(
        Array.isArray(saved)
          ? saved.filter((id) => typeof id === "string")
          : [],
      );
    } catch {
      return new Set();
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify([...ids]));
    } catch {
      /* Optional view preference. */
    }
  }, [ids, storageKey]);
  return [ids, setIds] as const;
}
