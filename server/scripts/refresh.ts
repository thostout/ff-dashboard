// refresh.ts — copies ESPN league data into the local database.
// Run it with:  npm run refresh   (from the server/ folder)
// (Or press REFRESH at the top of the page: it runs the same code.)
//
// It's a "script", not part of the web server: it runs once, top to bottom,
// then exits. Like running `python refresh.py`. The real work lives in
// src/refreshData.ts so the web server's refresh button can reuse it.
import { openDb, DEFAULT_DB_PATH } from "../src/db.js";
import { refreshFromEspn } from "../src/refreshData.js";

// Optional DB_PATH in .env overrides the default server/data/ff.sqlite.
const dbPath = process.env.DB_PATH ?? DEFAULT_DB_PATH;
const db = openDb(dbPath);

try {
  console.log("Fetching rosters and NFL schedule from ESPN...");
  const s = await refreshFromEspn(db);
  console.log(
    `Saved ${s.teams} teams, ${s.players} players (stats for ${s.stats}), ` +
      `${s.proTeams} NFL teams, ${s.proGames} NFL games, ` +
      `${s.freeAgents ?? "NO (request failed)"} free agents (week ${s.week ?? "?"}) to ${dbPath} in ${s.seconds.toFixed(1)}s`,
  );
} catch (err) {
  // refreshFromEspn already recorded the failure in the database.
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Refresh failed: ${message}`);
  console.error("The database still has the last good data.");
  // Exit code 1 = "failed" (Python: sys.exit(1)). Setting exitCode instead of
  // calling process.exit lets `finally` run first.
  process.exitCode = 1;
} finally {
  db.close();
}
