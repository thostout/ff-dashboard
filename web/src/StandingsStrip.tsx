// StandingsStrip.tsx — the league table as one horizontal strip (Step 5.75):
// rank, team, record, total points for every team. Since Step 10 it sits
// inside the collapsed League card on THIS WEEK, not under the header.
//   - a heavier vertical line after the last playoff spot (the "cutoff")
//   - IN on teams currently holding a playoff spot
//   - your team highlighted (filled background + solid top/bottom border)
// On a narrow screen the strip scrolls sideways: trackpad swipe, touch, or
// click-and-drag with the mouse (useDragScroll.ts). The scrollbar itself is
// hidden because it covered the bottom of the slots. Nothing moves on its own.
// Like Matchup.tsx, the data comes from App.tsx as a prop (shared request).
import type { MatchupResponse, Standings } from "./types";
import type { ApiState } from "./useApi";
import { useDragScroll } from "./useDragScroll";

export default function StandingsStrip({ state }: { state: ApiState<MatchupResponse> }) {
  const standings = state.data?.standings;

  // Loading, failed, or an older server without standings: show nothing.
  // The matchup sections below already report loading/errors for this same
  // request, so repeating the message here would just be noise.
  if (!standings || standings.teams.length === 0) return null;

  return <StripList standings={standings} />;
}

// The strip itself. A separate component so the drag hook only starts once
// the list is really on the page (its size check needs the element to exist).
function StripList({ standings }: { standings: Standings }) {
  const { playoffTeams, teams } = standings;
  // Destructuring pulls each piece out into its own variable
  // (Python: ref, cls, tab, handlers = ...).
  const { ref, className, tabIndex, handlers } = useDragScroll<HTMLOListElement>();
  return (
    // <ol> = ordered list: the right tag for a ranking.
    // aria-label gives screen readers a name for it.
    // `{...handlers}` = "spread": passes onMouseDown, onMouseMove, ...
    // all at once (Python analogy: f(**handlers)).
    <ol
      ref={ref}
      className={`standings ${className}`}
      tabIndex={tabIndex}
      aria-label="League standings"
      {...handlers}
    >
      {teams.map((t) => {
        // Class names decide the look (see index.css):
        //   me     -> highlighted slot
        //   cutoff -> the heavier line after the last playoff team
        const classes = [
          "standing",
          t.isMe && "me",
          playoffTeams !== null && t.rank === playoffTeams && "cutoff",
        ].filter(Boolean);
        // "6-7", or "6-6-1" when there's a tie.
        const record = t.ties > 0 ? `${t.wins}-${t.losses}-${t.ties}` : `${t.wins}-${t.losses}`;
        return (
          // rank is unique (team names might not be), so it makes a safe key
          <li key={t.rank} className={classes.join(" ")}>
            <div className="standing-top mono">
              {/* "01", "02" ... */}
              <span>{String(t.rank).padStart(2, "0")}</span>
              {t.inPlayoffs && <span className="standing-in">IN</span>}
            </div>
            {/* title = full name on hover, since long names get cut off with "..." */}
            <div className="standing-name" title={t.name}>
              {t.name}
            </div>
            <div className="standing-nums mono">
              <span>{record}</span>
              <span className="muted">{t.pointsFor.toFixed(1)}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
