"use client";

import { useState } from "react";
import { Droplets } from "lucide-react";
import { RegularKPICard } from "@/components/kpi-cards/RegularKPICard";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { BULK_LOSS_TARGET_PCT, bulkLossStatus } from "@/lib/kpi/alerts";
import { fmtPct } from "@/lib/yield/yieldFormat";
import { useYieldDownstream, useYieldUpstream, type YieldPageFilters } from "@/components/yield/useYield";
import { combineStages } from "@/components/yield/yieldSummary";

// Overview Strategic → Yield Loss card. Bulk loss / Pack loss toggle; each option explains itself on hover.
//   • Bulk loss = (upstream + downstream loss) ÷ upstream consumption — end to end (same rule as /yield → Overview "All").
//   • Pack loss = no data yet (CT_MANUF_KEMAS not connected).
// Reads /api/yield/upstream + /downstream with the Yield page's default grain, so it shares their cache entries.

export type LossPart = "bulk" | "pack";

export const BULK_LOSS_HINT = "Bulk (kg) lost in processing (upstream, SFG orders) and in filling (downstream, FG orders). Loss rate = Σ bulk loss ÷ Σ bulk consumption. Target ≤ 3%.";
export const PACK_LOSS_HINT = "Finished goods rejected or returned at packing: Σ rejected / returned qty ÷ Σ total qty packed. Target ≤ 1%. Coming soon — data not connected yet.";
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
        info="Pack loss: finished goods rejected or returned at packing. No data yet: CT_MANUF_KEMAS not connected."
        targetText={`Target ≤ ${PACK_LOSS_TARGET_PCT}%`}
      />
    );
  }

  const rate = both?.ratePct ?? null;
  const failed = (up.error || dn.error) && !both;
  return (
    <RegularKPICard
      compact={compact} inverse label="Yield Loss" icon={icon} toggle={toggle}
      value={rate == null ? "—" : rate.toFixed(2)}
      unit="%"
      info={failed
        ? "Bulk loss could not be loaded from the ClickHouse warehouse. Refresh to try again."
        : "Bulk loss end to end: (upstream loss + downstream loss) ÷ upstream consumption — the share of the bulk put into processing that is lost before it is in the FG. Details on the Yield page."}
      targetText={`Target ≤ ${BULK_LOSS_TARGET_PCT}%`}
      status={bulkLossStatus(rate)}
      trend={relChange(rate, both?.prevRatePct ?? null)}
      priorSuffix={both?.prevRatePct != null ? `(${both.prevRatePct.toFixed(2)}%)` : undefined}
      sparkline={both?.spark.rates ?? []}
      sparkUnit="loss rate %"
      footerRight={up.data && dn.data
        ? `Upstream ${fmtPct(up.data.totals.ratePct, 2)} · Downstream ${fmtPct(dn.data.totals.ratePct, 2)}`
        : undefined}
      noData={rate == null}
    />
  );
}
