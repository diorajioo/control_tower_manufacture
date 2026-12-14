"use client";

import { useState } from "react";
import { Droplets } from "lucide-react";
import { RegularKPICard } from "@/components/kpi-cards/RegularKPICard";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { BULK_LOSS_TARGET_PCT, bulkLossStatus } from "@/lib/kpi/alerts";
import { fmtPct } from "@/lib/yield/yieldFormat";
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

export function YieldKPICard({ filters, compact }: { filters: YieldPageFilters; compact?: boolean }) {
  const [part, setPart] = useState<LossPart>("bulk");
  const up = useYieldUpstream(filters, {}, "month");
  const dn = useYieldDownstream(filters, {}, "month");
  const both = combineStages(up.data, dn.data);
  const toggle = <LossPartToggle value={part} onChange={setPart} />;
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

  const rate = both?.ratePct ?? null;
  // AI one-liner (code-written cause, same rule as the Yield page): which stage carries the bulk loss
  const oneLiner = yieldFacts("overview", up.data, dn.data)?.cards[YIELD_CARD_IDS.overview.total] || undefined;
  const failed = (up.error || dn.error) && !both;
  return (
    <RegularKPICard
      compact={compact} inverse label="Yield Loss" icon={icon} toggle={toggle}
      value={rate == null ? "—" : rate.toFixed(2)}
      unit="%"
      info={failed
        ? "Bulk loss could not be loaded from the ClickHouse warehouse. Refresh to try again."
        : "Bulk loss rate, end to end:\n• (upstream loss + downstream loss) ÷ upstream consumption\n• = the share of the bulk put into processing that is lost before it is in a finished good\n• Downstream consumption is the same bulk again, so it is not added to the divisor\n• Breakdown per stage, plant and product on the Yield page"}
      targetText={`Target ≤ ${BULK_LOSS_TARGET_PCT}%`}
      status={bulkLossStatus(rate)}
      trend={relChange(rate, both?.prevRatePct ?? null)}
      priorSuffix={both?.prevRatePct != null ? `(${both.prevRatePct.toFixed(2)}%)` : undefined}
      priorEmptyText="No prior period data"
      sparkline={both?.spark.rates ?? []}
      sparkUnit="loss rate %"
      oneLiner={oneLiner}
      footerRight={up.data && dn.data
        ? `Upstream ${fmtPct(up.data.totals.ratePct, 2)} · Downstream ${fmtPct(dn.data.totals.ratePct, 2)}`
        : undefined}
      noData={rate == null}
    />
  );
}
