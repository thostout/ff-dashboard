// LineupCheck.tsx — the "Fix before kickoff" card at the top of the page,
// from /api/lineup-check. For THIS week it shows:
//   - positions where nobody healthy can swap in (most urgent)
//   - starters who won't play (red: BYE / OUT / IR ...) or might not (bold: Q / D)
//   - a warning bar when the data is too old to trust
//   - (Step 7, only with ADVICE on) "Lineup swaps": start X over Y, from
//     ESPN's projections for this week (/api/lineup-advice)
// The server decides what's a problem (lineupCheck.ts); this only displays it.
// Step 10: App.tsx fetches /api/lineup-check and passes it in (`state`),
// because the THIS WEEK tab also needs it, to show the must-fix count.
import type { LineupAdviceResponse, LineupCheck as LineupCheckData, LineupSwap } from "./types";
import { useApi, type ApiState } from "./useApi";
import { Badge, Card } from "./Card";
import { formatKickoff, labelTone, statusBadge } from "./format";

const TITLE = "Fix before kickoff";

// One swap: "START Cairo Santos K 9.5 / SIT Harrison Butker K 0.0  +9.5".
// Projections are for THIS week only (not the rest-of-season value).
function SwapRow({ s }: { s: LineupSwap }) {
  const injury = statusBadge(s.start.injuryStatus); // e.g. Q: still worth a news check
  return (
    <li className="row row-stack">
      <div className="row-line">
        <span>
          <Badge tone="ok">START</Badge> <strong>{s.start.name}</strong>{" "}
          {injury && <Badge tone={labelTone(injury)}>{injury}</Badge>}{" "}
          <span className="muted mono">
            {s.start.position} · {s.start.weekProjected?.toFixed(1)} PROJ
          </span>
        </span>
        <strong className="mono">+{s.gain.toFixed(1)}</strong>
      </div>
      <div>
        <Badge tone="muted">SIT</Badge> {s.sit.name}{" "}
        <span className="muted mono">
          {s.sit.position} · {s.sit.weekProjected?.toFixed(1)} PROJ
        </span>
      </div>
    </li>
  );
}

// `advice` comes from the header's ADVICE switch (App.tsx).
export default function LineupCheck({ advice, state }: { advice: boolean; state: ApiState<LineupCheckData> }) {
  const { data, error } = state;
  // Fetched alongside the check. If it fails, the swaps section just
  // doesn't appear: the check itself is the important part.
  const adviceData = useApi<LineupAdviceResponse>("/api/lineup-advice").data;
  const swaps = adviceData?.swaps ?? [];

  // Loading and error states still get a card, so the page layout doesn't
  // jump around while data arrives.
  if (error && !data) {
    return (
      <Card title={TITLE} area="fix">
        <p className="muted">Couldn't run the lineup check: {error}</p>
      </Card>
    );
  }
  if (!data) {
    return (
      <Card title={TITLE} area="fix">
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
    <Card title={TITLE} note={note} tone={issues === 0 ? "ok" : "danger"} area="fix">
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

      {/* Step 7: start/sit advice, only with the ADVICE switch on. Nothing
          shown when there's no better lineup (no need to say so). */}
      {advice && swaps.length > 0 && (
        <>
          <h3 className="subhead">Lineup swaps</h3>
          <ul className="rows">
            {swaps.map((s) => (
              <SwapRow key={`${s.start.playerId}-${s.sit.playerId}`} s={s} />
            ))}
          </ul>
          <p className="muted small">ESPN's projections for this week. Your call: change it on ESPN.</p>
        </>
      )}
    </Card>
  );
}
