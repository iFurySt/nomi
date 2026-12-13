// Explicit spaces, punctuation and code-like queries keep their literal meaning.
export function canSegmentQuery(query: unknown): query is string {
  return (
    typeof query === "string" &&
    query.length >= 4 &&
    query.length <= 48 &&
    /\p{Script=Han}/u.test(query) &&
    /^[\p{Script=Han}a-zA-Z0-9]+$/u.test(query)
  );
}
