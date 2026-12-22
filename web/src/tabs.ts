// tabs.ts — which of the three tabs is showing (Step 10).
// Same pattern as theme.ts and advice.ts: the choice is saved in
// localStorage so a reload keeps you on the same tab. Default: THIS WEEK.
import { useEffect, useState } from "react";

// The tabs, in order. `as const` keeps the exact strings so TypeScript can
// check them (a typo like "move" becomes an error).
export const TABS = [
  { id: "week", label: "This week" },
  { id: "team", label: "My team" },
  { id: "moves", label: "Moves" },
] as const;
export type TabId = (typeof TABS)[number]["id"]; // "week" | "team" | "moves"

const STORAGE_KEY = "ff-tab";

function isTabId(x: string | null): x is TabId {
  return TABS.some((t) => t.id === x);
}

// Saved tab, or THIS WEEK if there isn't one (or it's from an old version).
function initialTab(): TabId {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return isTabId(saved) ? saved : "week";
  } catch {
    return "week"; // storage unavailable: start on THIS WEEK
  }
}

// Returns [current tab, function to switch]. Like useState, but remembered.
export function useTab(): [TabId, (t: TabId) => void] {
  const [tab, setTab] = useState<TabId>(initialTab);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, tab);
    } catch {
      // Can't save: tabs still work for this visit.
    }
  }, [tab]);
  return [tab, setTab];
}
