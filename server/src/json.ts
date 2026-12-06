// json.ts — small helpers for checking JSON we didn't create (ESPN's).
// Shared by the parsers (roster.ts, matchup.ts) so the logic lives in one place.

// Is `x` a plain object (dict-like), not null or an array?
// Python analogy: isinstance(x, dict).
// The `x is Record<string, unknown>` return type is a "type guard": when it
// returns true, TypeScript then treats x as an object we can read keys from.
export function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

// Returns x if it's a real number, otherwise null.
// (NaN is technically typeof "number" in JS, so we rule it out too.)
// Python analogy: x if isinstance(x, (int, float)) else None
export function numberOrNull(x: unknown): number | null {
  return typeof x === "number" && !Number.isNaN(x) ? x : null;
}
