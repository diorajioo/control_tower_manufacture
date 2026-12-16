"use client";

import { useState } from "react";
import Link from "next/link";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { SectionHeading } from "@/components/tactical/TacticalCards";
import { type TacticalFilters } from "@/components/tactical/types";
import { FigureCard } from "@/components/yield/YieldCards";
import { YieldTrendChart } from "@/components/yield/YieldTrendChart";
import { PlantRateCard } from "@/components/yield/YieldVisuals";
import { LossPartToggle, PACK_LOSS_TARGET_PCT, YieldUnitToggle, type LossPart, type OverviewYieldUnit } from "@/components/yield/YieldKPICard";
import { YieldUnitContext, useWeight, useYieldDownstream, useYieldUpstream } from "@/components/yield/useYield";
import { combineStages, stagePlantSeries, stageTrendSeries, type StageView } from "@/components/yield/yieldSummary";
import { BULK_LOSS_TARGET_PCT } from "@/lib/kpi/alerts";
import type { YieldGrain } from "@/lib/yield/yieldFilters";

// Overview Tactical → Yield. Same layout as the other Tactical sections (heading + toggle, Tactical cards, charts).
// Bulk loss reads the same /api/yield bundles as the Yield page (all orders, no Yield filter card); Pack loss = coming soon.

export function YieldSection({ tacticalFilters }: { tacticalFilters: TacticalFilters }) {
  const [unit, setUnit] = useState<OverviewYieldUnit>("t");
  return (
    <YieldUnitContext.Provider value={unit}>
      <YieldSectionBody tacticalFilters={tacticalFilters} unit={unit} onUnit={setUnit} />
    </YieldUnitContext.Provider>
  );
}

function YieldSectionBody({ tacticalFilters, unit, onUnit }: { tacticalFilters: TacticalFilters; unit: OverviewYieldUnit; onUnit: (u: OverviewYieldUnit) => void }) {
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
  // Rates by weight, or by value in IDR (Σ loss value ÷ Σ consumption value)
  const bothRate = both ? w.rate(both) : null;
  const bothPrev = both ? w.rate({ lossKg: both.prevLossKg, inKg: both.prevInKg, lossIdr: both.prevLossIdr, inIdr: both.prevInIdr }) : null;
  const sparkRates = (s?: { lossKg: number[]; inKg: number[]; lossIdr: number[]; inIdr: number[] }) =>
    s?.lossKg.map((l, i) => Number((w.rate({ lossKg: l, inKg: s.inKg[i] ?? 0, lossIdr: s.lossIdr[i], inIdr: s.inIdr[i] }) ?? 0).toFixed(2)));
  const bothSpark = both ? sparkRates(both.spark) : undefined;

  return (
    <div className="flex flex-col gap-4">
      <SectionHeading
        title="Yield"
        right={(
          <>
            {part === "bulk" && <YieldUnitToggle value={unit} onChange={onUnit} />}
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
              label="Total bulk loss" value={w.lossCard(both?.lossKg ?? 0, both?.lossIdr).value} unit={w.lossCard(both?.lossKg ?? 0, both?.lossIdr).unit} lossLike loading={loading}
              cur={w.m(both?.lossKg, both?.lossIdr)} prev={w.m(both?.prevLossKg, both?.prevLossIdr)}
              spark={both?.spark.lossKg.map((v, i) => w.lossVal(v, both.spark.lossIdr[i]))}
              footer={upT && dnT ? `${w.loss(upT.lossKg, upT.lossIdr)} upstream + ${w.loss(dnT.lossKg, dnT.lossIdr)} downstream` : undefined}
            />
            <FigureCard
              label="Bulk loss rate" value={bothRate != null ? bothRate.toFixed(2) : "—"} unit="%" lossLike loading={loading}
              cur={bothRate} prev={bothPrev} spark={bothSpark}
              footer={both ? `Target ≤ ${BULK_LOSS_TARGET_PCT}% · ${w.loss(both.lossKg, both.lossIdr)} of ${w.inAmt(both)} upstream` : undefined}
            />
            <FigureCard
              label="Upstream loss rate" value={w.rate(upT) != null ? w.rate(upT)!.toFixed(2) : "—"} unit="%" lossLike loading={up.loading}
              cur={w.rate(upT)} prev={w.rate(up.data?.prev)} spark={sparkRates(up.data?.spark)}
              footer={upT ? `Processing · ${w.loss(upT.lossKg, upT.lossIdr)} of ${w.inAmt(upT)}` : undefined}
            />
            <FigureCard
              label="Downstream loss rate" value={w.rate(dnT) != null ? w.rate(dnT)!.toFixed(2) : "—"} unit="%" lossLike loading={dn.loading}
              cur={w.rate(dnT)} prev={w.rate(dn.data?.prev)} spark={sparkRates(dn.data?.spark)}
              footer={dnT ? `Filling · ${w.loss(dnT.lossKg, dnT.lossIdr)} of ${w.inAmt(dnT)}` : undefined}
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
