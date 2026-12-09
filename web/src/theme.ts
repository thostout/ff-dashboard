// theme.ts — light/dark mode.
// How it works: we put data-theme="light" or "dark" on the <html> element,
// and index.css has a different set of color variables for each. Your
// choice is saved in the browser's localStorage (a tiny key-value store,
// like a Python dict that survives page reloads), so it sticks.
// With no saved choice, we follow your computer's setting.
import { useEffect, useState } from "react";

export type Theme = "light" | "dark";
const STORAGE_KEY = "ff-theme";

// The theme to start with: saved choice first, else the system setting.
export function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // localStorage can throw (e.g. some private-browsing modes). Not fatal:
    // just fall through to the system setting.
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

// Puts the theme on <html> so the CSS can see it.
export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme; // sets data-theme="..."
}

// Hook for the header switch: returns the current theme and a function to set it.
export function useTheme(): [Theme, (t: Theme) => void] {
  // Passing the FUNCTION initialTheme (not its result) means React calls it
  // only once, on the first render.
  const [theme, setTheme] = useState<Theme>(initialTheme);

  // Whenever theme changes: update the page and remember the choice.
  useEffect(() => {
    applyTheme(theme);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Can't save: the switch still works for this visit.
    }
  }, [theme]);

  return [theme, setTheme];
}
