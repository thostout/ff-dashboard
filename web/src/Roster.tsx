// Roster.tsx — your roster as a table from the server's /api/roster route:
// Name · Pos · NFL · Bye · Slot. Players whose NFL team is on bye THIS week
// are shown in red.
// The server reads the data from the database (filled by `npm run refresh`)
// and tells us when that refresh happened, so we show the data's age.
// It handles all FOUR states a data-driven page can be in:
// loading, error, empty, and success.
import { useEffect, useState } from "react";
import type { RosterRow, Slot } from "./types";
import { formatKickoff, formatOpponent, statusBadge } from "./format";

// What to print in the Slot column.
const SLOT_LABEL: Record<Slot, string> = { starter: "Starter", bench: "Bench", ir: "IR" };

export default function Roster() {
  // useState is a variable React watches: changing it re-renders the page.
  // `null` means "not loaded yet" (different from [] which means "loaded, none").
  const [players, setPlayers] = useState<RosterRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The week the data is from, and when it was refreshed (ISO time string).
  const [currentWeek, setCurrentWeek] = useState<number | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState<string | null>(null);

  // useEffect with [] runs once when the component first appears (on mount).
  useEffect(() => {
    fetch("http://localhost:3001/api/roster")
      .then(async (res) => {
        // Read the JSON body first. Our server's error replies look like
        // { error: "..." }. If the body isn't JSON at all, fall back to {}.
        const body = await res.json().catch(() => ({}));
        // fetch only rejects on network failure (server down). A 500 reply
        // still "succeeds", so we turn bad statuses into errors ourselves,
        // using the server's message if it sent one, else the status code.
        if (!res.ok) throw new Error(body.error ?? `Server returned ${res.status}`);
        return body;
      })
      .then((data) => {
        setPlayers(data.players);
        setCurrentWeek(data.currentWeek ?? null);
        setLastRefreshed(data.lastRefreshed ?? null);
      })
      .catch((err) => setError(err.message));
  }, []);

  // "Data from Sun 12/7, 3:08 PM": converts the server's ISO time (UTC)
  // into your computer's local time zone and a readable format.
  const ageNote = lastRefreshed && (
    <p>
      <small>
        Data from{" "}
        {new Date(lastRefreshed).toLocaleString([], {
          weekday: "short",
          month: "numeric",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })}
        {currentWeek !== null && ` (week ${currentWeek})`}. Run <code>npm run refresh</code> in server/ to
        update.
      </small>
    </p>
  );

  // Early returns pick which state to show. Order matters.
  if (error) return <p>Couldn't load roster: {error}</p>;
  if (players === null) return <p>Loading roster...</p>;
  if (players.length === 0) {
    return (
      <>
        <p>No players on this roster.</p>
        {ageNote}
      </>
    );
  }

  return (
    <>
      <table className="roster-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Status</th>
            <th>Pos</th>
            <th>NFL</th>
            <th>Game</th>
            <th>Bye</th>
            <th>Slot</th>
          </tr>
        </thead>
        <tbody>
          {players.map((p) => {
            const onByeNow = currentWeek !== null && p.byeWeek === currentWeek;
            const badge = statusBadge(p.injuryStatus); // "Q", "OUT", ... or null if healthy
            return (
              // `key` helps React track list items; names are unique on a roster.
              // className adds the red "on-bye" style only when it applies.
              // (In JSX it's `className`, not `class`, because `class` is a
              // reserved word in JavaScript, like in Python.)
              <tr key={p.name} className={onByeNow ? "on-bye" : undefined}>
                <td>{p.name}</td>
                {/* `badge && <span>` renders nothing when badge is null. */}
                <td>{badge && <span className="badge">{badge}</span>}</td>
                <td>{p.position ?? "?"}</td>
                {/* "FA" = free agent: released, not on any NFL team */}
                <td>{p.nflTeam ?? "FA"}</td>
                {/* "@ NYG Sun 1:00 PM", or "—" on a bye */}
                <td>
                  {formatOpponent(p)}
                  {p.kickoff && ` ${formatKickoff(p.kickoff)}`}
                </td>
                <td>{onByeNow ? "BYE" : (p.byeWeek ?? "—")}</td>
                <td>{SLOT_LABEL[p.slot]}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {ageNote}
    </>
  );
}
