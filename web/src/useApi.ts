// useApi.ts — ONE place that knows how to get data from our server.
// Before Step 5.75, every component copied the same ~10 lines:
// fetch → check res.ok → read JSON → store data or error. Now they call
//   const { data, error } = useApi<RosterResponse>("/api/roster");
// and get all of that, including the failure handling, for free.
//
// A "custom hook" is just a function whose name starts with `use` and that
// calls React's own hooks (useState, useEffect) inside it. Python analogy:
// a helper function you factor out so you stop copy-pasting the same block.
import { useEffect, useState } from "react";

// Where the server lives. One constant instead of a URL typed in 5 files,
// so if the app is ever deployed (optional Step 11) only this line changes.
export const API_BASE = "http://localhost:3001";

// The name of a browser event fired after the REFRESH button saves new data.
// Every useApi on the page listens for it and re-fetches, so all cards update
// together without reloading the page. (An "event" is a broadcast: the button
// doesn't need to know which cards exist. Python analogy: a signal/callback list.)
export const DATA_REFRESHED = "ff:data-refreshed";

// What every caller gets back. `T` is a "type parameter" (a generic): the
// caller says what shape the data has, e.g. useApi<LineupCheck>(...).
// Python analogy: typing.Generic / list[T].
export type ApiState<T> = {
  data: T | undefined; // undefined = nothing loaded yet
  error: string | null; // the latest failure, or null if the last try worked
  updatedAt: Date | null; // when data was last loaded successfully
};

// `refreshMs` (optional): re-fetch every N milliseconds ("polling"). Used for
// the live matchup scores. If a refresh fails, the OLD data stays and only
// `error` is set, so one bad request doesn't blank out the page.
export function useApi<T>(path: string, refreshMs?: number): ApiState<T> {
  const [state, setState] = useState<ApiState<T>>({ data: undefined, error: null, updatedAt: null });

  useEffect(() => {
    // If the component leaves the page while a request is in flight, we must
    // not update its state afterwards. This flag remembers that.
    let cancelled = false;

    async function load() {
      try {
        const res = await fetch(API_BASE + path);
        // Our server's errors look like { error: "..." }. If the body isn't
        // JSON at all (e.g. a proxy error page), fall back to {}.
        const body = await res.json().catch(() => ({}));
        // fetch only throws when the server can't be reached. A 500 reply
        // still "succeeds", so we turn bad statuses into errors ourselves.
        if (!res.ok) throw new Error(body.error ?? `Server returned ${res.status}`);
        if (!cancelled) setState({ data: body as T, error: null, updatedAt: new Date() });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        // `...prev` keeps data and updatedAt; only error changes.
        // (Python analogy: {**prev, "error": message})
        if (!cancelled) setState((prev) => ({ ...prev, error: message }));
      }
    }

    load(); // once right away...
    const timer = refreshMs ? setInterval(load, refreshMs) : undefined; // ...then repeat, if asked
    window.addEventListener(DATA_REFRESHED, load); // ...and after every REFRESH

    // Cleanup: React runs this when the component leaves the page (or the
    // path changes). Stops the timer so it doesn't fire forever in the
    // background, stops listening for refreshes, and marks in-flight
    // requests as unwanted.
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      window.removeEventListener(DATA_REFRESHED, load);
    };
  }, [path, refreshMs]); // re-run only if these change
  return state;
}
