// lineupCheck.ts — the "Saturday check" (Step 5.5): which of your STARTERS
// this week won't play, or might not?
//
// Pure function: roster + week + the current time in, a list of flags out.
// The current time (`now`) is passed IN rather than read inside with
// `new Date()`. That way tests can pretend it's any moment ("Saturday
// morning", "Sunday after kickoff") and get the same answer every run.
//
// Rules (from the Step 5.5 plan), checked in this order for each starter:
//   1. NFL team on bye this week             -> "bye"           (won't play)
//   2. Not on any NFL team (released)        -> "out", "FA"     (won't play)
//   3. OUT / INJURY_RESERVE / SUSPENSION     -> "out"           (won't play)
//   4. Any other non-healthy status (Q, D..) -> "questionable"  (might not play)
//   Skip anyone whose game already started: they're locked, nothing to do.
// Plus: for each flagged position, is there ANY healthy, non-bye, non-IR
// player you could swap in? If not, that position is "uncovered".
import type { RosterRow } from "./store.js";

export type FlagReason = "bye" | "out" | "questionable";

export type LineupFlag = {
  player: RosterRow;
  reason: FlagReason;
  label: string; // short badge text: "BYE", "OUT", "IR", "SUSP", "FA", "Q", "D", ...
};

export type LineupCheck = {
  week: number;
  flags: LineupFlag[]; // won't-play first, then might-not-play
  uncoveredPositions: string[]; // positions with a flagged starter and nobody to swap in
};

// Statuses that mean "healthy". null = no status at all (e.g. a D/ST).
const HEALTHY = new Set(["ACTIVE", "NORMAL"]);
// Statuses that mean "definitely won't play", with their badge text.
// A Map is a dict with any key type (Python: dict). .get() returns undefined
// for keys that aren't there, like Python's dict.get().
const WONT_PLAY = new Map([
  ["OUT", "OUT"],
  ["INJURY_RESERVE", "IR"],
  ["SUSPENSION", "SUSP"],
]);
// Badge text for "might not play" statuses we know about. Anything else
// unhealthy just shows its raw status.
const MIGHT_NOT_LABELS: Record<string, string> = { QUESTIONABLE: "Q", DOUBTFUL: "D" };

const POSITION_ORDER = ["QB", "RB", "WR", "TE", "K", "D/ST"];

// Has this player's game already kicked off? (Then they're locked in.)
// Exported for lineupAdvice.ts (Step 7), which follows the same rule.
export function isLocked(p: Pick<RosterRow, "kickoff">, now: Date): boolean {
  return p.kickoff !== null && new Date(p.kickoff).getTime() <= now.getTime();
}

// Might this player not play? True for Q, D and any unknown unhealthy
// status; false when healthy (or no status) and for OUT/IR/SUSP, which are
// "won't play" (their projection is already 0). The same rule problemFor()
// uses below. Exported for lineupAdvice.ts, so a questionable START
// suggestion is shown as conditional.
export function mightNotPlay(status: string | null): boolean {
  return status !== null && !HEALTHY.has(status) && !WONT_PLAY.has(status);
}

// Why (if at all) this player won't or might not play this week.
// Returns null when they're good to go. Used for starters AND for checking
// whether a bench player could replace one.
function problemFor(p: RosterRow, week: number): Omit<LineupFlag, "player"> | null {
  if (p.byeWeek === week) return { reason: "bye", label: "BYE" };
  if (p.nflTeam === null) return { reason: "out", label: "FA" };

  const status = p.injuryStatus;
  if (status === null || HEALTHY.has(status)) return null;

  const wontPlayLabel = WONT_PLAY.get(status);
  if (wontPlayLabel !== undefined) return { reason: "out", label: wontPlayLabel };

  // Unknown or "maybe" status: treat as might-not-play. A false alarm is
  // cheaper than missing a real problem.
  return { reason: "questionable", label: MIGHT_NOT_LABELS[status] ?? status };
}

export function checkLineup(roster: RosterRow[], week: number, now: Date): LineupCheck {
  // 1. Flag every unlocked starter with a problem.
  const flags: LineupFlag[] = [];
  for (const p of roster) {
    if (p.slot !== "starter" || isLocked(p, now)) continue;
    const problem = problemFor(p, week);
    // `{ player: p, ...problem }` = a new object with player plus the
    // problem's reason and label (Python: {"player": p, **problem}).
    if (problem) flags.push({ player: p, ...problem });
  }

  // Most serious first: "bye"/"out" (won't play) before "questionable".
  // Stable sort keeps the roster's order within each group.
  flags.sort((a, b) => Number(a.reason === "questionable") - Number(b.reason === "questionable"));

  // 2. For positions that have a flagged starter, is anyone available to swap in?
  // "Available" = not a starter, not on IR, no problem this week, game not started.
  const flaggedPositions = new Set(flags.map((f) => f.player.position));
  const uncoveredPositions = POSITION_ORDER.filter((pos) => {
    if (!flaggedPositions.has(pos)) return false;
    const canSwapIn = roster.some(
      (p) =>
        p.position === pos &&
        p.slot === "bench" &&
        !isLocked(p, now) &&
        problemFor(p, week) === null,
    );
    return !canSwapIn; // `.some` = Python's any()
  });

  return { week, flags, uncoveredPositions };
}
