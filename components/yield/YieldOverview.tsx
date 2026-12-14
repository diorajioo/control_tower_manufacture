"use client";

import { useState } from "react";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { YieldCard, CheckCards } from "@/components/yield/YieldParts";
import { FigureCard, LossRateCard, LossWeightCard } from "@/components/yield/YieldCards";
import { YieldTrendChart } from "@/components/yield/YieldTrendChart";
import { PlantRateCard, WhereBulkGoesCard, type FlowSection } from "@/components/yield/YieldVisuals";
import {
  CHECKS, NAVY, SAMPLES_COLOR, STAGE_LOSS_COLORS,
  type CheckDef, type YieldGrain, type YieldStage,
} from "@/lib/yield/yieldFilters";
import { fmtInt, share } from "@/lib/yield/yieldFormat";
import { useWeight, type DownstreamData, type UpstreamData } from "@/components/yield/useYield";
import { combineStages, stagePlantSeries, stageTrendSeries, type StageView } from "@/components/yield/yieldSummary";
import { YieldAIRisks, YieldAISummary, useYieldAI } from "@/components/yield/YieldAI";
import { YIELD_CARD_IDS } from "@/lib/yield/yieldInsight";

// Yield → Bulk loss → Overview tab: upstream + downstream side by side. No order list here; "View POs" opens the list.

/** Upstream "Where the bulk goes" block: ready for packing · samples & inspection (not loss) · loss. */
export function upstreamSection(up: UpstreamData, band: string): FlowSection {
  const t = up.totals;
  return {
    id: "up", stage: "upstream", band, inKg: t.inKg, lossKg: t.lossKg, reasons: up.reasons,
    segments: [
      { key: "pack", label: "Ready for packing", kg: t.packKg ?? 0, color: NAVY },
      { key: "samples", label: "Samples & inspection", kg: up.sampleKg, color: SAMPLES_COLOR, light: true, note: "Retain & stability, R&D samples and adhoc inspection — not loss" },
      { key: "loss", label: "Loss", kg: t.lossKg, color: STAGE_LOSS_COLORS.upstream },
    ],
  };
}

export function YieldOverview({ up, dn, upLoading, dnLoading, grain, onGrain, onView }: {
  up: UpstreamData | null; dn: DownstreamData | null; upLoading: boolean; dnLoading: boolean;
  grain: YieldGrain; onGrain: (g: YieldGrain) => void;
  onView: (stage: YieldStage, def: CheckDef) => void;
}) {
  const w = useWeight();
  const [stageView, setStageView] = useState<StageView>("all");
  const loading = upLoading || dnLoading;
  const upT = up?.totals, dnT = dn?.totals;
  const both = combineStages(up, dn);
  const totalLoss = both?.lossKg ?? null;
  const prevLoss = both?.prevLossKg ?? null;
  const direct = dn?.flows.find((f) => f.key === "DIRECT"), refill = dn?.flows.find((f) => f.key === "REFILL");
  const dnCheck = (k: "fallback" | "high") => (direct?.checks[k] ?? 0) + (refill?.checks[k] ?? 0);
  const sparkLoss = both?.spark.lossKg.map((v) => w.val(v));
  const dnReasons = dn ? Object.fromEntries(Object.keys(dn.flows[0]?.reasons ?? {}).map((k) => [k, dn.flows.reduce((a, f) => a + (f.reasons[k] ?? 0), 0)])) : {};

  const sections: FlowSection[] = [
    ...(up ? [upstreamSection(up, `Upstream · processing · ${w.fmt(up.totals.inKg)} consumed`)] : []),
    ...(dn ? [{
      id: "dn", stage: "downstream" as const, band: `Downstream · packing · ${w.fmt(dn.totals.inKg)} consumed`,
      inKg: dn.totals.inKg, lossKg: dn.totals.lossKg, reasons: dnReasons,
      segments: [
        { key: "fg", label: "FG delivered", kg: dn.totals.inKg - dn.totals.lossKg, color: NAVY },
        { key: "loss", label: "Loss", kg: dn.totals.lossKg, color: STAGE_LOSS_COLORS.downstream },
      ],
    }] : []),
  ];

  // All = one column (upstream + downstream loss) and one line (total loss ÷ upstream consumption, end to end)
  const trendSeries = stageTrendSeries(up, dn, stageView);
  const ai = useYieldAI("overview", up, dn);
  const ids = YIELD_CARD_IDS.overview;

  return (
    <div className="flex flex-col gap-4">
      <YieldAISummary text={ai.insight?.summary ?? null} loading={ai.loading} onRefresh={ai.refresh} />
      <div className="grid grid-cols-4 gap-3">
        <LossWeightCard
          label="Total bulk loss" valueKg={totalLoss} prevKg={prevLoss} unit={w.unit} fmtNum={(kg) => w.num(kg)} spark={sparkLoss} loading={loading} insightId={ids.total}
          info={"Bulk lost across both stages:\n• Upstream (processing, SFG orders) loss + downstream (packing, FG orders) loss\n• The stages are not reconciled per batch yet, so they are added, not chained"}
          footerRight={upT && dnT ? `Upstream ${w.fmt(upT.lossKg)} + downstream ${w.fmt(dnT.lossKg)}` : undefined}
        />
        <LossRateCard
          label="Bulk loss rate" loading={loading} spark={both?.spark.rates} insightId={ids.rate}
          totals={both ? { ratePct: both.ratePct } : undefined} prev={both ? { ratePct: both.prevRatePct } : undefined}
          info={"Bulk loss rate, end to end:\n• (upstream loss + downstream loss) ÷ upstream consumption\n• = the share of the bulk put into processing that is lost before it is in a finished good\n• Downstream consumption is the same bulk again, so it is not added to the divisor\n• Target ≤ 3%"}
          footerRight={both ? `${w.fmt(both.lossKg)} of ${w.fmt(both.inKg)} upstream` : undefined}
        />
        <LossRateCard
          label="Upstream loss rate" loading={upLoading} totals={upT} prev={up?.prev} spark={up?.spark.rates} insightId={ids.up}
          info={"Processing (upstream) loss rate:\n• Σ loss ÷ Σ consumption of the SFG orders finished in the period\n• Never an average of order rates\n• Target ≤ 3%"}
          footerRight={upT ? `${w.fmt(upT.lossKg)} of ${w.fmt(upT.inKg)} consumed` : undefined}
        />
        <LossRateCard
          label="Downstream loss rate" loading={dnLoading} totals={dnT} prev={dn?.prev} spark={dn?.spark.rates} insightId={ids.dn}
          info={"Packing (downstream) loss rate:\n• Σ loss ÷ Σ consumption of the FG orders finished in the period\n• DIRECT + REFILL together\n• Target ≤ 3%"}
          footerRight={dnT ? `${w.fmt(dnT.lossKg)} of ${w.fmt(dnT.inKg)} consumed` : undefined}
        />
      </div>
      <div className="grid grid-cols-4 gap-3">
        <FigureCard label="SFG orders" value={fmtInt(upT?.orders ?? 0)} cur={upT?.orders} prev={up?.prev.orders} loading={upLoading} footer="Bulk processing orders" />
        <FigureCard label="SFG materials" value={fmtInt(upT?.materials ?? 0)} cur={upT?.materials} prev={up?.prev.materials} loading={upLoading} footer="Unique bulk material numbers made" />
        <FigureCard label="FG orders" value={fmtInt(dnT?.orders ?? 0)} cur={dnT?.orders} prev={dn?.prev.orders} loading={dnLoading}
          footer={`${fmtInt(direct?.orders ?? 0)} direct · ${fmtInt(refill?.orders ?? 0)} refill`} />
        <FigureCard label="FG materials" value={fmtInt(dnT?.materials ?? 0)} cur={dnT?.materials} prev={dn?.prev.materials} loading={dnLoading} footer="Unique FG material numbers packed" />
      </div>

      <YieldAIRisks insight={ai.insight} loading={ai.loading} onRefresh={ai.refresh} />

      <WhereBulkGoesCard
        title="Where the bulk goes" hint="One bar per stage · each stage's consumption = 100% · hover a loss part for its definition"
        sections={sections} loading={loading}
        note="% = share of the stage's consumption; in brackets the share of that stage's loss. The two stages are not chained yet: bulk ready for packing and downstream consumption differ by period and scope until per-batch reconciliation is built."
      />

      <div className="grid grid-cols-[3fr_2fr] gap-4">
        <YieldTrendChart
          series={trendSeries} grain={grain} onGrain={onGrain} loading={loading}
          legendNote={stageView === "all" ? "rate = total loss ÷ upstream consumption" : undefined}
          toggle={(
            <SegmentedToggle<StageView> ariaLabel="Stage" value={stageView} onChange={setStageView}
              options={[{ key: "all", label: "All" }, { key: "upstream", label: "Upstream" }, { key: "downstream", label: "Downstream" }]} />
          )}
        />
        <PlantRateCard
          loading={loading}
          series={stagePlantSeries(up, dn)}
        />
      </div>

      <YieldCard title="Orders needing a second look" hint="Hover ⓘ for the rule · View POs for the list" loading={loading}>
        <CheckCards
          onView={(c) => onView(c.stageLabel === "Upstream" ? "upstream" : "downstream", c.def)}
          items={[
            { stageLabel: "Upstream", def: CHECKS.upstream[0], count: up?.checks.fallback ?? null, sub: `${share(up?.checks.fallback ?? 0, upT?.orders ?? 0).toFixed(1)}% of SFG orders` },
            { stageLabel: "Upstream", def: CHECKS.upstream[3], count: up?.checks.high ?? null, sub: `${share(up?.checks.highLossKg ?? 0, upT?.lossKg ?? 0).toFixed(1)}% of upstream loss` },
            { stageLabel: "Downstream", def: CHECKS.downstream[0], count: dn ? dnCheck("fallback") : null, sub: `${fmtInt(direct?.checks.fallback ?? 0)} direct · ${fmtInt(refill?.checks.fallback ?? 0)} refill` },
            { stageLabel: "Downstream", def: CHECKS.downstream[2], count: dn ? dnCheck("high") : null, sub: `${fmtInt(direct?.checks.high ?? 0)} direct · ${fmtInt(refill?.checks.high ?? 0)} refill` },
          ]}
        />
      </YieldCard>
    </div>
  );
}
