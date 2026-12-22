// ByeAlerts.tsx — the "Upcoming byes" card, from /api/byes (future weeks).
// The server does the thinking (conflicts.ts); this component only decides
// how loud each week's row should be:
//   - red FIX marker: a starter on bye, or a position with nobody available
//   - gray BENCH ONLY marker: only bench players on bye (no action needed)
//   - "all clear" on ONE line when there's nothing ahead (Step 10: compact card)
import type { ByesResponse } from "./types";
import { useApi } from "./useApi";
import { Badge, Card } from "./Card";
import { describePlayer } from "./format";

const TITLE = "Upcoming byes";

// "WK 15 (NEXT)" / "WK 16"
function weekLabel(week: number, currentWeek: number): string {
  return week === currentWeek + 1 ? `WK ${week} (NEXT)` : `WK ${week}`;
}

export default function ByeAlerts() {
  const { data, error } = useApi<ByesResponse>("/api/byes");

  if (error && !data) {
    return (
      <Card title={TITLE} area="byes">
        <p className="muted">Couldn't load bye weeks: {error}</p>
      </Card>
    );
  }
  if (!data) {
    return (
      <Card title={TITLE} area="byes">
        <p className="muted">Checking bye weeks...</p>
      </Card>
    );
  }

  // Empty state: nothing on bye for the rest of the season. One line.
  if (data.weeks.length === 0) {
    return <Card title={TITLE} note="NO BYE CONFLICTS LEFT" area="byes" compact />;
  }

  return (
    <Card title={TITLE} note="REST OF SEASON" area="byes">

      <ul className="rows">
        {data.weeks.map((w) => {
          const isProblem = w.startersOnBye.length > 0 || w.uncoveredPositions.length > 0;
          return (
            <li key={w.week} className="row row-stack">
              <div className="row-line">
                <strong>{weekLabel(w.week, data.currentWeek)}</strong>
                {isProblem ? <Badge tone="danger">FIX</Badge> : <Badge tone="muted">BENCH ONLY</Badge>}
              </div>
              {/* Most urgent first: positions you can't fill at all. */}
              {w.uncoveredPositions.map((pos) => (
                <div key={pos} className="danger-text">
                  No {pos} available. All on bye or IR.
                </div>
              ))}
              {w.startersOnBye.length > 0 && (
                <div>Starters on bye: {w.startersOnBye.map(describePlayer).join(", ")}</div>
              )}
              {/* Quiet case: just list who's off, no alarm. */}
              {!isProblem && <div className="muted">{w.onBye.map(describePlayer).join(", ")}</div>}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
