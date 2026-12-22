// Roster.tsx — the "My roster" card, from /api/roster. Players are grouped
// under Starters / Bench / IR, each row showing the position, the name
// with any injury badge, NFL team, this week's game, bye week, and (Step 6)
// expected points per game, value over replacement, and position rank.
// Players whose NFL team is on bye THIS week are shown in red.
// Step 7.5: a small "▼ 146k" after the name when people on Sleeper are
// dropping one of your players: an early warning, not advice.
// It handles all FOUR states a data-driven page can be in:
// loading, error, empty, and success.
import type { RosterResponse, RosterRow, Slot } from "./types";
import { useApi } from "./useApi";
import { Badge, Card } from "./Card";
import { formatKickoff, formatOpponent, formatVor, labelTone, statusBadge, trend } from "./format";

const TITLE = "My roster";

// Group headings, in the order they appear on the page.
const GROUPS: { slot: Slot; label: string }[] = [
  { slot: "starter", label: "Starters" },
  { slot: "bench", label: "Bench" },
  { slot: "ir", label: "IR" },
];

// "Mon 12/7, 9:12 PM": the server's ISO time (UTC) in your local time zone.
function formatRefreshed(iso: string): string {
  return new Date(iso).toLocaleString([], {
    weekday: "short",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// " Sun" always, " 1:00 PM" only on wider screens. formatKickoff gives
// "Sun 1:00 PM"; split(" ") cuts it at the spaces (same as Python's split).
function KickoffShort({ iso }: { iso: string }) {
  const [day, ...time] = formatKickoff(iso).split(" ");
  return (
    <>
      {` ${day}`}
      <span className="hide-narrow"> {time.join(" ")}</span>
    </>
  );
}

// One table row. Pulled out into its own component so the main function
// stays readable (like splitting a long Python function into helpers).
function PlayerRow({ p, currentWeek }: { p: RosterRow; currentWeek: number | null }) {
  const onByeNow = currentWeek !== null && p.byeWeek === currentWeek;
  const injury = statusBadge(p.injuryStatus); // "Q", "OUT", ... or null if healthy
  const v = p.value ?? null; // { ppg, vor, posRank } or null
  const t = trend(p.adds, p.drops); // only the "down" direction is shown here
  return (
    // className adds the red "on-bye" style only when it applies.
    // (In JSX it's `className`, not `class`, because `class` is a reserved
    // word in JavaScript, like in Python.)
    <tr className={onByeNow ? "on-bye" : undefined}>
      <td className="mono">{p.position ?? "?"}</td>
      <td>
        <strong>{p.name}</strong> {onByeNow && <Badge tone="danger">BYE</Badge>}{" "}
        {/* `injury && <Badge>` renders nothing when injury is null. */}
        {injury && <Badge tone={labelTone(injury)}>{injury}</Badge>}
        {t?.dir === "down" && (
          <span className="trend-down mono small" title="Sleeper users dropped him this many times in the last 24 hours">
            {" "}
            {t.text}
          </span>
        )}
      </td>
      {/* "FA" = free agent: released, not on any NFL team. Hidden on a phone
          (hide-narrow) so the Value column fits without sideways scrolling. */}
      <td className="mono hide-narrow">{p.nflTeam ?? "FA"}</td>
      {/* "@ NYG Sun 1:00 PM", or "—" on a bye. On a phone just "@ NYG Sun":
          the time is hidden (hide-narrow) and the cell never wraps, so rows
          stay one line tall instead of four. */}
      <td className="muted mono nowrap">
        {formatOpponent(p)}
        {p.kickoff && <KickoffShort iso={p.kickoff} />}
      </td>
      {/* hide-narrow: this column is dropped on phone screens (index.css) */}
      <td className="hide-narrow muted mono num">{p.byeWeek ?? "—"}</td>
      {/* Step 6 value columns. `v &&` guards: "—" when the player has no value. */}
      <td className="hide-narrow mono num">{v ? v.ppg.toFixed(1) : "—"}</td>
      {/* Above replacement in full ink, at or below it muted. */}
      <td className={`mono num${v && v.vor > 0 ? "" : " muted"}`}>{v ? formatVor(v.vor) : "—"}</td>
      <td className="hide-narrow muted mono num">{v && p.position ? `${p.position}${v.posRank}` : "—"}</td>
    </tr>
  );
}

export default function Roster() {
  const { data, error } = useApi<RosterResponse>("/api/roster");

  // Early returns pick which state to show. Order matters.
  if (error && !data) {
    return (
      <Card title={TITLE} area="roster">
        <p className="muted">Couldn't load roster: {error}</p>
      </Card>
    );
  }
  if (!data) {
    return (
      <Card title={TITLE} area="roster">
        <p className="muted">Loading roster...</p>
      </Card>
    );
  }

  const { players, currentWeek, lastRefreshed } = data;
  const ageNote = lastRefreshed && (
    <p className="muted small mono card-foot">
      Data from {formatRefreshed(lastRefreshed)}
      {currentWeek !== null && ` (week ${currentWeek})`}. Press REFRESH at the top to update.
    </p>
  );

  if (players.length === 0) {
    return (
      <Card title={TITLE} area="roster">
        <p>No players on this roster.</p>
        {ageNote}
      </Card>
    );
  }

  return (
    <Card title={TITLE} note={`${players.length} PLAYERS`} area="roster">
      {/* The wrapper scrolls sideways on a very narrow screen instead of
          squashing the table. */}
      <div className="table-scroll">
        <table className="roster-table">
          <thead>
            <tr>
              <th>Pos</th>
              <th>Player</th>
              <th className="hide-narrow">NFL</th>
              <th>This week</th>
              <th className="hide-narrow num">Bye</th>
              <th className="hide-narrow num" title="Expected fantasy points per game">PPG</th>
              <th className="num" title="Points per game above a free replacement at the same position">Value</th>
              <th className="hide-narrow num" title="Rank at his position in the league">Rank</th>
            </tr>
          </thead>
          {/* One <tbody> per group. A table may have several, which is the
              proper way to mark "these rows belong together". */}
          {GROUPS.map(({ slot, label }) => {
            const group = players.filter((p) => p.slot === slot); // Python: [p for p in players if ...]
            if (group.length === 0) return null; // e.g. nobody on IR: skip the heading
            return (
              <tbody key={slot}>
                <tr className="group-head">
                  {/* colSpan: one cell stretched across all 8 columns */}
                  {/* padStart: "9" -> "09", so counts line up */}
                  <th colSpan={8}>
                    {label} <span className="muted">{String(group.length).padStart(2, "0")}</span>
                  </th>
                </tr>
                {group.map((p) => (
                  // `key` helps React track list items; names are unique on a roster.
                  <PlayerRow key={p.name} p={p} currentWeek={currentWeek} />
                ))}
              </tbody>
            );
          })}
        </table>
      </div>
      {ageNote}
    </Card>
  );
}
