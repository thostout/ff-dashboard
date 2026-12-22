// App.tsx — the whole page: a compact monospace header bar, three tabs
// (Step 10), and under them the active tab's grid of sections:
//   THIS WEEK  fix-before-kickoff, your matchup, key news, league (folded)
//   MY TEAM    upcoming byes, roster, all player news
//   MOVES      waiver wire, trade ideas
// Where each section sits inside a tab is decided in index.css
// (`grid-template-areas`), so adding a section means one component here
// plus one name in that tab's CSS grid.
import { useRef, type KeyboardEvent, type ReactNode } from "react";
import Roster from "./Roster";
import Matchup from "./Matchup";
import LeagueScores from "./LeagueScores";
import ByeAlerts from "./ByeAlerts";
import LineupCheck from "./LineupCheck";
import RefreshButton from "./RefreshButton";
import Waivers from "./Waivers";
import Trades from "./Trades";
import News from "./News";
import { useApi } from "./useApi";
import { useTheme, type Theme } from "./theme";
import { useAdvice } from "./advice";
import { TABS, useTab, type TabId } from "./tabs";
import { labelTone } from "./format";
import type { Health, LineupCheck as LineupCheckData, MatchupResponse, NewsResponse } from "./types";

const ONE_MINUTE = 60_000; // in milliseconds

// "SERVER OK" / "SERVER OFFLINE": replaces the old "Server says: ok" line.
function ServerStatus() {
  const { data, error } = useApi<Health>("/api/health");
  if (error) return <span className="danger-text" title={error}>SERVER OFFLINE</span>;
  if (!data) return <span>CONNECTING</span>;
  // hide-narrow: on a phone "all fine" isn't worth the space (OFFLINE above still shows).
  return <span className="hide-narrow">SERVER OK</span>;
}

// LIGHT / DARK switch: two flat text buttons; the active one is underlined.
function ThemeSwitch({ theme, setTheme }: { theme: Theme; setTheme: (t: Theme) => void }) {
  const options: Theme[] = ["light", "dark"];
  return (
    <span className="text-switch">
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

// ADVICE ON / OFF (Step 7): same flat look as LIGHT / DARK. One button that
// says what it IS, with ON/OFF underlined like the active theme.
function AdviceSwitch({ advice, setAdvice }: { advice: boolean; setAdvice: (on: boolean) => void }) {
  return (
    <span className="text-switch">
      <span>ADVICE</span>
      {[true, false].map((on) => (
        <button
          key={String(on)}
          type="button"
          className={on === advice ? "active" : undefined}
          aria-pressed={on === advice}
          onClick={() => setAdvice(on)}
          title={on ? "Show suggested moves" : "Hide suggestions: just warnings and data"}
        >
          {on ? "ON" : "OFF"}
        </button>
      ))}
    </span>
  );
}

// The three tabs, as an accessible "tablist" (the standard pattern screen
// readers know): each tab is a button with role="tab", aria-selected says
// which is on, and aria-controls points at the panel it shows.
// Keyboard: Tab moves INTO the bar (only the active tab is a Tab stop, the
// "roving tabindex" pattern); Left/Right arrows (and Home/End) switch tabs.
// `fixCount` puts the number of lineup problems on THIS WEEK, so a must-fix
// issue is visible from the other tabs too: red when a starter won't play.
function TabBar({
  tab,
  setTab,
  fix,
}: {
  tab: TabId;
  setTab: (t: TabId) => void;
  fix: { count: number; urgent: boolean };
}) {
  // References to the tab buttons, so the arrow keys can move focus.
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(e: KeyboardEvent, i: number) {
    let next: number | null = null;
    if (e.key === "ArrowRight") next = (i + 1) % TABS.length; // wraps around, like Python's %
    if (e.key === "ArrowLeft") next = (i - 1 + TABS.length) % TABS.length;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = TABS.length - 1;
    if (next === null) return; // any other key: let the browser handle it
    e.preventDefault(); // stop the page from scrolling
    setTab(TABS[next].id);
    refs.current[next]?.focus();
  }

  return (
    <nav className="tabs" role="tablist" aria-label="Sections">
      {TABS.map((t, i) => {
        const active = t.id === tab;
        return (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            id={`tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={`panel-${t.id}`}
            tabIndex={active ? 0 : -1}
            className={active ? "tab active" : "tab"}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {t.label}
            {t.id === "week" && fix.count > 0 && (
              <span
                className={fix.urgent ? "tab-count urgent" : "tab-count"}
                aria-label={`${fix.count} lineup issue${fix.count === 1 ? "" : "s"}`}
              >
                {fix.count}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

// One tab's content. Every panel stays on the page (just `hidden` when not
// active), so switching is instant and REFRESH updates all of them.
function Panel({ id, tab, children }: { id: TabId; tab: TabId; children: ReactNode }) {
  return (
    <main
      id={`panel-${id}`}
      role="tabpanel"
      aria-labelledby={`tab-${id}`}
      className={`grid grid-${id}`}
      hidden={id !== tab}
    >
      {children}
    </main>
  );
}

function App() {
  const [theme, setTheme] = useTheme();
  // Lives HERE (the top) because two cards need it: the lineup check and
  // the waiver wire. Passed down as a prop, like `matchup` below.
  const [advice, setAdvice] = useAdvice();
  // Fetched ONCE here and shared by three parts of the page (standings,
  // your game, everyone else's), refreshing every minute because scores are live.
  const matchup = useApi<MatchupResponse>("/api/matchup", ONE_MINUTE);
  const week = matchup.data?.matchup?.week; // `?.` = stop if anything is missing
  const [tab, setTab] = useTab();
  // Step 10: fetched here, not inside the cards, because more than one place
  // needs them: the lineup check also feeds the tab's must-fix count, and
  // news feeds both "key news" (THIS WEEK) and "player news" (MY TEAM).
  const lineup = useApi<LineupCheckData>("/api/lineup-check");
  const news = useApi<NewsResponse>("/api/news");
  const flags = lineup.data?.flags ?? [];
  const uncovered = lineup.data?.uncoveredPositions ?? [];
  const fix = {
    count: flags.length + uncovered.length,
    // Red when a starter won't play or a position can't be filled; a Q alone isn't urgent.
    urgent: uncovered.length > 0 || flags.some((f) => labelTone(f.label) === "danger"),
  };

  return (
    <>
      <header className="topbar">
        <h1>Fantasy Copilot</h1>
        <nav className="topbar-meta">
          {week !== undefined && <span>WK {String(week).padStart(2, "0")}</span>}
          <ServerStatus />
          <RefreshButton />
          <AdviceSwitch advice={advice} setAdvice={setAdvice} />
          <ThemeSwitch theme={theme} setTheme={setTheme} />
        </nav>
      </header>
      <TabBar tab={tab} setTab={setTab} fix={fix} />
      {/* Inside each tab, most actionable first (also the reading order
          for screen readers and the 01, 02... numbers). */}
      <Panel id="week" tab={tab}>
        <LineupCheck advice={advice} state={lineup} />
        <Matchup state={matchup} />
        <News state={news} mode="key" onShowAll={() => setTab("team")} />
        <LeagueScores state={matchup} />
      </Panel>
      <Panel id="team" tab={tab}>
        <ByeAlerts />
        <Roster />
        <News state={news} mode="all" />
      </Panel>
      <Panel id="moves" tab={tab}>
        <Waivers advice={advice} />
        <Trades advice={advice} />
      </Panel>
    </>
  );
}

export default App;
