// refresh.ts — copies ESPN league data into the local database.
// Run it with:  npm run refresh   (from the server/ folder)
//
// It's a "script", not part of the web server: it runs once, top to bottom,
// then exits. Like running `python refresh.py`. Later (Step 10) something
// can run it on a schedule.
//
// The whole pipeline, reusing pieces we already built and tested:
//   fetchAllRosters() -> extractLeague() -> saveLeague()
//      (espn.ts)          (league.ts)        (store.ts)
import { fetchAllRosters } from "../src/espn.js";
import { extractLeague } from "../src/league.js";
import { openDb, DEFAULT_DB_PATH } from "../src/db.js";
import { saveLeague, recordRefreshFailure } from "../src/store.js";

const startedAt = new Date();
// Optional DB_PATH in .env overrides the default server/data/ff.sqlite.
const dbPath = process.env.DB_PATH ?? DEFAULT_DB_PATH;
const db = openDb(dbPath);

try {
  console.log("Fetching all rosters from ESPN...");
  const data = await fetchAllRosters();
  const league = extractLeague(data); // throws on malformed data, BEFORE touching the database
  saveLeague(db, league, startedAt); // one transaction: all saved, or nothing changed

  const seconds = ((Date.now() - startedAt.getTime()) / 1000).toFixed(1);
  console.log(
    `Saved ${league.teams.length} teams, ${league.players.length} players ` +
      `(week ${league.scoringPeriod ?? "?"}) to ${dbPath} in ${seconds}s`,
  );
} catch (err) {
  // Only the message is printed, never the full error object. Our own error
  // messages are written to never include the URL or cookies.
  const message = err instanceof Error ? err.message : String(err);
  recordRefreshFailure(db, startedAt, message);
  console.error(`Refresh failed: ${message}`);
  console.error("The database still has the last good data.");
  // Exit code 1 = "failed". Shells, CI, and schedulers check this number:
  // 0 means success, anything else means failure. (Python: sys.exit(1).)
  // Setting exitCode (instead of calling process.exit) lets `finally` run first.
  process.exitCode = 1;
} finally {
  // `finally` runs whether the try succeeded or failed, same as Python.
  db.close();
}
