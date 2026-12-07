"use client";

import { withBase } from "@/lib/basePath";
import { useState, useEffect } from "react";
import { outputParams, priorYearParams, type OutputPick, type OutputPickDim } from "@/components/output/outputPick";
import { type TacticalFilters } from "@/components/tactical/types";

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
) {
  const { priorYear = false, enabled = true } = opts;
  let params = outputParams(filters, pick, own);
  params.set("metric", metric);
  if (priorYear) params = priorYearParams(params);
  const url = enabled ? withBase(`/api/dashboard/output-stats?${params}`) : "";
  const [state, setState] = useState<{ url: string; data: OutputStats | null; loading: boolean }>({ url: "", data: null, loading: enabled });
  useEffect(() => {
    if (!url) { setState({ url: "", data: null, loading: false }); return; }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: OutputStats | null) => { if (!cancelled) setState({ url, data: d, loading: false }); })
      .catch(() => { if (!cancelled) setState({ url, data: null, loading: false }); });
    return () => { cancelled = true; };
  }, [url]);
  return state;
}
