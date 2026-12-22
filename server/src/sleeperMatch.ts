// sleeperMatch.ts — turn Sleeper's trending lists into "ESPN player X was
// added N times today" (Step 7.5). Pure functions: no network, no database,
// so every rule here is unit-tested in sleeperMatch.test.ts.
//
// The core problem: Sleeper and ESPN give the same player DIFFERENT ids
// (Raheim Sanders is "12472" on Sleeper, a 7-digit number on ESPN), and
// Sleeper's own espn_id field is empty for most active players. So we match
// on what both sites agree on: the player's NAME and POSITION, using the NFL
// TEAM only to break ties. Checked on real data: 446 of 449 matched.
//
// Python analogy: a pandas merge on ["name_key", "position"] instead of an id
// column, after cleaning the names so "Marvin Harrison Jr." == "Marvin Harrison".
import { isObject, numberOrNull } from "./json.js";
import type { Player } from "./league.js";
import type { ProTeam } from "./proTeams.js";

// --- Block 1: types ---------------------------------------------------------

// The slice of Sleeper's 14 MB player list we keep (cached in the database).
export type SleeperPlayer = {
  sleeperId: string; // "12472", or a team abbreviation like "GB" for defenses
  nameKey: string; // normalizeName(first + last); for defenses, the team
  position: string; // in ESPN's spelling: "QB", "RB", "WR", "TE", "K", "D/ST"
  team: string | null; // NFL team abbreviation in ESPN's spelling, null = free agent
};

// One entry of a trending list.
export type Trend = { sleeperId: string; count: number };

// What we store: one row per ESPN player who is on either trending list.
export type TrendingRow = {
  playerId: number; // ESPN id, so it joins with everything else we store
  adds: number; // 0 = not on the adds list
  drops: number; // 0 = not on the drops list
};

// --- Block 2: making the two sites spell things the same way ----------------

// Sleeper says "DEF", ESPN says "D/ST". Positions we don't value (LB, OL...)
// aren't listed, so those players are ignored.
const POSITIONS: Record<string, string> = {
  QB: "QB",
  RB: "RB",
  WR: "WR",
  TE: "TE",
  K: "K",
  DEF: "D/ST",
};

// Team abbreviations that differ between the sites (ESPN -> Sleeper's).
// Checked all 32: only Washington differs. We convert Sleeper's to ESPN's.
const SLEEPER_TO_ESPN_TEAM: Record<string, string> = { WAS: "WSH" };

function espnTeam(sleeperTeam: string): string {
  return SLEEPER_TO_ESPN_TEAM[sleeperTeam] ?? sleeperTeam;
}

// Make a name comparable across sites:
//   "Marvin Harrison Jr."   -> "marvin harrison"
//   "Ja'Marr Chase"         -> "jamarr chase"
//   "Jacory Croskey-Merritt"-> "jacory croskeymerritt"
//   "José Núñez"            -> "jose nunez"
// Steps: split accented letters into letter + accent mark ("NFD") and delete
// the marks; lowercase; delete . ' ’ and -; delete suffixes Jr/Sr/II/III/IV/V;
// squeeze repeated spaces. Python analogy: unicodedata.normalize + re.sub.
export function normalizeName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // the accent marks NFD split off
    .toLowerCase()
    .replace(/[.'’-]/g, "")
    .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, "") // \b = word boundary, so "vance" is safe
    .replace(/\s+/g, " ")
    .trim();
}

// Defenses have no person's name, so both sides use the team as the "name".
// The key then is "gb" + "D/ST" on both sites.
function defenseKey(team: string): string {
  return team.toLowerCase();
}

// --- Block 3: parsers (check Sleeper's JSON, skip bad entries) ---------------

// Sleeper's whole player list -> just the players we could ever match.
// Real data has ~12k entries; most are retired or non-fantasy positions, which
// we drop here so the cache stays small. Only a non-object response throws
// (that means the request returned something else entirely).
export function extractSleeperPlayers(data: unknown): SleeperPlayer[] {
  if (!isObject(data)) {
    throw new Error("Sleeper player list was not an object");
  }
  const players: SleeperPlayer[] = [];
  // Object.entries(d) is Python's d.items().
  for (const [sleeperId, raw] of Object.entries(data)) {
    if (!isObject(raw)) continue;
    const position = typeof raw.position === "string" ? POSITIONS[raw.position] : undefined;
    if (position === undefined) continue; // LB, OL, missing...
    const team = typeof raw.team === "string" && raw.team !== "" ? espnTeam(raw.team) : null;

    let nameKey: string;
    if (position === "D/ST") {
      if (team === null) continue; // a defense must have a team
      nameKey = defenseKey(team);
    } else {
      const first = typeof raw.first_name === "string" ? raw.first_name : "";
      const last = typeof raw.last_name === "string" ? raw.last_name : "";
      nameKey = normalizeName(`${first} ${last}`);
      if (nameKey === "") continue; // no usable name
    }
    players.push({ sleeperId, nameKey, position, team });
  }
  return players;
}

// One trending list. Real data: [{ "player_id": "12472", "count": 402928 }].
export function extractTrending(data: unknown): Trend[] {
  if (!Array.isArray(data)) {
    throw new Error("Sleeper trending response was not a list");
  }
  const trends: Trend[] = [];
  for (const raw of data) {
    if (!isObject(raw)) continue;
    const count = numberOrNull(raw.count);
    if (typeof raw.player_id !== "string" || count === null) continue;
    trends.push({ sleeperId: raw.player_id, count });
  }
  return trends;
}

// --- Block 4: the match -------------------------------------------------------

// Join the trending lists to ESPN players. Anything we can't match with
// certainty is left out: no trend data is better than the WRONG player's.
export function matchTrending(
  adds: Trend[],
  drops: Trend[],
  sleeperPlayers: SleeperPlayer[],
  espnPlayers: Player[],
  proTeams: ProTeam[],
): TrendingRow[] {
  // ESPN team id -> abbreviation ("22" -> "ARI"). Python: {t.id: t.abbrev for t in ...}
  const abbrevById = new Map(proTeams.map((t) => [t.id, t.abbrev]));

  // Index the ESPN side by "nameKey|position" -> every ESPN player with it.
  // A list, because two real players can share a name and position.
  // (Python: collections.defaultdict(list).)
  const espnByKey = new Map<string, { playerId: number; team: string | null }[]>();
  for (const p of espnPlayers) {
    if (p.position === null) continue;
    const team = p.proTeamId === null ? null : (abbrevById.get(p.proTeamId) ?? null);
    let nameKey: string;
    if (p.position === "D/ST") {
      if (team === null) continue;
      nameKey = defenseKey(team);
    } else {
      nameKey = normalizeName(p.fullName);
    }
    const key = `${nameKey}|${p.position}`;
    const list = espnByKey.get(key) ?? [];
    list.push({ playerId: p.id, team });
    espnByKey.set(key, list);
  }

  const sleeperById = new Map(sleeperPlayers.map((s) => [s.sleeperId, s]));

  // Sleeper id -> ESPN id, or null when there's no single clear match.
  function toEspnId(sleeperId: string): number | null {
    const s = sleeperById.get(sleeperId);
    if (s === undefined) return null; // not in the player list (cache too old?)
    let candidates = espnByKey.get(`${s.nameKey}|${s.position}`) ?? [];
    // Same name and position on two teams: keep the one on the same team.
    if (candidates.length > 1) {
      candidates = candidates.filter((c) => c.team !== null && c.team === s.team);
    }
    return candidates.length === 1 ? candidates[0].playerId : null;
  }

  // Combine both lists into one row per ESPN player. If two Sleeper entries
  // land on the same ESPN player (shouldn't happen), their counts add up
  // rather than one silently replacing the other.
  const rows = new Map<number, TrendingRow>();
  function addTo(trends: Trend[], field: "adds" | "drops"): void {
    for (const t of trends) {
      const playerId = toEspnId(t.sleeperId);
      if (playerId === null) continue;
      const row = rows.get(playerId) ?? { playerId, adds: 0, drops: 0 };
      row[field] += t.count;
      rows.set(playerId, row);
    }
  }
  addTo(adds, "adds");
  addTo(drops, "drops");
  return [...rows.values()];
}
