// types.ts — shapes of the data the server sends, shared by components.
// These mirror server/src/store.ts (RosterRow), server/src/conflicts.ts
// (ByeWeek), and server/src/lineupCheck.ts (LineupFlag, LineupCheck). The web app and server are separate projects and can't import
// each other's code, so if the server's shapes change, update these too.

export type Slot = "starter" | "bench" | "ir";

// One player on your roster (from /api/roster, and inside /api/byes).
export type RosterRow = {
  name: string;
  position: string | null;
  nflTeam: string | null; // null = not on an NFL team (released)
  byeWeek: number | null;
  slot: Slot;
  injuryStatus: string | null; // "ACTIVE", "QUESTIONABLE", "OUT", ... (null for D/ST)
  // This week's game; all null on a bye.
  opponent: string | null;
  isHome: boolean | null;
  kickoff: string | null; // ISO time (UTC)
};

// One starter who won't or might not play this week (from /api/lineup-check).
export type LineupFlag = {
  player: RosterRow;
  reason: "bye" | "out" | "questionable";
  label: string; // "BYE", "OUT", "IR", "Q", ...
};

// The whole /api/lineup-check reply.
export type LineupCheck = {
  week: number;
  flags: LineupFlag[];
  uncoveredPositions: string[];
  lastRefreshed: string;
  stale: boolean; // data over 12 hours old
};

// One upcoming week with someone on bye (from /api/byes).
export type ByeWeek = {
  week: number;
  onBye: RosterRow[];
  startersOnBye: RosterRow[];
  uncoveredPositions: string[];
};
