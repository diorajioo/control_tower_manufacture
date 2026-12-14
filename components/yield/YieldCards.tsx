"use client";

import { RegularKPICard } from "@/components/kpi-cards/RegularKPICard";
import { TKpiCard } from "@/components/tactical/TacticalCards";
import { BULK_LOSS_TARGET_PCT, bulkLossStatus } from "@/lib/kpi/alerts";
import type { YieldTotals } from "@/lib/queries/yield";

// Yield page cards in the Overview card formats (user decision 2026-12-09):
//   • loss rates → Strategic card (RegularKPICard): target ≤ 3%, status from the target, vs prior period, 10-week sparkline
//   • weights and counts → Tactical card (TKpiCard): value, change vs prior period, note in the footer

const relChange = (cur: number | null | undefined, prev: number | null | undefined) =>
  cur == null || prev == null || prev === 0 ? null : Number((((cur - prev) / prev) * 100).toFixed(1));

function CardSkeleton({ tall }: { tall?: boolean }) {
  return <div className={`rounded-lg border border-[#EBEBEB] bg-white animate-pulse ${tall ? "h-[188px]" : "h-[132px]"}`} />;
}

/** Strategic loss-rate card: "1.26 %", Target ≤ 3%, On Track / At Risk / Off Track from the target. */
export function LossRateCard({ label, info, totals, prev, spark, footerRight, loading, insightId }: {
  /** Only ratePct is read, so a combined (both-stage) rate can be passed as { ratePct } */
  label: string; info: string; totals: Pick<YieldTotals, "ratePct"> | undefined; prev: Pick<YieldTotals, "ratePct"> | undefined;
  spark: number[] | undefined; footerRight?: string; loading: boolean;
  /** KpiOneLiner id (Yield page AI one-liner) */
  insightId?: string;
}) {
  if (loading && !totals) return <CardSkeleton tall />;
  const rate = totals?.ratePct ?? null;
  return (
    <RegularKPICard
      label={label}
      info={info}
      value={rate == null ? "—" : rate.toFixed(2)}
      unit="%"
      targetText={`Target ≤ ${BULK_LOSS_TARGET_PCT}%`}
      status={bulkLossStatus(rate)}
      trend={relChange(rate, prev?.ratePct)}
      inverse
      priorSuffix={prev?.ratePct != null ? `(${prev.ratePct.toFixed(2)}%)` : undefined}
      priorEmptyText="No prior period data"
      sparkline={spark ?? []}
      sparkUnit="loss rate %"
      footerRight={footerRight}
      insightId={insightId}
      noData={!totals || rate == null}
    />
  );
}

/** Strategic card for a loss weight (no target defined): status from the trend vs prior period (a rise is bad). */
export function LossWeightCard({ label, info, valueKg, prevKg, unit, fmtNum, spark, footerRight, loading, insightId }: {
  label: string; info: string; valueKg: number | null | undefined; prevKg: number | null | undefined;
  unit: string; fmtNum: (kg: number) => string; spark: number[] | undefined; footerRight?: string; loading: boolean;
  insightId?: string;
}) {
  if (loading && valueKg == null) return <CardSkeleton tall />;
  return (
    <RegularKPICard
      label={label}
      info={info}
      value={valueKg == null ? "—" : fmtNum(valueKg)}
      unit={unit}
      targetText="Target not defined"
      trend={relChange(valueKg, prevKg)}
      inverse
      priorSuffix={prevKg ? `(${fmtNum(prevKg)} ${unit})` : undefined}
      priorEmptyText="No prior period data"
      sparkline={spark ?? []}
      sparkUnit={`loss ${unit}`}
      footerRight={footerRight}
      insightId={insightId}
      noData={valueKg == null}
    />
  );
}

/** Tactical card for a weight or a count. `lossLike` = a rise is bad (status shown); otherwise no status. */
export function FigureCard({ label, value, unit, cur, prev, lossLike = false, footer, spark, loading }: {
  label: string; value: string; unit?: string; cur?: number | null; prev?: number | null;
  lossLike?: boolean; footer?: string; spark?: number[]; loading: boolean;
}) {
  if (loading && cur == null) return <CardSkeleton />;
  return (
    <TKpiCard
      label={label}
      value={cur == null ? null : value}
      unit={unit}
      trend={relChange(cur, prev)}
      inverse={lossLike}
      hideStatus={!lossLike}
      sparkline={spark}
      sparkUnit={spark ? "weeks" : undefined}
      footerLeft={footer}
      subLabel={cur != null && relChange(cur, prev) == null ? "No prior period data" : undefined}
      noData={cur == null}
    />
  );
}
