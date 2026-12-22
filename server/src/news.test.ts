// news.test.ts — tests for the news parser and helpers (news.ts). Run with: npm test
import { describe, it, expect } from "vitest";
import { extractPlayerNews, mapWithLimit, playerPageUrl, recentNews, type NewsItem } from "./news.js";

// One feed item shaped like the real response (checked on live data).
function item(over: Record<string, unknown> = {}) {
  return {
    id: 50742461,
    type: "Story",
    headline: "Fantasy football Week 14 inactives",
    published: "2026-12-14T02:05:05Z",
    playerId: 7,
    links: { web: { href: "https://www.espn.com/fantasy/football/story/_/id/50742461" } },
    story: "LONG ARTICLE TEXT WE MUST NOT STORE",
    ...over,
  };
}

describe("extractPlayerNews", () => {
  it("keeps headline, time, link and source, but never the article text", () => {
    const [n] = extractPlayerNews({ feed: [item()] }, 7);
    expect(n).toEqual({
      id: 50742461,
      playerId: 7,
      kind: "ESPN",
      headline: "Fantasy football Week 14 inactives",
      published: "2026-12-14T02:05:05.000Z",
      url: "https://www.espn.com/fantasy/football/story/_/id/50742461",
    });
    expect(JSON.stringify(n)).not.toContain("LONG ARTICLE TEXT");
  });

  it("RotoWire notes have no article link, so they link to the player's page", () => {
    const [n] = extractPlayerNews({ feed: [item({ type: "Rotowire", links: { api: {} } })] }, 7);
    expect(n.kind).toBe("RotoWire");
    expect(n.url).toBe(playerPageUrl(7));
    expect(n.url).toBe("https://www.espn.com/nfl/player/_/id/7");
  });

  it("labels videos, and skips unknown types and malformed items", () => {
    const items = extractPlayerNews(
      {
        feed: [
          item({ type: "Media", id: 1 }),
          item({ type: "Podcast", id: 2 }), // unknown type
          item({ id: "x" }), // id not a number
          item({ headline: "   " }), // empty headline
          item({ published: "not a date" }),
          item({ playerId: 99 }), // about someone else
          item({ links: { web: { href: "javascript:alert(1)" } }, id: 3 }), // not a safe link
          "junk",
        ],
      },
      7,
    );
    expect(items.map((i) => [i.id, i.kind])).toEqual([
      [1, "Video"],
      [3, "ESPN"],
    ]);
    expect(items[1].url).toBe(playerPageUrl(7)); // unsafe link replaced
  });

  it("an empty feed is fine; a response without a feed throws", () => {
    expect(extractPlayerNews({ feed: [] }, 7)).toEqual([]);
    expect(() => extractPlayerNews({ error: "bad" }, 7)).toThrow("ESPN news response had no feed list");
  });
});

describe("recentNews", () => {
  const NOW = new Date("2026-12-22T12:00:00Z");
  const n = (id: number, playerId: number, published: string): NewsItem => ({
    id,
    playerId,
    kind: "ESPN",
    headline: `H${id}`,
    published,
    url: "https://x",
  });

  it("keeps the last 7 days, newest first, at most 3 per player", () => {
    const items = [
      n(1, 7, "2026-12-21T10:00:00.000Z"),
      n(2, 7, "2026-12-22T10:00:00.000Z"),
      n(3, 7, "2026-12-20T10:00:00.000Z"),
      n(4, 7, "2026-12-19T10:00:00.000Z"), // 4th for player 7: cut
      n(5, 8, "2026-12-10T10:00:00.000Z"), // 12 days old: cut
      n(6, 8, "2026-12-22T11:00:00.000Z"),
    ];
    expect(recentNews(items, NOW).map((i) => i.id)).toEqual([6, 2, 1, 3]);
  });

  it("returns [] when nothing is recent", () => {
    expect(recentNews([n(1, 7, "2026-01-01T00:00:00.000Z")], NOW)).toEqual([]);
  });
});

describe("mapWithLimit", () => {
  it("keeps input order, reports failures, and never runs more than `limit` at once", async () => {
    let running = 0;
    let peak = 0;
    const results = await mapWithLimit([1, 2, 3, 4, 5, 6], 2, async (x) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5)); // pretend to wait on the network
      running--;
      if (x === 4) throw new Error("boom");
      return x * 10;
    });
    expect(peak).toBe(2);
    expect(results.map((r) => (r.ok ? r.value : "error"))).toEqual([10, 20, 30, "error", 50, 60]);
  });

  it("handles an empty list", async () => {
    expect(await mapWithLimit([], 4, async (x: number) => x)).toEqual([]);
  });
});
