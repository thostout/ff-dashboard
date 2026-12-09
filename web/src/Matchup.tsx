// Matchup.tsx — the "This week's matchup" card: your live score vs. your
// opponent's, with a bar showing how close each team is to its projection.
//
// It does NOT fetch on its own. App.tsx fetches /api/matchup once a minute
// and hands the result to BOTH this card and LeagueScores as a "prop"
// (an input). One request feeds two cards, instead of two requests hitting
// ESPN for the same data.
import type { MatchupResponse, TeamScore } from "./types";
import type { ApiState } from "./useApi";
import { Badge, Card, type BadgeTone } from "./Card";

const TITLE = "Matchup";

// Plain-English label and color for each status. `Record<A, B>` is a dict
// type whose keys are exactly the four statuses, so TypeScript errors if we
// miss one.
const STATUS: Record<"in_progress" | "won" | "lost" | "tie", { label: string; tone: BadgeTone }> = {
  in_progress: { label: "LIVE", tone: "muted" },
  won: { label: "WON", tone: "ok" },
  lost: { label: "LOST", tone: "danger" },
  tie: { label: "TIE", tone: "muted" },
};

// Shows a score with 1 decimal place (ESPN projections have ~8).
// Python analogy: f"{x:.1f}"
const fmt = (x: number) => x.toFixed(1);

// One team's line: name, big score, and a bar. `scale` is the biggest number
// on the card, so both bars are measured against the same ruler.
function TeamLine({ team, scale, leading }: { team: TeamScore; scale: number; leading: boolean }) {
  // Percent of the bar to fill. Math.min caps it at 100 in case a team
  // beats its projection. Python analogy: min(100, points / scale * 100).
  const pct = scale > 0 ? Math.min(100, (team.points / scale) * 100) : 0;
  return (
    <div className="team-line">
      <div className="row-line">
        <span className={leading ? "team-name leading" : "team-name"}>{team.name}</span>
        <span className="score">{fmt(team.points)}</span>
      </div>
      {/* The bar: an empty track with a filled part `pct`% wide. */}
      <div className="bar" aria-hidden="true">
        <div className="bar-fill" style={{ width: `${pct}%` }} />
      </div>
      {team.projected !== null && <div className="muted small mono">PROJ {fmt(team.projected)}</div>}
    </div>
  );
}

export default function Matchup({ state }: { state: ApiState<MatchupResponse> }) {
  const { data, error, updatedAt } = state;

  // Nothing loaded yet: either still loading, or the very first request failed.
  if (data === undefined) {
    return (
      <Card index={2} title={TITLE} area="matchup">
        <p className="muted">{error ? `Couldn't load matchup: ${error}` : "Loading matchup..."}</p>
      </Card>
    );
  }

  // Shown at the bottom when a refresh failed but we still have older data.
  const footer = (
    <p className="muted small mono card-foot">
      {error && updatedAt
        ? `Update failed (${error}). Showing ${updatedAt.toLocaleTimeString()}.`
        : updatedAt && `UPDATED ${updatedAt.toLocaleTimeString()} · EVERY 60S`}
    </p>
  );

  const m = data.matchup;
  // Empty state: no game this week.
  if (m === null) {
    return (
      <Card index={2} title={TITLE} area="matchup">
        <p>No matchup this week. Playoff schedule may not be set.</p>
        {footer}
      </Card>
    );
  }

  const { me, opponent } = m; // "destructuring": like `me, opponent = m.me, m.opponent`
  const status = STATUS[m.status];
  // The ruler for both bars: the largest score or projection on the card.
  // `?? 0` turns a missing projection into 0 so Math.max ignores it.
  const scale = Math.max(me.points, me.projected ?? 0, opponent?.points ?? 0, opponent?.projected ?? 0);

  return (
    <Card
      index={2}
      title={TITLE}
      area="matchup"
      note={
        <>
          {m.isPlayoff && "PLAYOFFS "}
          <Badge tone={status.tone}>{status.label}</Badge>
        </>
      }
    >
      {opponent === null ? (
        <p>
          {me.name}: bye week ({fmt(me.points)} pts)
        </p>
      ) : (
        <>
          {/* "Leading" only counts once somebody has scored. */}
          <TeamLine team={me} scale={scale} leading={me.points > opponent.points} />
          <TeamLine team={opponent} scale={scale} leading={opponent.points > me.points} />
        </>
      )}
      {footer}
    </Card>
  );
}
