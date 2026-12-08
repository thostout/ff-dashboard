// freshness.ts — is the stored data too old to trust?
// Injury news changes daily, so a lineup check on 2-day-old data could be
// wrong. The page uses this to show a "run npm run refresh" warning.
// Pure, like the others: `now` is passed in so tests control the clock.

const MS_PER_HOUR = 60 * 60 * 1000;

// How many hours old an ISO timestamp is, as of `now`.
export function ageInHours(isoTime: string, now: Date): number {
  return (now.getTime() - new Date(isoTime).getTime()) / MS_PER_HOUR;
}

// True if the data is older than `maxHours` (default 12).
// An unreadable timestamp counts as stale: if we can't tell how old the data
// is, the safe answer is "don't trust it". (new Date("garbage") gives an
// "Invalid Date" whose time is NaN, and NaN > 12 is false, so we check
// for NaN explicitly.)
export function isStale(isoTime: string, now: Date, maxHours = 12): boolean {
  const age = ageInHours(isoTime, now);
  return Number.isNaN(age) || age > maxHours;
}
