// Roster.tsx — shows your player names from the server's /api/roster route.
// The server reads them from the database (filled by `npm run refresh`),
// and also tells us when that refresh happened, so we show the data's age.
// It handles all FOUR states a data-driven page can be in:
// loading, error, empty, and success.
import { useEffect, useState } from "react";

export default function Roster() {
  // useState is a variable React watches: changing it re-renders the page.
  // `null` means "not loaded yet" (different from [] which means "loaded, none").
  const [players, setPlayers] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // When the data was refreshed, as an ISO time string from the server.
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
        . Run <code>npm run refresh</code> in server/ to update.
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
      <ul>
        {/* `key` helps React track list items; names are unique here. */}
        {players.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
      {ageNote}
    </>
  );
}
