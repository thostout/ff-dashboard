// Matchup.tsx — shows your live score this week from the server's /api/matchup.
// Like Roster.tsx it handles loading, error, empty ("no game"), and success.
// Two extras because the score is LIVE:
//   1. It re-fetches every 60 seconds ("polling").
//   2. If a refresh fails, it keeps showing the last good score with a note,
//      instead of wiping the page because of one bad request.
import { useEffect, useState } from "react";

// These types mirror server/src/matchup.ts. The web app and server are
// separate projects, so they can't import each other's code. If the server's
// shape changes, update these too.
type TeamScore = { name: string; points: number; projected: number | null };
type MatchupData = {
  week: number;
  isPlayoff: boolean;
  me: TeamScore;
  opponent: TeamScore | null; // null = bye week
  status: "in_progress" | "won" | "lost" | "tie";
};

const MATCHUP_URL = "http://localhost:3001/api/matchup";
const REFRESH_MS = 60_000; // 60 seconds

// Plain-English labels for each status. `Record<A, B>` is a dict type whose
// keys are exactly the four statuses, so TypeScript errors if we miss one.
const STATUS_LABEL: Record<MatchupData["status"], string> = {
  in_progress: "In progress",
  won: "You won!",
  lost: "You lost",
  tie: "Tie",
};

// Shows a score with 1 decimal place (ESPN projections have ~8).
// Python analogy: f"{x:.1f}"
const fmt = (x: number) => x.toFixed(1);

export default function Matchup() {
  // `undefined` = haven't loaded anything yet.
  // `null`      = loaded, and the server says there's no game this week.
  // MatchupData = loaded, here's the game.
  // Using two different "empty" values keeps those two states separate.
  const [matchup, setMatchup] = useState<MatchupData | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  useEffect(() => {
    // async function = can use `await` inside (same idea as Python's async def).
    async function load() {
      try {
        const res = await fetch(MATCHUP_URL);
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? `Server returned ${res.status}`);
        setMatchup(body.matchup ?? null);
        setError(null); // a good refresh clears any old error
        setUpdatedAt(new Date());
      } catch (err) {
        // Note: we do NOT clear `matchup` here, so the last good score stays up.
        setError(err instanceof Error ? err.message : String(err));
      }
    }

    load(); // once right away...
    const timer = setInterval(load, REFRESH_MS); // ...then every 60s

    // "Cleanup function": React runs it when this component leaves the page.
    // Without it, the timer would keep firing forever in the background
    // (a "memory leak"). Python analogy: the `finally` / `__exit__` that
    // stops a background thread.
    return () => clearInterval(timer);
  }, []);

  // --- Pick what to show (order matters, like Roster.tsx) ---
  // Nothing loaded yet: either still loading, or the very first request failed.
  if (matchup === undefined) {
    return error ? <p>Couldn't load matchup: {error}</p> : <p>Loading matchup...</p>;
  }

  // Shown under the score when a refresh failed but we have older data.
  // `toLocaleTimeString` formats the time for your computer's locale, e.g. "8:42:10 PM".
  const staleNote =
    error && updatedAt ? (
      <p>
        <small>Couldn't update ({error}). Showing data from {updatedAt.toLocaleTimeString()}.</small>
      </p>
    ) : null;

  // Empty state: no game this week.
  if (matchup === null) {
    return (
      <>
        <p>No matchup this week. The playoff schedule may not be set yet.</p>
        {staleNote}
      </>
    );
  }

  // Success: show the scoreboard.
  // `<>...</>` is a "fragment": groups elements without adding an extra box.
  const { me, opponent } = matchup; // "destructuring": like `me, opponent = m.me, m.opponent`
  return (
    <>
      <p>
        Week {matchup.week}
        {matchup.isPlayoff && " (Playoffs)"} · {STATUS_LABEL[matchup.status]}
      </p>
      {opponent === null ? (
        <p>
          {me.name}: bye week ({fmt(me.points)} pts)
        </p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Team</th>
              <th>Points</th>
              <th>Projected</th>
            </tr>
          </thead>
          <tbody>
            {/* Same row layout for both teams, so build it from a list. */}
            {[me, opponent].map((t) => (
              <tr key={t.name}>
                <td>{t.name}</td>
                <td>{fmt(t.points)}</td>
                {/* "—" when ESPN didn't send a projection */}
                <td>{t.projected === null ? "—" : fmt(t.projected)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {updatedAt && (
        <p>
          <small>Updated {updatedAt.toLocaleTimeString()} · refreshes every minute</small>
        </p>
      )}
      {staleNote}
    </>
  );
}
