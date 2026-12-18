"use client";

import { useState } from "react";
import { Droplets } from "lucide-react";
import { RegularKPICard } from "@/components/kpi-cards/RegularKPICard";
import { SkeletonCard } from "@/components/layout/SkeletonCard";
import { refetchStyle } from "@/components/ui/Loading";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { BULK_LOSS_TARGET_PCT, bulkLossStatus } from "@/lib/kpi/alerts";
import { fmtIdr, fmtPct, fmtT, rateOf } from "@/lib/yield/yieldFormat";
import { useYieldDownstream, useYieldUpstream, type YieldPageFilters } from "@/components/yield/useYield";
import { combineStages } from "@/components/yield/yieldSummary";
import { YIELD_CARD_IDS, yieldFacts } from "@/lib/yield/yieldInsight";

// Overview Strategic → Yield Loss card. Bulk loss / Pack loss toggle; each option explains itself on hover.
//   • Bulk loss = (upstream + downstream loss) ÷ upstream consumption — end to end (same rule as /yield → Overview "All").
//   • Pack loss = no data yet (CT_MANUF_KEMAS not connected).
// Reads /api/yield/upstream + /downstream with the Yield page's default grain, so it shares their cache entries.

export type LossPart = "bulk" | "pack";

export const BULK_LOSS_HINT = "Bulk loss = bulk that goes into production but does not end up in a finished good.\n• Upstream (processing, SFG orders): mixing, transfer and tank residue, plus QC rejects\n• Downstream (packing, FG orders): loading unloading, overfill, rejects, refills not used\n• Rate = (upstream loss + downstream loss) ÷ upstream consumption\n• Target ≤ 3%";
export const PACK_LOSS_HINT = "Pack loss = finished goods rejected or returned at packing.\n• Rate = Σ rejected / returned qty ÷ Σ total qty packed\n• Target ≤ 1%\n• Coming soon: data not connected yet";
export const PACK_LOSS_TARGET_PCT = 1;

/** Overview loss unit: tonnes (weight rates) or IDR (loss value, value rates) */
export type OverviewYieldUnit = "t" | "idr";
export const YIELD_UNIT_HINTS: Record<OverviewYieldUnit, string> = {
  t: "By weight:\n• Loss in tonnes\n• Rate = Σ loss weight ÷ Σ consumption weight",
  idr: "By value (Rupiah):\n• Loss value = loss qty × bulk price per gram\n• Rate = Σ loss value ÷ Σ consumption value (consumption × bulk price per gram)",
};
export function YieldUnitToggle({ value, onChange }: { value: OverviewYieldUnit; onChange: (v: OverviewYieldUnit) => void }) {
  return (
    <SegmentedToggle<OverviewYieldUnit>
      ariaLabel="Loss unit" value={value} onChange={onChange}
      options={[{ key: "t", label: "t", hint: YIELD_UNIT_HINTS.t }, { key: "idr", label: "IDR", hint: YIELD_UNIT_HINTS.idr }]}
    />
  );
}

export function LossPartToggle({ value, onChange }: { value: LossPart; onChange: (v: LossPart) => void }) {
  return (
    <SegmentedToggle<LossPart>
      ariaLabel="Yield loss part" value={value} onChange={onChange}
      options={[
        { key: "bulk", label: "Bulk loss", hint: BULK_LOSS_HINT },
        { key: "pack", label: "Pack loss", hint: PACK_LOSS_HINT },
      ]}
    />
  );
}

const relChange = (cur: number | null, prev: number | null) =>
  cur == null || prev == null || prev === 0 ? null : Number((((cur - prev) / prev) * 100).toFixed(1));

export function YieldKPICard({ filters, compact, unit: unitProp, onUnit }: {
  filters: YieldPageFilters; compact?: boolean;
  /** t / IDR, shared with the Overview Metric Trend when the page passes it */
  unit?: OverviewYieldUnit; onUnit?: (u: OverviewYieldUnit) => void;
}) {
  const [part, setPart] = useState<LossPart>("bulk");
  const [localUnit, setLocalUnit] = useState<OverviewYieldUnit>("t");
  const unit = unitProp ?? localUnit, setUnit = onUnit ?? setLocalUnit;
  const idr = unit === "idr";
  const up = useYieldUpstream(filters, {}, "month");
  const dn = useYieldDownstream(filters, {}, "month");
  const both = combineStages(up.data, dn.data);
  const toggle = (
    <span className="flex items-center gap-1.5">
      {part === "bulk" && <YieldUnitToggle value={unit} onChange={setUnit} />}
      <LossPartToggle value={part} onChange={setPart} />
    </span>
  );
  const icon = <Droplets size={13} color="#f59e0b" strokeWidth={1.75} />;

  if (part === "pack") {
    return (
      <RegularKPICard
        compact={compact} noData inverse label="Yield Loss" icon={icon} toggle={toggle}
        value="—" unit="%"
        info={PACK_LOSS_HINT}
        targetText={`Target ≤ ${PACK_LOSS_TARGET_PCT}%`}
      />
    );
  }

  // Rate by weight, or by value (Σ loss value ÷ Σ upstream consumption value) in IDR
  const rate = !both ? null : idr ? rateOf(both.lossIdr, both.inIdr) : both.ratePct;
  const prevRate = !both ? null : idr ? rateOf(both.prevLossIdr, both.prevInIdr) : both.prevRatePct;
  const spark = !both ? [] : idr
    ? both.spark.lossIdr.map((l, i) => Number((rateOf(l, both.spark.inIdr[i] ?? 0) ?? 0).toFixed(2)))
    : both.spark.rates;
  const stageRate = (t: { lossKg: number; inKg: number; lossIdr: number; inIdr: number }) => (idr ? rateOf(t.lossIdr, t.inIdr) : rateOf(t.lossKg, t.inKg));
  // AI one-liner (code-written cause, same rule as the Yield page): which stage carries the bulk loss
  const oneLiner = yieldFacts("overview", up.data, dn.data, idr ? "idr" : "weight")?.cards[YIELD_CARD_IDS.overview.total] || undefined;
  const failed = (up.error || dn.error) && !both;
  const loading = up.loading || dn.loading;
  // First load: same skeleton as the other Strategic cards, never a "No Data" card while the fetch runs
  if (loading && !both) return <SkeletonCard />;
  return (
    <div className="h-full" style={refetchStyle(loading)}>
    <RegularKPICard
      compact={compact} inverse label="Yield Loss" icon={icon} toggle={toggle}
      value={rate == null ? "—" : rate.toFixed(2)}
      unit="%"
      info={failed
        ? "Bulk loss could not be loaded from the ClickHouse warehouse. Refresh to try again."
        : "Bulk loss rate, end to end:\n• (upstream loss + downstream loss) ÷ upstream consumption\n• = the share of the bulk put into processing that is lost before it is in a finished good\n• Downstream consumption is the same bulk again, so it is not added to the divisor\n• Breakdown per stage, plant and product on the Yield page"}
      targetText={`Target ≤ ${BULK_LOSS_TARGET_PCT}%`}
      status={bulkLossStatus(rate)}
      trend={relChange(rate, prevRate)}
      priorSuffix={prevRate != null ? `(${prevRate.toFixed(2)}%)` : undefined}
      priorEmptyText="No prior period data"
      sparkline={spark}
      sparkUnit={idr ? "loss rate % (value)" : "loss rate %"}
      oneLiner={oneLiner}
      footerRight={up.data && dn.data
        ? `${idr ? fmtIdr(both?.lossIdr ?? 0) : fmtT(both?.lossKg ?? 0)} lost · Up ${fmtPct(stageRate(up.data.totals), 2)} · Down ${fmtPct(stageRate(dn.data.totals), 2)}`
        : undefined}
      noData={rate == null}
    />
    </div>
  );
}
