// Roster.tsx — the "My roster" card, from /api/roster. Players are grouped
// under Starters / Bench / IR, each row showing the position, the name
// with any injury badge, NFL team, this week's game, and bye week.
// Players whose NFL team is on bye THIS week are shown in red.
// It handles all FOUR states a data-driven page can be in:
// loading, error, empty, and success.
import type { RosterResponse, RosterRow, Slot } from "./types";
import { useApi } from "./useApi";
import { Badge, Card } from "./Card";
import { formatKickoff, formatOpponent, labelTone, statusBadge } from "./format";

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

// One table row. Pulled out into its own component so the main function
// stays readable (like splitting a long Python function into helpers).
function PlayerRow({ p, currentWeek }: { p: RosterRow; currentWeek: number | null }) {
  const onByeNow = currentWeek !== null && p.byeWeek === currentWeek;
  const injury = statusBadge(p.injuryStatus); // "Q", "OUT", ... or null if healthy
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
      </td>
      {/* "FA" = free agent: released, not on any NFL team */}
      <td className="mono">{p.nflTeam ?? "FA"}</td>
      {/* "@ NYG Sun 1:00 PM", or "—" on a bye */}
      <td className="muted mono">
        {formatOpponent(p)}
        {p.kickoff && ` ${formatKickoff(p.kickoff)}`}
      </td>
      {/* hide-narrow: this column is dropped on phone screens (index.css) */}
      <td className="hide-narrow muted mono num">{p.byeWeek ?? "—"}</td>
    </tr>
  );
}

export default function Roster() {
  const { data, error } = useApi<RosterResponse>("/api/roster");

  // Early returns pick which state to show. Order matters.
  if (error && !data) {
    return (
      <Card index={5} title={TITLE} area="roster">
        <p className="muted">Couldn't load roster: {error}</p>
      </Card>
    );
  }
  if (!data) {
    return (
      <Card index={5} title={TITLE} area="roster">
        <p className="muted">Loading roster...</p>
      </Card>
    );
  }

  const { players, currentWeek, lastRefreshed } = data;
  const ageNote = lastRefreshed && (
    <p className="muted small mono card-foot">
      Data from {formatRefreshed(lastRefreshed)}
      {currentWeek !== null && ` (week ${currentWeek})`}. Run <code>npm run refresh</code> in server/ to update.
    </p>
  );

  if (players.length === 0) {
    return (
      <Card index={5} title={TITLE} area="roster">
        <p>No players on this roster.</p>
        {ageNote}
      </Card>
    );
  }

  return (
    <Card index={5} title={TITLE} note={`${players.length} PLAYERS`} area="roster">
      {/* The wrapper scrolls sideways on a very narrow screen instead of
          squashing the table. */}
      <div className="table-scroll">
        <table className="roster-table">
          <thead>
            <tr>
              <th>Pos</th>
              <th>Player</th>
              <th>NFL</th>
              <th>This week</th>
              <th className="hide-narrow num">Bye</th>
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
                  {/* colSpan: one cell stretched across all 5 columns */}
                  {/* padStart: "9" -> "09", so counts line up */}
                  <th colSpan={5}>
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
