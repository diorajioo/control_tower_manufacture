// Upstream + downstream combined — shared by the Yield page Overview tab and the Overview Strategic / Tactical Yield.
// Combined (end-to-end) loss rate = (upstream loss + downstream loss) ÷ UPSTREAM consumption — the bulk that entered
// processing (user decision 2026-12-09). Downstream consumption is that same bulk filled again, so adding it to the
// divisor would count it twice. Never an average of the two rates. The stages are not reconciled per batch yet, so a
// short period can mix bulk made in one period with bulk filled in the next (docs/BUSINESS_LOGIC.md → 2c).

import { SERIES_TOTAL_COLOR } from "@/lib/ui/chartConfig";
import { STAGE_BAR_COLORS, STAGE_COLORS, type YieldStage } from "@/lib/yield/yieldFilters";
import { rateOf } from "@/lib/yield/yieldFormat";
import type { YieldPoint, YieldGroupRow } from "@/lib/queries/yield";
import type { TrendSeries } from "@/components/yield/YieldTrendChart";
import type { PlantSeries } from "@/components/yield/YieldVisuals";
import type { DownstreamData, UpstreamData } from "@/components/yield/useYield";

/** Column color of an aggregate "Total" series (its line is Paragon Blue, SERIES_TOTAL_COLOR). */
export const TOTAL_BAR_COLOR = "#C3CEE3";

export type StageView = "all" | YieldStage;

/** Sum per-packing-type (or per-stage) points into one point per period. */
export function sumByDate(rows: YieldPoint[]): YieldPoint[] {
  const m = new Map<string, YieldPoint>();
  for (const r of rows) {
    const p = m.get(r.date) ?? { date: r.date, inKg: 0, lossKg: 0, lossIdr: 0, inIdr: 0 };
    p.inKg += r.inKg; p.lossKg += r.lossKg; p.lossIdr += r.lossIdr ?? 0; p.inIdr += r.inIdr ?? 0;
    m.set(r.date, p);
  }
  return [...m.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Downstream plant rows come per packing type — add them up per plant. */
export function mergePlants(rows: YieldGroupRow[]): YieldGroupRow[] {
  const m = new Map<string, YieldGroupRow>();
  for (const r of rows) {
    const p = m.get(r.key) ?? { key: r.key, orders: 0, inKg: 0, lossKg: 0, lossIdr: 0, inIdr: 0 };
    p.orders += r.orders; p.inKg += r.inKg; p.lossKg += r.lossKg; p.lossIdr += r.lossIdr ?? 0; p.inIdr += r.inIdr ?? 0;
    m.set(r.key, p);
  }
  return [...m.values()];
}

/** Per period: loss of both stages, consumption of upstream only (the end-to-end rule above). */
export function endToEndPoints(up: YieldPoint[], dn: YieldPoint[]): YieldPoint[] {
  return sumByDate([...up, ...dn.map((p) => ({ ...p, inKg: 0, inIdr: 0 }))]);
}

/** Bulk loss trend series: All = one Total column + one line (end-to-end rate); a stage = that stage only. */
export function stageTrendSeries(up: UpstreamData | null, dn: DownstreamData | null, view: StageView): TrendSeries[] {
  if (view === "upstream") return [{ id: "up", label: "Upstream", barColor: STAGE_BAR_COLORS.upstream, lineColor: STAGE_COLORS.upstream, points: up?.trend ?? [] }];
  if (view === "downstream") return [{ id: "dn", label: "Downstream", barColor: STAGE_BAR_COLORS.downstream, lineColor: STAGE_COLORS.downstream, points: sumByDate(dn?.trend ?? []) }];
  return [{ id: "total", label: "Total", barColor: TOTAL_BAR_COLOR, lineColor: SERIES_TOTAL_COLOR, points: endToEndPoints(up?.trend ?? [], dn?.trend ?? []) }];
}

/** Loss rate by plant: one bar per stage. */
export function stagePlantSeries(up: UpstreamData | null, dn: DownstreamData | null): PlantSeries[] {
  return [
    { id: "up", label: "Upstream", color: STAGE_COLORS.upstream, rows: up?.plants ?? [], total: { inKg: up?.totals.inKg ?? 0, lossKg: up?.totals.lossKg ?? 0, lossIdr: up?.totals.lossIdr ?? 0, inIdr: up?.totals.inIdr ?? 0 } },
    { id: "dn", label: "Downstream", color: STAGE_COLORS.downstream, rows: dn?.plants ? mergePlants(dn.plants) : [], total: { inKg: dn?.totals.inKg ?? 0, lossKg: dn?.totals.lossKg ?? 0, lossIdr: dn?.totals.lossIdr ?? 0, inIdr: dn?.totals.inIdr ?? 0 } },
  ];
}

export interface CombinedBulkLoss {
  /** Loss of both stages; inKg = upstream consumption (the divisor); lossIdr = loss value of both stages */
  lossKg: number; inKg: number; ratePct: number | null; lossIdr: number;
  /** Upstream consumption value (IDR) — the divisor of the end-to-end IDR rate */
  inIdr: number;
  prevLossKg: number; prevInKg: number; prevRatePct: number | null; prevLossIdr: number; prevInIdr: number;
  /** Last 10 weeks, both stages added week by week (inKg / inIdr = upstream consumption) */
  spark: { rates: number[]; lossKg: number[]; lossIdr: number[]; inKg: number[]; inIdr: number[] };
}

/** Both stages: total loss, end-to-end rate (total loss ÷ upstream consumption), prior period and the weekly sparkline. */
export function combineStages(up: UpstreamData | null, dn: DownstreamData | null): CombinedBulkLoss | null {
  if (!up || !dn) return null;
  const lossKg = up.totals.lossKg + dn.totals.lossKg, inKg = up.totals.inKg;
  const prevLossKg = up.prev.lossKg + dn.prev.lossKg, prevInKg = up.prev.inKg;
  const weeks = new Map<string, { inKg: number; lossKg: number; lossIdr: number; inIdr: number }>();
  for (const [s, countsIn] of [[up.spark, true], [dn.spark, false]] as const) {
    (s.weeks ?? []).forEach((wk, i) => {
      const p = weeks.get(wk) ?? { inKg: 0, lossKg: 0, lossIdr: 0, inIdr: 0 };
      if (countsIn) { p.inKg += s.inKg?.[i] ?? 0; p.inIdr += s.inIdr?.[i] ?? 0; }
      p.lossKg += s.lossKg[i] ?? 0;
      p.lossIdr += s.lossIdr?.[i] ?? 0;
      weeks.set(wk, p);
    });
  }
  const pts = [...weeks.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-10).map(([, p]) => p);
  return {
    lossKg, inKg, ratePct: rateOf(lossKg, inKg), lossIdr: (up.totals.lossIdr ?? 0) + (dn.totals.lossIdr ?? 0), inIdr: up.totals.inIdr ?? 0,
    prevLossKg, prevInKg, prevRatePct: rateOf(prevLossKg, prevInKg), prevLossIdr: (up.prev.lossIdr ?? 0) + (dn.prev.lossIdr ?? 0), prevInIdr: up.prev.inIdr ?? 0,
    spark: {
      rates: pts.map((p) => Number((rateOf(p.lossKg, p.inKg) ?? 0).toFixed(2))),
      lossKg: pts.map((p) => p.lossKg), lossIdr: pts.map((p) => p.lossIdr), inKg: pts.map((p) => p.inKg), inIdr: pts.map((p) => p.inIdr),
    },
  };
}
