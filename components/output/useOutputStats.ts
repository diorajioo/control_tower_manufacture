"use client";

import { withBase } from "@/lib/basePath";
import { useMemo } from "react";
import { outputParams, priorYearParams, type OutputPick, type OutputPickDim } from "@/components/output/outputPick";
import { type TacticalFilters } from "@/components/tactical/types";
import { useApiQuery, type ApiQueryState } from "@/components/ui/error";

export interface OutputStats {
  total: number; prevTotal: number; trend: number | null; theoretical: number | null;
  skuCount: number; poCount: number;
  byPlant: { name: string; qty: number }[];
}

/** /api/dashboard/output-stats for one Output visual: header filters + FG / Bulk + the pick (unless `own` made it). */
export function useOutputStats(
  filters: TacticalFilters, metric: "fg" | "bulk", pick: OutputPick | null, own: OutputPickDim | OutputPickDim[],
  /** priorYear: same request one year back (vs Last year); enabled false = no fetch, data null */
  opts: { priorYear?: boolean; enabled?: boolean } = {},
): ApiQueryState<OutputStats> {
  const { priorYear = false, enabled = true } = opts;

  const url = useMemo(() => {
    if (!enabled) return "";
    let params = outputParams(filters, pick, own);
    params.set("metric", metric);
    if (priorYear) params = priorYearParams(params);
    return withBase(`/api/dashboard/output-stats?${params}`);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, metric, priorYear, filters.plant, filters.startDate, filters.endDate, filters.period,
      // outputParams serialises pick + own into the URL string — URL change = new fetch
      // eslint-disable-next-line react-hooks/exhaustive-deps
      JSON.stringify(pick), JSON.stringify(own), JSON.stringify(filters.out)]);

  return useApiQuery<OutputStats>(url);
}
