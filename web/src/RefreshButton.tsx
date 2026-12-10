// RefreshButton.tsx — the REFRESH button in the header bar.
// Asks the server to pull fresh data from ESPN (POST /api/refresh, the same
// code as `npm run refresh`), then tells every card on the page to reload.
// It shows each state on the button itself: REFRESH -> REFRESHING... ->
// back to REFRESH, or REFRESH FAILED (hover for the reason).
import { useState } from "react";
import { API_BASE, DATA_REFRESHED } from "./useApi";

type Status = "idle" | "running" | "failed";

export default function RefreshButton() {
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    setStatus("running");
    setError(null);
    try {
      const res = await fetch(API_BASE + "/api/refresh", { method: "POST" });
      const body = await res.json().catch(() => ({})); // not JSON? use {}
      if (!res.ok) throw new Error(body.error ?? `Server returned ${res.status}`);
      setStatus("idle");
      // Broadcast "new data saved": every useApi hook re-fetches.
      window.dispatchEvent(new Event(DATA_REFRESHED));
    } catch (err) {
      // Server offline (fetch throws) or ESPN failed (our 502). The old data
      // stays on the page; the button says it failed, hover shows why.
      setStatus("failed");
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <button
      type="button"
      className={`text-button${status === "failed" ? " danger-text" : ""}`}
      onClick={refresh}
      disabled={status === "running"} // no double-clicks while it runs
      title={error ?? "Pull the latest rosters, injuries and stats from ESPN"}
    >
      {status === "running" ? "REFRESHING..." : status === "failed" ? "REFRESH FAILED" : "REFRESH"}
    </button>
  );
}
