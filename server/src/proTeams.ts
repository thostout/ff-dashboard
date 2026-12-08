// proTeams.ts — turns ESPN's public NFL schedule JSON into a simple list of
// the 32 real NFL teams and their bye weeks. Pure function, like league.ts.
// Tested in proTeams.test.ts.
//
// Real response shape (checked): { settings: { proTeams: [
//   { id: 22, abbrev: "ARI", name: "Cardinals", byeWeek: 14, ... }, ... ] } }
// It also includes a fake team with id 0 ("FA" = free agent), which we skip.
import { isObject, numberOrNull } from "./json.js";

// "NFL team" is called a "pro team" in ESPN's data, to tell it apart from
// the fantasy teams in your league.
export type ProTeam = {
  id: number; // matches players.pro_team_id
  abbrev: string; // "ARI"
  name: string; // "Cardinals"
  byeWeek: number | null; // null if ESPN doesn't say
};

export function extractProTeams(data: unknown): ProTeam[] {
  const list = isObject(data) && isObject(data.settings) ? data.settings.proTeams : undefined;
  if (!Array.isArray(list)) {
    throw new Error("ESPN schedule response had no settings.proTeams list");
  }

  const teams: ProTeam[] = [];
  for (const [i, t] of list.entries()) {
    const id = isObject(t) ? numberOrNull(t.id) : null;
    if (!isObject(t) || id === null) throw new Error(`NFL team ${i} has no id`);
    if (id === 0) continue; // the "free agent" placeholder; `continue` = skip to the next loop item, same as Python

    const abbrev = typeof t.abbrev === "string" ? t.abbrev : `T${id}`;
    teams.push({
      id,
      abbrev,
      name: typeof t.name === "string" ? t.name : abbrev,
      byeWeek: numberOrNull(t.byeWeek),
    });
  }

  // Sanity check, same idea as league.ts: the NFL has 32 teams. A response
  // with none means something's wrong; don't save it over good data.
  if (teams.length === 0) throw new Error("ESPN schedule response had no NFL teams");
  return teams;
}
