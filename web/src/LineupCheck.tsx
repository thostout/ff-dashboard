// LineupCheck.tsx — the "Fix before kickoff" card at the top of the page,
// from /api/lineup-check. For THIS week it shows:
//   - positions where nobody healthy can swap in (most urgent)
//   - starters who won't play (red: BYE / OUT / IR ...) or might not (bold: Q / D)
//   - a warning bar when the data is too old to trust
// The server decides what's a problem (lineupCheck.ts); this only displays it.
import type { LineupCheck as LineupCheckData } from "./types";
import { useApi } from "./useApi";
import { Badge, Card } from "./Card";
import { formatKickoff, labelTone } from "./format";

const TITLE = "Fix before kickoff";

export default function LineupCheck() {
  const { data, error } = useApi<LineupCheckData>("/api/lineup-check");

  // Loading and error states still get a card, so the page layout doesn't
  // jump around while data arrives.
  if (error && !data) {
    return (
      <Card index={1} title={TITLE} area="fix">
        <p className="muted">Couldn't run the lineup check: {error}</p>
      </Card>
    );
  }
  if (!data) {
    return (
      <Card index={1} title={TITLE} area="fix">
        <p className="muted">Checking your lineup...</p>
      </Card>
    );
  }

  const issues = data.flags.length + data.uncoveredPositions.length;
  // "1 ISSUE" / "3 ISSUES": tiny detail, but "1 ISSUES" looks broken.
  const note = issues === 0 ? "CLEAR" : `${issues} ISSUE${issues === 1 ? "" : "S"}`;

  // Shown in every state, because old data makes ANY answer unreliable,
  // including "all good".
  const staleWarning = data.stale && (
    <div className="banner banner-warn" role="alert">
      <strong>STALE DATA</strong> Injury status as of {formatKickoff(data.lastRefreshed)}. Press REFRESH at the top (or run{" "}
      <code>npm run refresh</code> inside server/) before setting your lineup.
    </div>
  );

  return (
    <Card index={1} title={TITLE} note={note} tone={issues === 0 ? "ok" : "danger"} area="fix">
      {staleWarning}
      {/* Empty state: nothing to fix. */}
      {issues === 0 && <p className="all-clear">All starters active. Nothing to change.</p>}

      {/* `role="alert"` tells screen readers this is important. */}
      {issues > 0 && (
        <ul className="rows" role="alert">
          {/* Positions you can't fill from your bench come first. */}
          {data.uncoveredPositions.map((pos) => (
            <li key={pos} className="row">
              <Badge tone="danger">NO {pos}</Badge>
              <span className="row-main">No healthy {pos} on the bench. Add one before kickoff.</span>
            </li>
          ))}
          {data.flags.map((f) => (
            <li key={f.player.name} className="row">
              <Badge tone={labelTone(f.label)}>{f.label}</Badge>
              <span className="row-main">
                <strong>{f.player.name}</strong>{" "}
                <span className="muted mono">
                  {f.player.position ?? "?"} {f.player.nflTeam ?? "FA"}
                </span>
              </span>
              {/* Kickoff = your deadline. Byes have no game, so no time. */}
              <span className="muted small mono">
                {f.reason === "questionable" && "CHECK STATUS · "}
                {f.player.kickoff ? formatKickoff(f.player.kickoff).toUpperCase() : "NO GAME"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
