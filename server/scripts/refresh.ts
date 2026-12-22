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
  console.log("Fetching rosters and NFL schedule from ESPN, trends from Sleeper...");
  const s = await refreshFromEspn(db);
  console.log(
    `Saved ${s.teams} teams, ${s.players} players (stats for ${s.stats}), ` +
      `${s.proTeams} NFL teams, ${s.proGames} NFL games, ` +
      `${s.freeAgents ?? "NO (request failed)"} free agents (week ${s.week ?? "?"}) to ${dbPath} in ${s.seconds.toFixed(1)}s`,
  );
  // Step 7.5: the Sleeper crowd signal is optional, so report it separately.
  if (s.trending === null) {
    console.log("Trending: unavailable (Sleeper didn't answer). ESPN data above is saved.");
  } else {
    const list = s.sleeperListDownloaded ? "downloaded Sleeper's player list" : "used cached Sleeper player list";
    console.log(`Trending: ${s.trending} players matched (${list}).`);
  }
  // Step 9: news is optional too.
  console.log(
    s.news === null ? "News: unavailable (ESPN news feed didn't answer)." : `News: ${s.news} items for your roster.`,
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
