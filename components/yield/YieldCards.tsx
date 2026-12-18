"use client";

import { RegularKPICard } from "@/components/kpi-cards/RegularKPICard";
import { Spinner, refetchStyle } from "@/components/ui/Loading";
import { TKpiCard } from "@/components/tactical/TacticalCards";
import { BULK_LOSS_TARGET_PCT, bulkLossStatus } from "@/lib/kpi/alerts";
import { useWeight, type RateParts } from "@/components/yield/useYield";

// Yield page cards in the Overview card formats (user decision 2026-12-09):
//   • loss rates → Strategic card (RegularKPICard): target ≤ 3%, status from the target, vs prior period, 10-week sparkline
//   • weights and counts → Tactical card (TKpiCard): value, change vs prior period, note in the footer

const relChange = (cur: number | null | undefined, prev: number | null | undefined) =>
  cur == null || prev == null || prev === 0 ? null : Number((((cur - prev) / prev) * 100).toFixed(1));

function CardSkeleton({ tall }: { tall?: boolean }) {
  return <div className={`rounded-lg border border-[#EBEBEB] bg-white animate-pulse ${tall ? "h-[188px]" : "h-[132px]"}`} />;
}

/** Refetch: the card keeps its old values at 45% with a spinner top-right (components/ui/Loading.tsx). */
function Refetching({ loading, children }: { loading: boolean; children: React.ReactNode }) {
  return (
    <div className="relative grid">
      <div className="grid" style={refetchStyle(loading)}>{children}</div>
      {loading && <Spinner className="absolute top-5 right-4" />}
    </div>
  );
}

/** Weekly loss + consumption (weight and value) — the sparkline of a rate card */
export interface RateSpark { lossKg: number[]; inKg: number[]; lossIdr?: number[]; inIdr?: number[] }

/** Strategic loss-rate card: "1.26 %", Target ≤ 3%, On Track / At Risk / Off Track from the target.
 *  Rate = Σ loss ÷ Σ consumption by weight, or by value in IDR mode (useWeight().rate). */
export function LossRateCard({ label, info, totals, prev, spark, footerRight, loading, insightId }: {
  label: string; info: string; totals: RateParts | null | undefined; prev: RateParts | null | undefined;
  spark: RateSpark | undefined; footerRight?: string; loading: boolean;
  /** KpiOneLiner id (Yield page AI one-liner) */
  insightId?: string;
}) {
  const w = useWeight();
  if (loading && !totals) return <CardSkeleton tall />;
  const rate = w.rate(totals);
  const prevRate = w.rate(prev);
  const sparkRates = (spark?.lossKg ?? []).map((_, i) => Number((w.rate({
    lossKg: spark!.lossKg[i], inKg: spark!.inKg[i] ?? 0, lossIdr: spark!.lossIdr?.[i], inIdr: spark!.inIdr?.[i],
  }) ?? 0).toFixed(2)));
  return (
    <Refetching loading={loading}>
    <RegularKPICard
      label={label}
      info={info}
      value={rate == null ? "—" : rate.toFixed(2)}
      unit="%"
      targetText={`Target ≤ ${BULK_LOSS_TARGET_PCT}%`}
      status={bulkLossStatus(rate)}
      trend={relChange(rate, prevRate)}
      inverse
      priorSuffix={prevRate != null ? `(${prevRate.toFixed(2)}%)` : undefined}
      priorEmptyText="No prior period data"
      sparkline={sparkRates}
      sparkUnit={w.isIdr ? "loss rate % (value)" : "loss rate %"}
      footerRight={footerRight}
      insightId={insightId}
      noData={!totals || rate == null}
    />
    </Refetching>
  );
}

/** Strategic card for a loss amount (no target defined): status from the trend vs prior period (a rise is bad).
 *  Shows the loss weight (t / kg) or, in IDR mode, its value in Rupiah — the change vs prior period uses the same measure. */
export function LossWeightCard({ label, info, valueKg, prevKg, valueIdr, prevIdr, sparkKg, sparkIdr, footerRight, loading, insightId }: {
  label: string; info: string; valueKg: number | null | undefined; prevKg: number | null | undefined;
  valueIdr: number | null | undefined; prevIdr: number | null | undefined;
  sparkKg: number[] | undefined; sparkIdr: number[] | undefined; footerRight?: string; loading: boolean;
  insightId?: string;
}) {
  const w = useWeight();
  if (loading && valueKg == null) return <CardSkeleton tall />;
  const card = w.lossCard(valueKg ?? 0, valueIdr ?? 0);
  const cur = w.isIdr ? valueIdr : valueKg, prev = w.isIdr ? prevIdr : prevKg;
  const spark = (sparkKg ?? []).map((kg, i) => w.lossVal(kg, sparkIdr?.[i] ?? 0));
  return (
    <Refetching loading={loading}>
    <RegularKPICard
      label={label}
      info={info}
      value={valueKg == null ? "—" : card.value}
      unit={card.unit}
      targetText="Target not defined"
      trend={relChange(cur, prev)}
      inverse
      priorSuffix={prev ? `(${w.loss(prevKg ?? 0, prevIdr ?? 0)})` : undefined}
      priorEmptyText="No prior period data"
      sparkline={spark}
      sparkUnit={`loss ${w.lossUnit}`}
      footerRight={footerRight}
      insightId={insightId}
      noData={valueKg == null}
    />
    </Refetching>
  );
}

/** Tactical card for a weight or a count. `lossLike` = a rise is bad (status shown); otherwise no status. */
export function FigureCard({ label, value, unit, cur, prev, lossLike = false, footer, spark, loading }: {
  label: string; value: string; unit?: string; cur?: number | null; prev?: number | null;
  lossLike?: boolean; footer?: string; spark?: number[]; loading: boolean;
}) {
  if (loading && cur == null) return <CardSkeleton />;
  return (
    <Refetching loading={loading}>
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
    </Refetching>
  );
}
