"use client";

import { useState } from "react";
import Link from "next/link";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { SectionHeading } from "@/components/tactical/TacticalCards";
import { type TacticalFilters } from "@/components/tactical/types";
import { FigureCard } from "@/components/yield/YieldCards";
import { YieldTrendChart } from "@/components/yield/YieldTrendChart";
import { PlantRateCard } from "@/components/yield/YieldVisuals";
import { LossPartToggle, PACK_LOSS_TARGET_PCT, type LossPart } from "@/components/yield/YieldKPICard";
import { useWeight, useYieldDownstream, useYieldUpstream } from "@/components/yield/useYield";
import { combineStages, stagePlantSeries, stageTrendSeries, type StageView } from "@/components/yield/yieldSummary";
import { BULK_LOSS_TARGET_PCT } from "@/lib/kpi/alerts";
import type { YieldGrain } from "@/lib/yield/yieldFilters";

// Overview Tactical → Yield. Same layout as the other Tactical sections (heading + toggle, Tactical cards, charts).
// Bulk loss reads the same /api/yield bundles as the Yield page (all orders, no Yield filter card); Pack loss = coming soon.

export function YieldSection({ tacticalFilters }: { tacticalFilters: TacticalFilters }) {
  const w = useWeight();
  const [part, setPart] = useState<LossPart>("bulk");
  const [grain, setGrain] = useState<YieldGrain>("month");
  const [stageView, setStageView] = useState<StageView>("all");
  const bulk = part === "bulk";
  const f = { plant: tacticalFilters.plant, startDate: tacticalFilters.startDate, endDate: tacticalFilters.endDate, period: tacticalFilters.period ?? "" };
  const up = useYieldUpstream(f, {}, grain, bulk);
  const dn = useYieldDownstream(f, {}, grain, bulk);
  const both = combineStages(up.data, dn.data);
  const upT = up.data?.totals, dnT = dn.data?.totals;
  const loading = up.loading || dn.loading;
  const failed = (up.error || dn.error) && !loading;

  return (
    <div className="flex flex-col gap-4">
      <SectionHeading
        title="Yield"
        right={(
          <>
            <LossPartToggle value={part} onChange={setPart} />
            <Link href="/yield" className="text-[11px] font-semibold text-[#1E4076] hover:text-[#16305C] hover:underline" style={{ fontFamily: "Lato, sans-serif" }}>
              Open Yield page →
            </Link>
          </>
        )}
      />

      {!bulk ? (
        <div className="rounded-lg border border-[#EBEBEB] bg-gray-50 p-8 flex flex-col items-center justify-center gap-1" style={{ fontFamily: "Lato, sans-serif" }}>
          <p className="text-[12px] text-gray-400 font-semibold">Pack loss data coming soon</p>
          <p className="text-[11px] text-gray-300">Target ≤ {PACK_LOSS_TARGET_PCT}% · CT_MANUF_KEMAS not connected yet</p>
        </div>
      ) : (
        <>
          {failed && (
            <div className="px-4 py-2.5 rounded-lg bg-red-50 border border-red-200 text-[12px] text-red-600 font-medium" style={{ fontFamily: "Lato, sans-serif" }}>
              Bulk loss data could not be loaded from the ClickHouse warehouse. Refresh to try again.
            </div>
          )}
          <div className="grid grid-cols-4 gap-3">
            <FigureCard
              label="Total bulk loss" value={w.num(both?.lossKg ?? 0)} unit={w.unit} lossLike loading={loading}
              cur={both?.lossKg} prev={both?.prevLossKg} spark={both?.spark.lossKg.map((v) => w.val(v))}
              footer={upT && dnT ? `${w.fmt(upT.lossKg)} upstream + ${w.fmt(dnT.lossKg)} downstream` : undefined}
            />
            <FigureCard
              label="Bulk loss rate" value={both?.ratePct != null ? both.ratePct.toFixed(2) : "—"} unit="%" lossLike loading={loading}
              cur={both?.ratePct} prev={both?.prevRatePct} spark={both?.spark.rates}
              footer={both ? `Target ≤ ${BULK_LOSS_TARGET_PCT}% · ${w.fmt(both.lossKg)} of ${w.fmt(both.inKg)} upstream` : undefined}
            />
            <FigureCard
              label="Upstream loss rate" value={upT?.ratePct != null ? upT.ratePct.toFixed(2) : "—"} unit="%" lossLike loading={up.loading}
              cur={upT?.ratePct} prev={up.data?.prev.ratePct} spark={up.data?.spark.rates}
              footer={upT ? `Processing · ${w.fmt(upT.lossKg)} of ${w.fmt(upT.inKg)}` : undefined}
            />
            <FigureCard
              label="Downstream loss rate" value={dnT?.ratePct != null ? dnT.ratePct.toFixed(2) : "—"} unit="%" lossLike loading={dn.loading}
              cur={dnT?.ratePct} prev={dn.data?.prev.ratePct} spark={dn.data?.spark.rates}
              footer={dnT ? `Filling · ${w.fmt(dnT.lossKg)} of ${w.fmt(dnT.inKg)}` : undefined}
            />
          </div>

          <div className="grid grid-cols-[3fr_2fr] gap-4">
            <YieldTrendChart
              series={stageTrendSeries(up.data, dn.data, stageView)} grain={grain} onGrain={setGrain} loading={loading}
              legendNote={stageView === "all" ? "rate = total loss ÷ upstream consumption" : undefined}
              toggle={(
                <SegmentedToggle<StageView> ariaLabel="Stage" value={stageView} onChange={setStageView}
                  options={[{ key: "all", label: "All" }, { key: "upstream", label: "Upstream" }, { key: "downstream", label: "Downstream" }]} />
              )}
            />
            <PlantRateCard loading={loading} series={stagePlantSeries(up.data, dn.data)} />
          </div>
        </>
      )}
    </div>
  );
}
