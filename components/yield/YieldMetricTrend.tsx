"use client";

import { useEffect } from "react";
import { YieldTrendChart } from "@/components/yield/YieldTrendChart";
import { YieldUnitContext, useYieldDownstream, useYieldUpstream, type YieldPageFilters } from "@/components/yield/useYield";
import { stageTrendSeries } from "@/components/yield/yieldSummary";
import type { YieldGrain } from "@/lib/yield/yieldFilters";

// Overview Metric Trend → "Yield · Bulk loss": the /yield Overview trend with Stage = All, inside the Metric Trend card
// (CT Manufacturing Reference, user request 2026-12-14). Total loss columns (upstream + downstream) and the end-to-end
// rate line (total loss ÷ upstream consumption) per period. Same /api/yield bundles and rule as the Yield Loss card.

export function YieldMetricTrend({ filters, grain, onLoading, unit = "t" }: {
  filters: YieldPageFilters; grain: YieldGrain; onLoading?: (loading: boolean) => void;
  /** Loss columns in tonnes or as loss value (IDR) — the Metric Trend header switch */
  unit?: "t" | "idr";
}) {
  const up = useYieldUpstream(filters, {}, grain);
  const dn = useYieldDownstream(filters, {}, grain);
  const loading = up.loading || dn.loading;
  useEffect(() => { onLoading?.(loading); }, [loading, onLoading]);
  if ((up.error || dn.error) && !up.data && !dn.data) {
    return (
      <div className="h-full flex items-center justify-center text-[11px] text-slate-400">
        Bulk loss could not be loaded from the ClickHouse warehouse. Refresh to try again.
      </div>
    );
  }
  return (
    <YieldUnitContext.Provider value={unit}>
      <YieldTrendChart
        bare series={stageTrendSeries(up.data, dn.data, "all")} grain={grain} onGrain={() => {}} loading={loading}
        legendNote="rate = total loss ÷ upstream consumption"
      />
    </YieldUnitContext.Provider>
  );
}
