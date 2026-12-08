// ByeAlerts.tsx — warns about bye-week problems, from /api/byes.
// The server does the thinking (conflicts.ts); this component only decides
// how loud each week's message should be:
//   - red alert box: a starter on bye, or a position with nobody available
//   - plain small text: only bench players on bye (no action needed)
//   - "all clear" message when there's nothing ahead
import { useEffect, useState } from "react";
import type { ByeWeek, RosterRow } from "./types";

// "Trey McBride (TE, ARI)"
const describe = (p: RosterRow) => `${p.name} (${p.position ?? "?"}, ${p.nflTeam ?? "FA"})`;

// "this week" / "next week" / "week 16"
function weekLabel(week: number, currentWeek: number): string {
  if (week === currentWeek) return `This week (week ${week})`;
  if (week === currentWeek + 1) return `Next week (week ${week})`;
  return `Week ${week}`;
}

export default function ByeAlerts() {
  // undefined = not loaded yet; otherwise the server's answer.
  const [data, setData] = useState<{ currentWeek: number; weeks: ByeWeek[] } | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("http://localhost:3001/api/byes")
      .then(async (res) => {
        // Same pattern as Roster.tsx: use the server's error message if any.
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? `Server returned ${res.status}`);
        return body;
      })
      .then(setData)
      .catch((err) => setError(err.message));
  }, []);

  if (error) return <p>Couldn't load bye weeks: {error}</p>;
  if (data === undefined) return <p>Checking bye weeks...</p>;

  // Empty state: nothing on bye for the rest of the season.
  if (data.weeks.length === 0) {
    return <p>No bye-week problems for the rest of the season.</p>;
  }

  return (
    <>
      {data.weeks.map((w) => {
        const isProblem = w.startersOnBye.length > 0 || w.uncoveredPositions.length > 0;
        const label = weekLabel(w.week, data.currentWeek);

        // Quiet case: only bench players are off. Mention it, don't alarm.
        if (!isProblem) {
          return (
            <p key={w.week}>
              <small>
                {label}: bench only on bye: {w.onBye.map(describe).join(", ")}. No lineup change needed.
              </small>
            </p>
          );
        }

        // Loud case: something in your lineup needs fixing.
        // `role="alert"` tells screen readers this is important.
        return (
          <div key={w.week} className="alert" role="alert">
            <strong>{label}</strong>
            {/* Most urgent first: positions you can't fill at all. */}
            {w.uncoveredPositions.map((pos) => (
              <div key={pos}>
                No {pos} available. Every {pos} you have is on bye or IR. Pick one up.
              </div>
            ))}
            {w.startersOnBye.length > 0 && (
              <div>Starting but on bye: {w.startersOnBye.map(describe).join(", ")}</div>
            )}
          </div>
        );
      })}
    </>
  );
}
