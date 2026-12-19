// Waivers.tsx — the "Waiver wire" card (Step 7), from /api/waivers.
// Two parts:
//   1. Suggested moves: "ADD x / DROP y, +1.6 per game". Only shown when
//      the ADVICE switch is ON. (The server works them out either way.)
//   2. Free agents: the best available players, filterable by position.
//      Always shown: it's information, not advice.
// Handles all four states: loading, error, empty, and success.
import { useState } from "react";
import type { FreeAgent, WaiverMove, WaiversResponse } from "./types";
import { useApi } from "./useApi";
import { Badge, Card } from "./Card";
import { formatVor, formatWeekday, labelTone, statusBadge } from "./format";

const TITLE = "Waiver wire";
const SHOWN = 15; // rows in the free-agent table
const FILTERS = ["ALL", "QB", "RB", "WR", "TE", "K", "D/ST"];

// "FA" (add any time) or "W·WED" (on waivers: a claim, clears Wednesday).
function availability(status: FreeAgent["status"], waiverDate: string | null): string {
  if (status === "FREEAGENT") return "FA";
  return waiverDate ? `W·${formatWeekday(waiverDate).toUpperCase()}` : "W";
}

// One suggested move, as two lines: what to add, then what to drop.
function MoveRow({ m }: { m: WaiverMove }) {
  return (
    <li className="row row-stack">
      <div className="row-line">
        <span>
          <Badge tone="ok">ADD</Badge> <strong>{m.add.name}</strong>{" "}
          <span className="muted mono">
            {m.add.position} · {m.add.ppg.toFixed(1)}/G · {availability(m.add.status, m.add.waiverDate)}
          </span>
        </span>
        {/* The headline number: how much your best lineup improves. */}
        <strong className="mono">+{m.gain.toFixed(1)}/G</strong>
      </div>
      <div>
        <Badge tone="muted">DROP</Badge> {m.drop.name}{" "}
        <span className="muted mono">
          {m.drop.position} · {m.drop.ppg.toFixed(1)}/G
        </span>
      </div>
    </li>
  );
}

export default function Waivers({ advice }: { advice: boolean }) {
  const { data, error } = useApi<WaiversResponse>("/api/waivers");
  // Which position the table shows. useState = a variable React remembers
  // between renders; changing it re-draws the card.
  const [filter, setFilter] = useState("ALL");

  if (error && !data) {
    return (
      <Card index={6} title={TITLE} area="waivers">
        <p className="muted">Couldn't load the waiver wire: {error}</p>
      </Card>
    );
  }
  if (!data) {
    return (
      <Card index={6} title={TITLE} area="waivers">
        <p className="muted">Scanning free agents...</p>
      </Card>
    );
  }

  const { freeAgents, suggestions } = data;
  // Empty state: nothing stored (never refreshed since Step 7, or the
  // free-agent request failed at the last refresh).
  if (freeAgents.length === 0) {
    return (
      <Card index={6} title={TITLE} area="waivers">
        <p className="muted">No free agents stored. Press REFRESH at the top.</p>
      </Card>
    );
  }

  // The server already sorted best value first, so filtering keeps that order.
  const shown = freeAgents.filter((f) => filter === "ALL" || f.position === filter).slice(0, SHOWN);
  const note = advice
    ? `${suggestions.length} MOVE${suggestions.length === 1 ? "" : "S"}`
    : `${freeAgents.length} AVAILABLE`;

  return (
    <Card index={6} title={TITLE} note={note} area="waivers">
      {/* Part 1: advice, only when the switch is ON. */}
      {advice && (
        <>
          {/* <>...</> is a "fragment": groups elements without adding a box. */}
          <h3 className="subhead">Suggested moves</h3>
          {suggestions.length === 0 ? (
            <p className="muted">No pickup beats your roster by 1+ point a game right now.</p>
          ) : (
            <ul className="rows">
              {suggestions.map((m) => (
                <MoveRow key={`${m.add.playerId}-${m.drop.playerId}`} m={m} />
              ))}
            </ul>
          )}
          <p className="muted small">
            Gain = how much your best lineup's points per game go up, rest of season. Your call: nothing is changed on
            ESPN.
          </p>
        </>
      )}

      {/* Part 2: the free agents themselves. */}
      <div className="subhead-line">
        <h3 className="subhead">Best available</h3>
        {/* Same flat text buttons as LIGHT/DARK; the active one is underlined. */}
        <span className="text-switch" role="group" aria-label="Filter by position">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              className={f === filter ? "active" : undefined}
              aria-pressed={f === filter}
              onClick={() => setFilter(f)}
            >
              {f}
            </button>
          ))}
        </span>
      </div>
      {shown.length === 0 ? (
        <p className="muted">No free agents at {filter}.</p>
      ) : (
        <div className="table-scroll">
          <table className="roster-table">
            <thead>
              <tr>
                <th>Pos</th>
                <th>Player</th>
                <th>NFL</th>
                <th className="hide-narrow num" title="% of ESPN leagues that roster him">Own%</th>
                <th className="hide-narrow num" title="Expected fantasy points per game">PPG</th>
                <th className="num" title="Points per game above a free replacement at the same position">Value</th>
                <th className="num" title="FA = add now; W = waiver claim, clears that day">Avail</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((f) => {
                const injury = statusBadge(f.injuryStatus);
                const v = f.value;
                return (
                  <tr key={f.playerId}>
                    <td className="mono">{f.position ?? "?"}</td>
                    <td>
                      <strong>{f.name}</strong> {injury && <Badge tone={labelTone(injury)}>{injury}</Badge>}
                    </td>
                    <td className="mono">{f.nflTeam ?? "FA"}</td>
                    <td className="hide-narrow muted mono num">
                      {f.percentOwned === null ? "—" : f.percentOwned.toFixed(0)}
                    </td>
                    <td className="hide-narrow mono num">{v ? v.ppg.toFixed(1) : "—"}</td>
                    <td className={`mono num${v && v.vor > 0 ? "" : " muted"}`}>{v ? formatVor(v.vor) : "—"}</td>
                    <td className="muted mono num">{availability(f.status, f.waiverDate)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
