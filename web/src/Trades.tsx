// Trades.tsx — the "Trade ideas" card (Step 8), from /api/trades.
// Each idea is a WIN-WIN trade with another team: both best lineups go up by
// 1+ point per game (rest of season). It's all advice, so with the ADVICE
// switch OFF the card only says so. Nothing is ever proposed on ESPN: if you
// like an idea, message that manager yourself.
// Handles loading, error, advice off, deadline passed, empty, and success.
import type { MoveSide, TradeIdea, TradesResponse } from "./types";
import { useApi } from "./useApi";
import { Badge, Card } from "./Card";

const TITLE = "Trade ideas";

// "Mahomes QB 21.3/G + Swift RB 12.0/G"
function Players({ list }: { list: MoveSide[] }) {
  return (
    <>
      {list.map((p, i) => (
        <span key={p.playerId}>
          {i > 0 && " + "}
          <strong>{p.name}</strong>{" "}
          <span className="muted mono">
            {p.position} {p.ppg.toFixed(1)}/G
          </span>
        </span>
      ))}
    </>
  );
}

// One idea: who, what you give, what you get, the drop (if any), and both gains.
function IdeaRow({ t }: { t: TradeIdea }) {
  return (
    <li className="row row-stack">
      <div className="row-line">
        <span className="muted mono small">WITH {t.partnerName.toUpperCase()}</span>
        {/* Your gain is the headline; theirs is why they'd say yes. */}
        <span className="mono">
          <strong>you +{t.myGain.toFixed(1)}/G</strong> <span className="muted">· them +{t.theirGain.toFixed(1)}/G</span>
        </span>
      </div>
      <div>
        <Badge tone="muted">GIVE</Badge> <Players list={t.give} />
      </div>
      <div>
        <Badge tone="ok">GET</Badge> <Players list={t.get} />
      </div>
      {/* Getting 2 for 1 needs a roster spot: say who'd go. */}
      {(t.myDrop || t.theirDrop) && (
        <div className="muted small">
          {t.myDrop && `You'd drop ${t.myDrop.name} to make room.`}
          {t.theirDrop && `They'd drop ${t.theirDrop.name} to make room.`}
        </div>
      )}
    </li>
  );
}

// "Wed, Dec 2" in your time zone.
function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}

export default function Trades({ advice }: { advice: boolean }) {
  const { data, error } = useApi<TradesResponse>("/api/trades");

  // Advice OFF: don't even show the ideas (the whole card is advice).
  if (!advice) {
    return (
      <Card index={7} title={TITLE} area="trades">
        <p className="muted">Advice is off. Turn ADVICE on at the top to see trade ideas.</p>
      </Card>
    );
  }
  if (error && !data) {
    return (
      <Card index={7} title={TITLE} area="trades">
        <p className="muted">Couldn't load trade ideas: {error}</p>
      </Card>
    );
  }
  if (!data) {
    return (
      <Card index={7} title={TITLE} area="trades">
        <p className="muted">Checking every roster in the league...</p>
      </Card>
    );
  }

  const { ideas, deadline, deadlinePassed } = data;
  return (
    <Card index={7} title={TITLE} note={`${ideas.length} IDEA${ideas.length === 1 ? "" : "S"}`} area="trades">
      {/* After the deadline, keep the ideas (useful to learn from, and for
          next season) but say clearly that they can't be made. */}
      {deadlinePassed && deadline && (
        <p className="small">
          <Badge tone="danger">CLOSED</Badge> Your league's trade deadline was {formatDate(deadline)}. These ideas are for
          reference only.
        </p>
      )}
      {!deadlinePassed && deadline && <p className="muted small">Trade deadline: {formatDate(deadline)}.</p>}

      {ideas.length === 0 ? (
        <p className="muted">No trade helps both you and another team by 1+ point a game right now.</p>
      ) : (
        <ul className="rows">
          {ideas.map((t) => (
            <IdeaRow key={`${t.partnerTeamId}:${[...t.give, ...t.get].map((p) => p.playerId).join(",")}`} t={t} />
          ))}
        </ul>
      )}
      <p className="muted small">
        Win-win only: both teams' best lineups gain 1+ point per game, rest of season. Bench depth (byes, injuries)
        isn't counted, so check it yourself. Your call: nothing is sent to anyone on ESPN.
      </p>
    </Card>
  );
}
