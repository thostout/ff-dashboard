// store.ts — every read and write to the database goes through this file.
// Routes and the refresh script call these functions and never write SQL
// themselves, the same way only espn.ts talks to ESPN.
//
// Tested in store.test.ts with an in-memory database.
import type { DatabaseSync } from "node:sqlite";
import type { League } from "./league.js";

// Runs `fn` inside a TRANSACTION: either ALL of its writes are saved, or
// NONE are. If anything throws halfway, ROLLBACK undoes the partial work,
// so the database is never left half-updated.
// Python analogy: `with conn:` in sqlite3 does the same commit/rollback.
function inTransaction(db: DatabaseSync, fn: () => void): void {
  db.exec("BEGIN");
  try {
    fn();
    db.exec("COMMIT"); // make the changes permanent
  } catch (err) {
    db.exec("ROLLBACK"); // undo everything since BEGIN
    throw err; // re-raise so the caller still sees the error (Python: `raise`)
  }
}

// Replaces the stored league with a fresh snapshot, and logs a successful
// refresh. All in one transaction, so data and log always agree.
export function saveLeague(db: DatabaseSync, league: League, startedAt: Date): void {
  // "Prepared statements": SQL with ? placeholders, filled in by .run(...).
  // NEVER build SQL by gluing strings together (`"... VALUES ('" + name + "')"`):
  // a name containing a quote would break the SQL, or worse, change what it
  // does ("SQL injection"). Placeholders keep data and code separate.
  // Python sqlite3 uses the exact same ? style.
  const insertTeam = db.prepare("INSERT INTO teams (id, name, abbrev) VALUES (?, ?, ?)");
  const insertPlayer = db.prepare(
    "INSERT INTO players (id, full_name, position, pro_team_id, injury_status) VALUES (?, ?, ?, ?, ?)",
  );
  const insertSlot = db.prepare(
    "INSERT INTO roster_slots (team_id, player_id, lineup_slot_id) VALUES (?, ?, ?)",
  );

  inTransaction(db, () => {
    // Full replace: wipe the old snapshot, insert the new one.
    // Order matters because of the foreign keys: delete roster_slots
    // (which point at teams/players) BEFORE the rows they point at.
    db.exec("DELETE FROM roster_slots; DELETE FROM players; DELETE FROM teams;");

    for (const t of league.teams) insertTeam.run(t.id, t.name, t.abbrev);
    for (const p of league.players) {
      insertPlayer.run(p.id, p.fullName, p.position, p.proTeamId, p.injuryStatus);
    }
    for (const s of league.rosterSlots) insertSlot.run(s.teamId, s.playerId, s.lineupSlotId);

    db.prepare(
      "INSERT INTO refreshes (started_at, finished_at, ok, scoring_period) VALUES (?, ?, 1, ?)",
    ).run(startedAt.toISOString(), new Date().toISOString(), league.scoringPeriod);
  });
}

// Logs a FAILED refresh. The league data itself is untouched, so the site
// keeps showing the last good snapshot.
export function recordRefreshFailure(db: DatabaseSync, startedAt: Date, error: string): void {
  db.prepare(
    "INSERT INTO refreshes (started_at, finished_at, ok, error) VALUES (?, ?, 0, ?)",
  ).run(startedAt.toISOString(), new Date().toISOString(), error.slice(0, 500)); // cap the length
}

// The most recent SUCCESSFUL refresh, or null if there's never been one.
export function getLastRefresh(db: DatabaseSync): { finishedAt: string; scoringPeriod: number | null } | null {
  // ORDER BY id DESC = newest first; LIMIT 1 = just that one row.
  // .get() returns one row as an object (or undefined if there are none).
  const row = db
    .prepare("SELECT finished_at, scoring_period FROM refreshes WHERE ok = 1 ORDER BY id DESC LIMIT 1")
    .get();
  if (row === undefined) return null;
  return {
    finishedAt: String(row.finished_at),
    scoringPeriod: typeof row.scoring_period === "number" ? row.scoring_period : null,
  };
}

// Player names on one team, alphabetical. Returns null if the team doesn't
// exist (wrong ESPN_TEAM_ID), [] if it exists but has no players.
export function getRosterNames(db: DatabaseSync, teamId: number): string[] | null {
  const team = db.prepare("SELECT id FROM teams WHERE id = ?").get(teamId);
  if (team === undefined) return null;

  // JOIN = combine rows from two tables where the ids match.
  // In words: "for each roster slot on this team, look up the player it
  // points to, and give me that player's name."
  const rows = db
    .prepare(
      `SELECT players.full_name
         FROM roster_slots
         JOIN players ON players.id = roster_slots.player_id
        WHERE roster_slots.team_id = ?
        ORDER BY players.full_name`,
    )
    .all(teamId); // .all() = every matching row, as a list
  return rows.map((r) => String(r.full_name));
}
