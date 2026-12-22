// News.tsx — the "Player news" card (Step 9), from /api/news.
// Free: ESPN's public news feed, no AI and no API key. One compact line per
// player on your roster: the newest headline that's about HIM (not a
// roundup article that mentions half your team), with source and time.
// Older items and roundups fold away under "+N more". We show headlines
// and link out to ESPN; the articles themselves stay on ESPN.
// It's information, not advice, so it shows with ADVICE on or off.
// Handles loading, error, feed unavailable, empty, and success.
//
// Step 10: two modes, one component.
//   mode "key" (THIS WEEK tab): only players with an injury status (Q, OUT,
//     IR...), the news you need before kickoff, plus an "All news" button.
//   mode "all" (MY TEAM tab): everyone, as before.
// App.tsx fetches /api/news once and passes it to both (`state`).
import type { NewsItem, NewsResponse } from "./types";
import type { ApiState } from "./useApi";
import { Badge, Card } from "./Card";
import { labelTone, statusBadge } from "./format";

type Props = { state: ApiState<NewsResponse>; mode: "key" | "all"; onShowAll?: () => void };

// "3h ago", "2d ago": short and easy to scan.
function ago(iso: string, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60_000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

// One headline as a link. rel="noopener noreferrer" + target="_blank" =
// open in a new tab without giving that page any access back to ours.
function Headline({ n, now }: { n: NewsItem; now: Date }) {
  return (
    <>
      <a href={n.url} target="_blank" rel="noopener noreferrer">
        {n.headline}
      </a>{" "}
      <span className="muted mono small">
        {n.kind} · {ago(n.published, now)}
      </span>
    </>
  );
}

export default function News({ state, mode, onShowAll }: Props) {
  const { data, error } = state;
  const TITLE = mode === "key" ? "Key news" : "Player news";
  const area = mode === "key" ? "keynews" : "news";
  // The "see everything" link, only in key mode.
  const showAll = onShowAll && (
    <button type="button" className="text-button" onClick={onShowAll}>
      ALL NEWS →
    </button>
  );

  if (error && !data) {
    return (
      <Card title={TITLE} area={area}>
        <p className="muted">Couldn't load news: {error}</p>
      </Card>
    );
  }
  if (!data) {
    return (
      <Card title={TITLE} area={area}>
        <p className="muted">Loading news...</p>
      </Card>
    );
  }
  if (!data.available) {
    return (
      <Card title={TITLE} area={area}>
        <p className="muted">News unavailable (ESPN's news feed didn't answer at the last refresh). Try REFRESH later.</p>
      </Card>
    );
  }
  // Key mode keeps only players with an injury status. statusBadge() is
  // null for healthy players (same rule as the roster's markers).
  const players = mode === "key" ? data.players.filter((p) => statusBadge(p.injuryStatus) !== null) : data.players;

  // Empty: one line, so it doesn't take up room (compact card).
  if (players.length === 0) {
    const message = mode === "key" ? "NOTHING ON INJURED PLAYERS" : "NO NEWS IN 7 DAYS";
    return (
      <Card
        title={TITLE}
        area={area}
        compact
        note={
          <>
            {message}
            {showAll && <> · {showAll}</>}
          </>
        }
      />
    );
  }

  // How many of YOUR players each article is about. 2+ = a roundup
  // ("Week 16 inactives"), which shouldn't be anyone's headline line.
  const shared = new Map<number, number>();
  // (Counted over ALL players, so a roundup is spotted in key mode too.)
  for (const p of data.players) for (const n of p.items) shared.set(n.id, (shared.get(n.id) ?? 0) + 1);

  const now = new Date();
  return (
    <Card
      title={TITLE}
      note={
        <>
          {players.length} PLAYER{players.length === 1 ? "" : "S"} · 7 DAYS{showAll && <> · {showAll}</>}
        </>
      }
      area={area}
    >
      <ul className="rows">
        {players.map((p) => {
          const label = statusBadge(p.injuryStatus); // "Q", "OUT"... or null
          // Newest item just about him, else his newest item of any kind.
          const lead = p.items.find((n) => shared.get(n.id) === 1) ?? p.items[0];
          const rest = p.items.filter((n) => n !== lead);
          return (
            <li key={p.playerId} className="row row-stack">
              <div>
                <strong>{p.name}</strong> <span className="muted mono small">{p.position ?? "?"}</span>{" "}
                {label && <Badge tone={labelTone(label)}>{label}</Badge>}{" "}
                <Headline n={lead} now={now} />
              </div>
              {/* <details> is a built-in fold-out: no JavaScript needed. */}
              {rest.length > 0 && (
                <details className="small">
                  <summary className="muted">+{rest.length} more</summary>
                  <ul className="news-more">
                    {rest.map((n) => (
                      <li key={n.id}>
                        <Headline n={n} now={now} />
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          );
        })}
      </ul>
      <p className="muted small">Headlines from ESPN and RotoWire via ESPN's free feed. Updated on REFRESH.</p>
    </Card>
  );
}
