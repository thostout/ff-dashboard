// news.ts — recent news about your players (Step 9). Free: ESPN's public
// news feed, no API key, no AI. Pure functions (plus one small async
// helper), tested in news.test.ts.
//
// What we keep from each item: the HEADLINE, when it was published, where
// to read it, and who it came from. We never copy the article text itself:
// the page links to ESPN to read the rest.
import { isObject, numberOrNull } from "./json.js";

// One news item about one player.
export type NewsItem = {
  id: number; // ESPN's id for the article (one article can be about several players)
  playerId: number; // who it's about (ESPN player id, same as ours)
  kind: "ESPN" | "RotoWire" | "Video"; // where it's from, shown on the page
  headline: string;
  published: string; // ISO time
  url: string; // the article, or the player's ESPN page when there's no article link
};

// ESPN's item types -> our labels. RotoWire notes are short injury/status
// updates with no article link of their own. Unknown types are skipped.
const KINDS: Record<string, NewsItem["kind"]> = {
  Story: "ESPN",
  HeadlineNews: "ESPN",
  Rotowire: "RotoWire",
  Media: "Video",
};

// The player's page on ESPN: where RotoWire notes (no article) link to.
export function playerPageUrl(playerId: number): string {
  return `https://www.espn.com/nfl/player/_/id/${playerId}`;
}

// One player's news response -> NewsItems. Malformed items are skipped. An
// item about a DIFFERENT player (shouldn't happen, but we asked about this
// one) is skipped too. Only a response with no `feed` list at all throws.
export function extractPlayerNews(data: unknown, playerId: number): NewsItem[] {
  if (!isObject(data) || !Array.isArray(data.feed)) {
    throw new Error("ESPN news response had no feed list");
  }
  const items: NewsItem[] = [];
  for (const raw of data.feed) {
    if (!isObject(raw)) continue;
    const id = numberOrNull(raw.id);
    const kind = typeof raw.type === "string" ? KINDS[raw.type] : undefined;
    const headline = typeof raw.headline === "string" ? raw.headline.trim() : "";
    const published = typeof raw.published === "string" ? new Date(raw.published) : null;
    if (id === null || kind === undefined || headline === "" || published === null || Number.isNaN(published.getTime())) {
      continue;
    }
    if (raw.playerId !== undefined && Number(raw.playerId) !== playerId) continue;

    // Optional chaining `?.` = "stop and give undefined if anything along
    // the way is missing" (Python: nested .get() calls).
    const links = isObject(raw.links) ? raw.links : {};
    const web = isObject(links.web) ? links.web : {};
    const href = typeof web.href === "string" && web.href.startsWith("https://") ? web.href : null;

    items.push({
      id,
      playerId,
      kind,
      headline,
      published: published.toISOString(),
      url: href ?? playerPageUrl(playerId),
    });
  }
  return items;
}

// Keep each player's most recent items from the last `days` days, newest
// first, at most `perPlayer` each. `now` is passed in so tests control the clock.
export function recentNews(items: NewsItem[], now: Date, days = 7, perPlayer = 3): NewsItem[] {
  const cutoff = now.getTime() - days * 24 * 60 * 60 * 1000;
  const sorted = items
    .filter((i) => new Date(i.published).getTime() >= cutoff)
    .sort((a, b) => b.published.localeCompare(a.published)); // ISO times sort as text
  const count = new Map<number, number>();
  return sorted.filter((i) => {
    const n = count.get(i.playerId) ?? 0;
    count.set(i.playerId, n + 1);
    return n < perPlayer;
  });
}

// Run `fn` on every item, at most `limit` at a time, and return each result
// (or the error) in the input's order. We use it to ask ESPN about 17
// players four at a time instead of all at once, which is politer to a free
// service and still fast. Python analogy: asyncio.Semaphore(limit) around
// asyncio.gather(..., return_exceptions=True).
export async function mapWithLimit<T, R>(
  inputs: T[],
  limit: number,
  fn: (input: T) => Promise<R>,
): Promise<({ ok: true; value: R } | { ok: false; error: unknown })[]> {
  const results: ({ ok: true; value: R } | { ok: false; error: unknown })[] = new Array(inputs.length);
  let next = 0; // index of the next input to start
  // Each "worker" keeps taking the next input until there are none left.
  // JS runs one line at a time, so `next++` can't be taken twice.
  async function worker(): Promise<void> {
    while (next < inputs.length) {
      const i = next++;
      try {
        results[i] = { ok: true, value: await fn(inputs[i]) };
      } catch (error) {
        results[i] = { ok: false, error };
      }
    }
  }
  const workers = Array.from({ length: Math.min(limit, inputs.length) }, () => worker());
  await Promise.all(workers);
  return results;
}
