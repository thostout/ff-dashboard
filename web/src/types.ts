// types.ts — shapes of the data the server sends, shared by components.
// These mirror server/src/store.ts (RosterRow), server/src/conflicts.ts
// (ByeWeek), and server/src/lineupCheck.ts (LineupFlag, LineupCheck). The web app and server are separate projects and can't import
// each other's code, so if the server's shapes change, update these too.

export type Slot = "starter" | "bench" | "ir";

// One player on your roster (from /api/roster, and inside /api/byes).
export type RosterRow = {
  playerId: number;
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
  // Step 6: rest-of-season value (only sent by /api/roster). null = can't be valued.
  value?: PlayerValue | null;
};

// How much a player is worth (mirrors server/src/valuation.ts).
export type PlayerValue = {
  ppg: number; // expected fantasy points per game
  vor: number; // points per game above a free replacement at his position
  posRank: number; // 1 = best at his position in the league, by ppg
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

// --- Response shapes, one per route (Step 5.75: used with useApi<...>) ------

// /api/roster
export type RosterResponse = {
  players: RosterRow[];
  currentWeek: number | null;
  lastRefreshed: string | null; // ISO time of the last `npm run refresh`
};

// /api/byes
export type ByesResponse = { currentWeek: number; weeks: ByeWeek[] };

// /api/health
export type Health = { status: string; time: string };

// /api/matchup. Mirrors server/src/matchup.ts.
export type TeamScore = { name: string; points: number; projected: number | null };
export type MatchupData = {
  week: number;
  isPlayoff: boolean;
  me: TeamScore;
  opponent: TeamScore | null; // null = bye week
  status: "in_progress" | "won" | "lost" | "tie";
};
// One game between two other teams in your league (Step 5.75).
export type LeagueGame = {
  home: TeamScore;
  away: TeamScore | null; // null = that team has a bye
  winner: "home" | "away" | "tie" | null; // null = still being played
};
// One row of the league table. Mirrors server/src/standings.ts.
export type Standing = {
  rank: number; // 1 = first place
  name: string;
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number;
  isMe: boolean;
  inPlayoffs: boolean;
};
export type Standings = { playoffTeams: number | null; teams: Standing[] };

export type MatchupResponse = {
  matchup: MatchupData | null; // null = you have no game this week
  league?: LeagueGame[]; // `?`: missing if talking to an older server
  standings?: Standings; // same: missing on an older server
};
