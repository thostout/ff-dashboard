// format.ts — small helpers that turn data into display text, shared by
// components so the same thing always looks the same everywhere.
import type { RosterRow } from "./types";

// "Sun 1:00 PM" in YOUR time zone (the server sends UTC).
export function formatKickoff(iso: string): string {
  return new Date(iso).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
}

// "@ NYG" (away) / "vs SF" (home), or "—" when there's no game (bye/unknown).
export function formatOpponent(p: RosterRow): string {
  if (p.opponent === null) return "—";
  return `${p.isHome ? "vs" : "@"} ${p.opponent}`;
}

// "Trey McBride (TE, ARI)"
export function describePlayer(p: RosterRow): string {
  return `${p.name} (${p.position ?? "?"}, ${p.nflTeam ?? "FA"})`;
}

// Short injury badge text for the roster table, or null if healthy (e.g. "Q").
// (The lineup check computes its own labels on the server; this one is just
// for showing everyone's status in the table.)
const STATUS_BADGE: Record<string, string> = {
  QUESTIONABLE: "Q",
  DOUBTFUL: "D",
  OUT: "OUT",
  INJURY_RESERVE: "IR",
  SUSPENSION: "SUSP",
};
export function statusBadge(status: string | null): string | null {
  if (status === null || status === "ACTIVE" || status === "NORMAL") return null;
  return STATUS_BADGE[status] ?? status;
}

// Which color a status label gets (Step 5.75). Red = WON'T play this week;
// everything else (Q, D, or a status we've never seen) = amber, "might not
// play". That matches the server's rule in lineupCheck.ts, where unknown
// statuses count as "questionable".
const WONT_PLAY = new Set(["BYE", "OUT", "IR", "SUSP", "FA"]); // Python: a set literal
export function labelTone(label: string): "danger" | "warn" {
  return WONT_PLAY.has(label) ? "danger" : "warn";
}
