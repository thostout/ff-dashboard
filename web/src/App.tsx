import { useEffect, useState } from "react";
import Roster from "./Roster";
import Matchup from "./Matchup";
import ByeAlerts from "./ByeAlerts";
import LineupCheck from "./LineupCheck";

type Health = { status: string; time: string };

function App() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("http://localhost:3001/api/health")
      .then((res) => {
        // Same rule as Roster.tsx: a 4xx/5xx reply doesn't throw by itself.
        if (!res.ok) throw new Error(`Server returned ${res.status}`);
        return res.json();
      })
      .then(setHealth)
      .catch((err) => setError(err.message));
  }, []);

return (
    <div>
      <h1>Fantasy Copilot</h1>
      {error && <p>Error: {error}</p>}
      {/* Show "Loading..." only while we're still waiting, not after an error. */}
      {health ? <p>Server says: {health.status} at {health.time}</p> : !error && <p>Loading...</p>}
      {/* Most actionable first: what to fix in your lineup this week. */}
      <h2>This week's lineup check</h2>
      <LineupCheck />
      <h2>This week's matchup</h2>
      <Matchup />
      <h2>Upcoming byes</h2>
      <ByeAlerts />
      <h2>My roster</h2>
      <Roster />
    </div>
  );
}

export default App;