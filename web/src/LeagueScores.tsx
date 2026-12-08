// LeagueScores.tsx — the "Around the league" card (Step 5.75): every other
// game in your league this week, as compact score lines.
// Like Matchup.tsx, it gets its data from App.tsx as a prop, so the two
// cards share one request to the server.
import type { LeagueGame, MatchupResponse, TeamScore } from "./types";
import type { ApiState } from "./useApi";
import { Badge, Card } from "./Card";

const TITLE = "Around the league";
const fmt = (x: number) => x.toFixed(1);

// One side of a game: name on the left, score on the right. Bold if that
// team is ahead (or won).
function Side({ team, ahead }: { team: TeamScore; ahead: boolean }) {
  return (
    <div className={ahead ? "row-line leading" : "row-line"}>
      <span className="team-name">{team.name}</span>
      <span className="mono">{fmt(team.points)}</span>
    </div>
  );
}

// Who's ahead in a game? Decided games use ESPN's winner; live games
// compare points. Returns "home" | "away" | null (tied or not started).
function aheadSide(g: LeagueGame): "home" | "away" | null {
  if (g.winner === "home" || g.winner === "away") return g.winner;
  if (g.winner === "tie" || g.away === null) return null;
  if (g.home.points > g.away.points) return "home";
  if (g.away.points > g.home.points) return "away";
  return null;
}

export default function LeagueScores({ state }: { state: ApiState<MatchupResponse> }) {
  const { data, error } = state;

  if (data === undefined) {
    return (
      <Card index={3} title={TITLE} area="league">
        <p className="muted">{error ? `Couldn't load scores: ${error}` : "Loading scores..."}</p>
      </Card>
    );
  }

  // `?? []`: an older server doesn't send `league` at all. Treat it as empty.
  const games = data.league ?? [];

  return (
    <Card index={3} title={TITLE} area="league" note={`${games.length} GAMES`}>
      {games.length === 0 && <p className="muted">No other games this week.</p>}
      <ul className="rows">
        {games.map((g, i) => {
          const ahead = aheadSide(g);
          return (
            // Position in the list as the key: games never reorder, and team
            // names aren't guaranteed unique.
            <li key={i} className="row row-stack">
              <Side team={g.home} ahead={ahead === "home"} />
              {g.away ? <Side team={g.away} ahead={ahead === "away"} /> : <div className="muted">bye</div>}
              {g.winner !== null && <Badge tone="muted">FINAL</Badge>}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
