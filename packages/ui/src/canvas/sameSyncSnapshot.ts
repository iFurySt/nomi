// Compare validated JSON snapshots without building two library-sized strings
// on the renderer. Like stableJSON, ignore object order and absent optional keys.
export function sameSyncSnapshot(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++)
      if (!sameSyncSnapshot(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>;
  for (const key of Object.keys(left)) {
    if (
      left[key] !== undefined &&
      (!Object.hasOwn(right, key) || !sameSyncSnapshot(left[key], right[key]))
    )
      return false;
  }
  return Object.keys(right).every(
    (key) =>
      right[key] === undefined ||
      (Object.hasOwn(left, key) && left[key] !== undefined),
  );
}
