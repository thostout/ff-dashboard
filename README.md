# Fantasy Football Co-Pilot

A tool for managing an ESPN fantasy football team: live scoreboard, roster
conflict checks, waiver/trade suggestions, and a news layer — built to
practice the full lifecycle of a real web app, not just the happy path.

**Status:** In progress — Step 5.5 complete (Saturday lineup check: bye/injury flags with kickoff times). Next: Step 5.75 (design pass).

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
- [ ] **5.75** — Design pass: real layout (cards/grid), visual hierarchy, colors and badges, readable on phone
- [ ] **6** — Player valuation function
- [ ] **7** — Waiver wire view
- [ ] **8** — Trade finder
- [ ] **9** — News layer via Claude API
- [ ] **10** — Deploy

## Project structure

```
.
├── web/src/
│   ├── App.tsx              # page layout
│   ├── LineupCheck.tsx      # this week's red flags: bye/OUT/Q starters (from /api/lineup-check)
│   ├── Matchup.tsx          # live scoreboard (polls /api/matchup every 60s)
│   ├── ByeAlerts.tsx        # upcoming bye-week warnings (from /api/byes)
│   ├── Roster.tsx           # roster table: status, pos, NFL team, game, bye, slot (from /api/roster)
│   ├── format.ts            # shared display helpers (kickoff times, badges)
│   └── types.ts             # data shapes shared by components (mirror the server's)
├── server/
│   ├── src/
│   │   ├── index.ts         # Express routes
│   │   ├── espn.ts          # the only file that calls ESPN (cookies, timeout)
│   │   ├── matchup.ts       # parses this week's matchup
│   │   ├── league.ts        # parses all rosters into table rows
│   │   ├── proTeams.ts      # parses NFL teams, bye weeks, and games (public schedule)
│   │   ├── conflicts.ts     # upcoming bye-week rules: starter on bye, uncovered position
│   │   ├── lineupCheck.ts   # this week's check: bye/OUT/Q starters, skips locked games
│   │   ├── freshness.ts     # is the stored data too old to trust?
│   │   ├── db.ts            # opens SQLite, defines the schema
│   │   ├── store.ts         # all database reads/writes
│   │   ├── json.ts          # shared helpers for checking JSON
│   │   └── *.test.ts        # unit tests (Vitest)
│   ├── scripts/refresh.ts   # copies ESPN data into the database
│   └── data/ff.sqlite       # the database (generated, gitignored)
├── .github/workflows/ci.yml # typecheck + tests on every PR
└── README.md
```

How data flows:

```
ESPN (rosters + NFL schedule) ──npm run refresh──> SQLite ──/api/roster────────> Roster.tsx
                                                         ├─/api/lineup-check──> LineupCheck.tsx
                                                         └─/api/byes──────────> ByeAlerts.tsx
ESPN ──────────────────────────/api/matchup (live)─────────────────────> Matchup.tsx
```

## API routes

| Route | Returns |
|---|---|
| `GET /api/health` | `{ status, time }` — server is up |
| `GET /api/roster` | `{ players: [{ name, position, nflTeam, byeWeek, slot, injuryStatus, opponent, isHome, kickoff }], currentWeek, lastRefreshed }` from the database; 503 if never refreshed |
| `GET /api/lineup-check` | `{ week, flags: [{ player, reason, label }], uncoveredPositions, lastRefreshed, stale }` for this week; `flags: []` = all starters set; `stale` = data over 12h old; 503 if never refreshed |
| `GET /api/byes` | `{ currentWeek, weeks: [{ week, onBye, startersOnBye, uncoveredPositions }] }` for **next** week onward; `weeks: []` = no problems; 503 if never refreshed |
| `GET /api/matchup` | `{ matchup }` live from ESPN, or `{ matchup: null }` if no game this week; 502 if ESPN fails |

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

# 3. Load league data + NFL schedule into the database. Re-run before setting
#    your lineup: injury news changes daily (the page warns after 12 hours).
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
