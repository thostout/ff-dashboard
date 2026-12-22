// LeagueScores.tsx — the "League" card (Step 5.75, folded in Step 10): the
// standings strip and every other game in your league this week.
// To save space it's COLLAPSED by default: the title line shows where you
// stand ("YOU 03 · 9-6 · IN"), and "Standings and scores" opens the rest.
// It uses a <details> element, the browser's built-in fold-out: keyboard
// and screen readers work with no extra code.
// Like Matchup.tsx, it gets its data from App.tsx as a prop, so the cards
// share one request to the server.
import type { LeagueGame, MatchupResponse, TeamScore } from "./types";
import type { ApiState } from "./useApi";
import { Badge, Card } from "./Card";
import StandingsStrip from "./StandingsStrip";

const TITLE = "League";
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
      <Card title={TITLE} area="league">
        <p className="muted">{error ? `Couldn't load scores: ${error}` : "Loading scores..."}</p>
      </Card>
    );
  }

  // `?? []`: an older server doesn't send `league` at all. Treat it as empty.
  const games = data.league ?? [];
  // Your line in the table, for the one-line summary.
  const me = data.standings?.teams.find((t) => t.isMe);
  const record = me && (me.ties > 0 ? `${me.wins}-${me.losses}-${me.ties}` : `${me.wins}-${me.losses}`);
  const note = me
    ? `YOU ${String(me.rank).padStart(2, "0")} · ${record}${me.inPlayoffs ? " · IN" : ""}`
    : `${games.length} GAMES`;

  return (
    <Card title={TITLE} area="league" note={note}>
      <details className="fold">
        <summary>Standings and scores</summary>
        <StandingsStrip state={state} />
        <h3 className="subhead">Other games · {games.length}</h3>
        {games.length === 0 && <p className="muted">No other games this week.</p>}
        <ul className="rows games">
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
      </details>
    </Card>
  );
}
