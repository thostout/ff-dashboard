// LineupCheck.tsx — the "Saturday check" at the top of the page, from
// /api/lineup-check. For THIS week it shows, in red:
//   - starters who won't play (BYE / OUT / IR / ...) or might not (Q / D)
//   - positions where nobody healthy can swap in
//   - a warning when the data is too old to trust
// The server decides what's a problem (lineupCheck.ts); this only displays it.
import { useEffect, useState } from "react";
import type { LineupCheck as LineupCheckData } from "./types";
import { describePlayer, formatKickoff } from "./format";

export default function LineupCheck() {
  // undefined = not loaded yet.
  const [data, setData] = useState<LineupCheckData | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("http://localhost:3001/api/lineup-check")
      .then(async (res) => {
        // Same pattern as the other components: use the server's error message.
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? `Server returned ${res.status}`);
        return body;
      })
      .then(setData)
      .catch((err) => setError(err.message));
  }, []);

  if (error) return <p>Couldn't run the lineup check: {error}</p>;
  if (data === undefined) return <p>Checking your lineup...</p>;

  // Shown in every state below, because old data makes ANY answer unreliable,
  // including "all good".
  const staleWarning = data.stale && (
    <div className="alert" role="alert">
      <strong>Old data.</strong> Injury info is from {formatKickoff(data.lastRefreshed)} and may have changed. Run{" "}
      <code>npm run refresh</code> in server/ before setting your lineup.
    </div>
  );

  // Empty state: nothing to fix.
  if (data.flags.length === 0) {
    return (
      <>
        {staleWarning}
        <p>Week {data.week}: all starters are set to play (or their games have started).</p>
      </>
    );
  }

  return (
    <>
      {staleWarning}
      <div className="alert" role="alert">
        <strong>Week {data.week}: fix before kickoff</strong>
        {/* Positions you can't fill from your bench: the most urgent problem. */}
        {data.uncoveredPositions.map((pos) => (
          <div key={pos}>
            No healthy {pos} on your bench to swap in. Pick one up.
          </div>
        ))}
        <ul>
          {data.flags.map((f) => (
            <li key={f.player.name}>
              <span className="badge">{f.label}</span> {describePlayer(f.player)}
              {/* Kickoff = your deadline. Byes have no game, so no time. */}
              {f.player.kickoff && ` · plays ${formatKickoff(f.player.kickoff)}`}
              {f.reason === "questionable" && " · check news before kickoff"}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
