// Shared loading states (user request 2026-12-18: never leave a visual blank or showing "No data" while it loads).
//   First load (no data yet) → skeleton (`animate-pulse` block) or the card's own placeholder, plus <Spinner/>.
//   Refetch (old data on screen) → keep the old content at 45% opacity (refetchStyle) + <Spinner/> next to the title,
//   the same rule as the Standard Line Chart (docs/UI_UX.md → Chart transitions).
// "No data" may only show once loading is false.

import type { CSSProperties } from "react";

/** 12px navy ring — the same spinner LineChartCard shows next to a chart title. */
export function Spinner({ className = "" }: { className?: string }) {
  return (
    <span role="status" aria-label="Loading"
      className={`inline-block w-3 h-3 shrink-0 border border-[#1E4076] border-t-transparent rounded-full animate-spin ${className}`} />
  );
}

/** Old content stays visible but dimmed while new data loads. */
export function refetchStyle(loading: boolean): CSSProperties {
  return { opacity: loading ? 0.45 : 1, transition: "opacity 150ms ease-out" };
}

/** Grey pulse block for a visual that has no data yet. */
export function SkeletonBlock({ height, className = "" }: { height: number | string; className?: string }) {
  return <div className={`rounded bg-gray-50 animate-pulse ${className}`} style={{ height }} aria-hidden />;
}
