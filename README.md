# Fantasy Football Co-Pilot

A tool for managing an ESPN fantasy football team: live scoreboard, roster
conflict checks, waiver/trade suggestions, and a news layer — built to
practice the full lifecycle of a real web app, not just the happy path.

**Status:** Steps 0–10 complete. The app runs locally on your own computer (see Local setup); deploying it is optional and not planned for now.

## Stack

- **Frontend:** React + TypeScript (Vite)
- **Backend:** Express + TypeScript
- **Database:** SQLite
- **CI:** GitHub Actions
- **Data source:** ESPN Fantasy Football API (private league, auth via cookies)

## Why this project

Built to deliberately practice, in order:

- Breaking a vague goal into shippable pieces
- Version control discipline (branches, PRs, not breaking `main`)
- Handling failure — bad data, dead APIs, empty states
- Modeling and storing data sensibly
- Deploying and keeping something alive
- Reading unfamiliar code/docs quickly (ESPN's API is undocumented)

## Roadmap

- [x] **0** — Repo, `.gitignore`, README, branch/PR workflow
- [x] **1** — Skeleton: `web/` (Vite + React) + `server/` (Express), TS, one working fetch
- [x] **2** — CI: typecheck + dummy test on every PR, branch protection on
- [x] **3** — ESPN API auth (league ID + cookies in `.env`), render roster names
- [x] **3.5** — Live scoreboard for current matchup (refreshes every 60s)
- [x] **4** — SQLite schema + refresh script (all 12 rosters stored locally)
- [x] **5** — Bye weeks + roster conflict flags (starter on bye, position with no available backup)
- [x] **5.5** — Saturday check: injured/questionable/bye flagged in red (with kickoff times, locked games skipped, stale-data warning)
- [x] **5.75** — Design pass: real layout (cards/grid), visual hierarchy, colors and badges, readable on phone, plus "Around the league" scores
- [x] **6** — Player valuation function (value over replacement, shown on the roster)
- [x] **7** — Waiver wire (best free agents, suggested add/drops), start/sit swaps, ADVICE on/off switch
- [x] **7.5** — Crowd signal: Sleeper's public trending adds/drops as a second opinion
- [x] **8** — Trade finder (win-win 1-for-1, 1-for-2, 2-for-1 ideas; trade deadline shown)
- [x] **9** — News layer: free ESPN news feed, headlines + links for your roster (no paid APIs)
- [x] **10** — Redesign: three tabs (This week / My team / Moves), sections on soft surfaces with real gaps, collapsed league, one-line empty states
- [ ] **11** — Deploy (optional, later): the app runs locally for now

## Page layout (Step 10)

Three tabs (your choice is remembered; arrow keys switch tabs):

- **This week** (default): fix before kickoff, your matchup, key news (only injured or flagged players, with "All news →"), and the league (standings and other games, folded into one line until you open it). The tab shows a count of lineup issues, red when a starter won't play, so you notice from any tab.
- **My team**: upcoming byes, your roster, all player news.
- **Moves**: waiver wire and trade ideas.

Empty sections (e.g. no bye conflicts) shrink to one line. Look: the same editorial type, monospace numbers, paper-and-ink colors and red-only-for-must-fix, with each section on its own slightly lighter surface (8px corners, no borders) and real gaps between them; soft fills only on the active tab, the issue count and status markers.

## How players are valued (Step 6)

1. **Expected points per game** = 50/50 blend of the player's actual season average and ESPN's rest-of-season projection per remaining game (a projection of 0, e.g. IR, means 0).
2. **Replacement level** per position = the best player left over after filling every team's starting lineup league-wide (dedicated slots first, then FLEX with the best leftover RB/WR/TE).
3. **Value** = expected points per game − replacement level. Positive = a real starter; negative = easily replaced. Shown on the roster as PPG / VALUE / RANK.

Since Step 7 the pool includes free agents too, so "replacement level" really means the best player you could pick up.

## How advice works (Step 7)

The dashboard only **suggests**. It never makes moves on ESPN; you decide. The **ADVICE** switch in the header (saved in your browser) hides every suggestion while keeping the warnings and the free-agent list.

- **Add/drop:** for each possible "add free agent X, drop my player Y", rebuild your best possible lineup and compare its expected points per game before vs after. Suggest it only if the lineup gains at least **1.0 point per game**. Leaving a starting slot empty counts as 0 points, so it never tells you to drop your only kicker for a running back. Best move first, each player used once, at most 5. IR players are never dropped. Waiver players show the day they clear (`W·WED`).
- **Crowd signal (Step 7.5):** how many people on [Sleeper](https://sleeper.com) (another fantasy site, free public API) added or dropped each player in the last 24 hours. Shown as `▲ 402k` / `▼ 12k` in the waiver wire's Trend column (sort by TRENDING to see what the crowd is grabbing that's free in *your* league), and as a `▼` marker on your own players being dropped. It only **breaks ties** between equally good moves; it never creates a suggestion. Limits: Sleeper users aren't your league, and a 24-hour spike can be hype. If Sleeper is down, the refresh still saves ESPN data and the page says trends are unavailable.
- **Trades (Step 8):** for every other team, try every 1-for-1, 1-for-2 and 2-for-1 trade and rebuild **both** teams' best lineups. Suggest it only if **both** gain at least **1.0 point per game** rest of season (win-win: a trade that only helps you won't be accepted). The team receiving an extra player drops its lowest-value player, shown on the card. A bigger trade must beat the 1-for-1 inside it by 1+ ppg (no pointless throw-ins). At most 6 ideas, 2 per team. Limits: bench depth for byes and injuries counts as 0, and the other manager's opinion of value may differ. After the league's trade deadline the card is marked CLOSED and the ideas are for reference only.
- **News (Step 9):** free, no API key, no AI. On every refresh, ESPN's public fantasy news feed is asked about each player on your roster (one request per player, 4 at a time). The card shows one line per player: his newest headline that's about *him* (roundups that mention several of your players are folded away), with source (ESPN, RotoWire, Video) and age; older items sit under "+N more". Only headlines and links are stored, never article text; RotoWire notes have no article page, so they link to the player's ESPN page. Last 7 days, 3 items per player. If the feed is down, the rest of the refresh still saves and the card says news is unavailable. News is information, so it shows with ADVICE on or off.
- **Start/sit:** for this week only, using ESPN's weekly projection (0 on bye or OUT). Suggests swapping a bench player into a starter's slot when they fit the slot (FLEX takes RB/WR/TE), neither game has kicked off, and the gain is at least **1.0 point**. Shown under "Fix before kickoff". If the player to START is questionable (Q/D), the swap is shown as conditional ("only if he's cleared to play", decide by his kickoff) with the gain as "up to", plus a healthy bench fallback when one is also a 1+ point upgrade. "Nothing to change" appears only when ADVICE is on and no swap was found.

## Project structure

```
.
├── web/src/
│   ├── App.tsx              # header, the three tabs (accessible tablist), each tab's cards; shared fetches (matchup, lineup check, news)
│   ├── tabs.ts              # which tab is showing: saved in the browser, default THIS WEEK
│   ├── RefreshButton.tsx    # REFRESH in the header: pulls new ESPN data, then reloads every card
│   ├── index.css            # all styles: light/dark colors, tabs, one grid per tab, card surfaces, markers, phone rules
│   ├── theme.ts             # LIGHT / DARK switch: saves your choice, else follows the system setting
│   ├── advice.ts            # ADVICE ON / OFF switch: saved in the browser, default on
│   ├── useApi.ts            # shared fetch hook: loading/error/polling, reloads after REFRESH (API_BASE lives here)
│   ├── Card.tsx             # <Card> (numbered section, or one-line `compact`) and <Badge> (BYE/Q marker) building blocks
│   ├── LineupCheck.tsx      # "Fix before kickoff": bye/OUT (red) and Q/D (amber) starters, plus start/sit swaps
│   ├── Waivers.tsx          # "Waiver wire": suggested add/drops + best available, filterable by position
│   ├── Trades.tsx           # "Trade ideas": win-win trades with other teams, deadline note
│   ├── News.tsx             # "Key news" (injured players, This week) / "Player news" (all, My team)
│   ├── Matchup.tsx          # your live score with progress-to-projection bars
│   ├── LeagueScores.tsx     # "League": your rank on one line; standings + other games fold out
│   ├── StandingsStrip.tsx   # league table strip (inside the League card): rank, record, points, playoff cutoff
│   ├── useDragScroll.ts     # click-and-drag sideways scrolling for the standings strip (scrollbar hidden)
│   ├── ByeAlerts.tsx        # upcoming bye-week warnings (from /api/byes)
│   ├── Roster.tsx           # roster grouped Starters / Bench / IR, with PPG / VALUE / RANK (from /api/roster)
│   ├── format.ts            # shared display helpers (kickoff times, badge text and colors)
│   └── types.ts             # data shapes shared by components (mirror the server's)
├── server/
│   ├── src/
│   │   ├── index.ts         # Express routes
│   │   ├── espn.ts          # the only file that calls ESPN (cookies, timeout, free-agent filter)
│   │   ├── matchup.ts       # parses your matchup + the rest of the league's games
│   │   ├── standings.ts     # league table: seed order, record, points, playoff spots
│   │   ├── league.ts        # parses all rosters, free agents, player stats, and lineup slot counts into table rows
│   │   ├── valuation.ts     # player value: expected points/game minus replacement level (FLEX-aware)
│   │   ├── waivers.ts       # add/drop suggestions: best-lineup points before vs after each move
│   │   ├── trades.ts        # trade ideas: both teams' best lineups before vs after each trade
│   │   ├── news.ts          # news parser (headline/time/link/source), 7-day window, 4-at-a-time helper
│   │   ├── sleeper.ts       # the only file that calls Sleeper (trending lists, player list)
│   │   ├── sleeperMatch.ts  # matches Sleeper players to ESPN ones by cleaned name + position
│   │   ├── lineupAdvice.ts  # start/sit swaps for this week from ESPN's weekly projection
│   │   ├── refreshData.ts   # the refresh pipeline (ESPN -> parsers -> database), used by script and button
│   │   ├── proTeams.ts      # parses NFL teams, bye weeks, and games (public schedule)
│   │   ├── conflicts.ts     # upcoming bye-week rules: starter on bye, uncovered position
│   │   ├── lineupCheck.ts   # this week's check: bye/OUT/Q starters, skips locked games
│   │   ├── freshness.ts     # is the stored data too old to trust?
│   │   ├── db.ts            # opens SQLite, defines the schema (incl. player_stats, lineup_slots, free_agents, trending, sleeper_players, meta, player_news)
│   │   ├── store.ts         # all database reads/writes
│   │   ├── json.ts          # shared helpers for checking JSON
│   │   └── *.test.ts        # unit tests (Vitest)
│   ├── scripts/refresh.ts   # `npm run refresh`: runs refreshData.ts from the terminal
│   └── data/ff.sqlite       # the database (generated, gitignored)
├── .github/workflows/ci.yml # typecheck + tests on every PR
└── README.md
```

How data flows:

```
ESPN (rosters, free agents, stats, NFL schedule) ──REFRESH button or npm run refresh──> SQLite ──/api/roster (+ valuation.ts)──> Roster.tsx
                                                                                               ├─/api/lineup-check + /api/lineup-advice──> LineupCheck.tsx
                                                                                               ├─/api/waivers (+ waivers.ts)────────────> Waivers.tsx
                                                                                               ├─/api/trades (+ trades.ts)──────────────> Trades.tsx
                                                                                               ├─/api/news──────────────────────────────> News.tsx
                                                                                               └─/api/byes──────────────────────────────> ByeAlerts.tsx
Sleeper (trending adds/drops; player list cached 24h) ──same refresh──> SQLite (trending table, joined into /api/roster and /api/waivers)
ESPN ──────────────────────────/api/matchup (live)─────────────────────> Matchup.tsx + LeagueScores.tsx + StandingsStrip.tsx
```

## API routes

| Route | Returns |
|---|---|
| `GET /api/health` | `{ status, time }` — server is up |
| `GET /api/roster` | `{ players: [{ playerId, name, position, nflTeam, byeWeek, slot, injuryStatus, opponent, isHome, kickoff, value: { ppg, vor, posRank } \| null, adds, drops }], currentWeek, lastRefreshed }` from the database; 503 if never refreshed |
| `GET /api/lineup-check` | `{ week, flags: [{ player, reason, label }], uncoveredPositions, lastRefreshed, stale }` for this week; `flags: []` = all starters set; `stale` = data over 12h old; 503 if never refreshed |
| `GET /api/byes` | `{ currentWeek, weeks: [{ week, onBye, startersOnBye, uncoveredPositions }] }` for **next** week onward; `weeks: []` = no problems; 503 if never refreshed |
| `GET /api/waivers` | `{ freeAgents: [{ playerId, name, position, nflTeam, injuryStatus, status, waiverDate, percentOwned, value, adds, drops }], suggestions: [{ add, drop, gain }], trendingAvailable, lastRefreshed }`, best value first; `suggestions: []` = no move gains 1+ pt/game; 503 if never refreshed |
| `GET /api/news` | `{ available, updatedAt, players: [{ playerId, name, position, items: [{ id, kind, headline, published, url }] }] }` your roster's news, last 7 days, newest first; `players: []` = nothing new; `available: false` = feed unreachable at the last refresh; 503 if never refreshed |
| `GET /api/trades` | `{ deadline, deadlinePassed, ideas: [{ partnerTeamId, partnerName, give, get, myDrop, theirDrop, myGain, theirGain }] }`, best for you first; `ideas: []` = no win-win trade; 503 if never refreshed |
| `GET /api/lineup-advice` | `{ week, swaps: [{ start, sit, slotId, gain, uncertain, fallback }] }` start/sit swaps for this week; `swaps: []` = lineup already best; 503 if never refreshed |
| `POST /api/refresh` | pulls fresh data from ESPN into the database (same as `npm run refresh`): `{ ok, week, players, finishedAt }`; if only the free-agent fetch fails, rosters are still saved; 409 if one is already running; 502 if ESPN fails (old data kept) |
| `GET /api/matchup` | `{ matchup, league: [{ home, away, winner }], standings: { playoffTeams, teams: [{ rank, name, wins, losses, ties, pointsFor, isMe, inPlayoffs }] } }` live from ESPN; `matchup` is null if you have no game this week; 502 if ESPN fails |

## Local setup

Requires **Node 24** (the database uses Node's built-in `node:sqlite`).

```bash
# 1. Install dependencies (once)
cd server && npm install
cd ../web && npm install

# 2. Add your ESPN credentials (never commit this file)
cd ../server
cp .env.example .env
#    then fill in ESPN_LEAGUE_ID, ESPN_TEAM_ID, ESPN_SWID, ESPN_S2
#    (SWID and espn_s2 are cookies from your browser while logged in to ESPN)

# 3. Load league data + NFL schedule into the database. Must be run INSIDE
#    server/ (web/ has no refresh script). Later you can just press REFRESH at
#    the top of the page instead. Refresh before setting your lineup: injury
#    news changes daily (the page warns after 12 hours).
npm run refresh

# 4. Start both dev servers, each in its own terminal
cd server && npm run dev   # http://localhost:3001 (restarts on code or .env changes)
cd web && npm run dev      # http://localhost:5173  <- open this
```

Checks (the same ones CI runs):

```bash
cd server && npm run typecheck && npm test
cd web && npm run typecheck
```

## Development workflow

1. Branch off `main`: `git checkout -b step-<n>-<short-description>`
   (or `<type>/<short-description>` for non-roadmap work; types: `feat`, `fix`, `chore`, `docs`)
2. Commit in small, focused chunks with clear messages
3. Push and open a PR into `main`
4. CI (typecheck + tests) must pass before merging — enforced by branch protection
5. Delete the branch after merging
