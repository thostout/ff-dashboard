// types.ts — shapes of the data the server sends, shared by components.
// These mirror server/src/store.ts (RosterRow) and server/src/conflicts.ts
// (ByeWeek). The web app and server are separate projects and can't import
// each other's code, so if the server's shapes change, update these too.

export type Slot = "starter" | "bench" | "ir";

// One player on your roster (from /api/roster, and inside /api/byes).
export type RosterRow = {
  name: string;
  position: string | null;
  nflTeam: string | null; // null = not on an NFL team (released)
  byeWeek: number | null;
  slot: Slot;
};

// One upcoming week with someone on bye (from /api/byes).
export type ByeWeek = {
  week: number;
  onBye: RosterRow[];
  startersOnBye: RosterRow[];
  uncoveredPositions: string[];
};
