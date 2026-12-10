// App.tsx — the whole page: a compact monospace header bar, then a grid of
// sections divided by 1px lines.
// Where each section sits is decided in index.css (`grid-template-areas`), so
// adding a section for a later step (waivers, trades...) means one new
// component here plus one new name in the CSS grid.
import Roster from "./Roster";
import Matchup from "./Matchup";
import LeagueScores from "./LeagueScores";
import ByeAlerts from "./ByeAlerts";
import LineupCheck from "./LineupCheck";
import StandingsStrip from "./StandingsStrip";
import RefreshButton from "./RefreshButton";
import { useApi } from "./useApi";
import { useTheme, type Theme } from "./theme";
import type { Health, MatchupResponse } from "./types";

const ONE_MINUTE = 60_000; // in milliseconds

// "SERVER OK" / "SERVER OFFLINE": replaces the old "Server says: ok" line.
function ServerStatus() {
  const { data, error } = useApi<Health>("/api/health");
  if (error) return <span className="danger-text" title={error}>SERVER OFFLINE</span>;
  if (!data) return <span>CONNECTING</span>;
  return <span>SERVER OK</span>;
}

// LIGHT / DARK switch: two flat text buttons; the active one is underlined.
function ThemeSwitch({ theme, setTheme }: { theme: Theme; setTheme: (t: Theme) => void }) {
  const options: Theme[] = ["light", "dark"];
  return (
    <span className="theme-switch">
      {options.map((t) => (
        <button
          key={t}
          type="button"
          className={t === theme ? "active" : undefined}
          // aria-pressed tells screen readers which option is on.
          aria-pressed={t === theme}
          onClick={() => setTheme(t)}
        >
          {t.toUpperCase()}
        </button>
      ))}
    </span>
  );
}

function App() {
  const [theme, setTheme] = useTheme();
  // Fetched ONCE here and shared by three parts of the page (standings,
  // your game, everyone else's), refreshing every minute because scores are live.
  const matchup = useApi<MatchupResponse>("/api/matchup", ONE_MINUTE);
  const week = matchup.data?.matchup?.week; // `?.` = stop if anything is missing

  return (
    <>
      <header className="topbar">
        <h1>Fantasy Copilot</h1>
        <nav className="topbar-meta">
          {week !== undefined && <span>WK {String(week).padStart(2, "0")}</span>}
          <ServerStatus />
          <RefreshButton />
          <ThemeSwitch theme={theme} setTheme={setTheme} />
        </nav>
      </header>
      {/* League table, right under the header. Same shared /api/matchup data. */}
      <StandingsStrip state={matchup} />
      {/* Most actionable first: what to fix in your lineup this week. */}
      <main className="grid">
        <LineupCheck />
        <Matchup state={matchup} />
        <LeagueScores state={matchup} />
        <ByeAlerts />
        <Roster />
      </main>
    </>
  );
}

export default App;
