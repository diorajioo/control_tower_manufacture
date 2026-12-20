"use client";

import { useState } from "react";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { YieldCard, CheckCards } from "@/components/yield/YieldParts";
import { FigureCard, LossRateCard, LossWeightCard } from "@/components/yield/YieldCards";
import { YieldTrendChart, type TrendSeries } from "@/components/yield/YieldTrendChart";
import {
  BulkSisaCard, DistributionCard, OrderTable, PlantRateCard, WhereBulkGoesCard, type FlowSection,
} from "@/components/yield/YieldVisuals";
import {
  CHECKS, FLOW_BAR_COLORS, FLOW_COLORS, NAVY, STAGE_LOSS_COLORS, type CheckDef, type YieldDims, type YieldGrain, type YieldPick,
} from "@/lib/yield/yieldFilters";
import { fmtInt, fmtPct } from "@/lib/yield/yieldFormat";
import { SERIES_TOTAL_COLOR } from "@/lib/ui/chartConfig";
import { TOTAL_BAR_COLOR, sumByDate } from "@/components/yield/yieldSummary";
import { useWeight, type DownstreamData, type OrdersData, type OrdersQuery, type YieldPageFilters } from "@/components/yield/useYield";
import { LossByProductCard, LossParetoCard } from "@/components/yield/YieldBreakdown";
import { YieldAIRisks, YieldAISummary, useYieldAI } from "@/components/yield/YieldAI";
import { YIELD_CARD_IDS } from "@/lib/yield/yieldInsight";

// Yield → Bulk loss → Downstream tab (FG packing), split by packing type: DIRECT (bulk → FG) and REFILL
// (bulk → refill → FG). Clicking the loss tree, a trend column, a plant, a distribution bucket or a packing type
// narrows the order list at the bottom.

const FLOWS = ["DIRECT", "REFILL"] as const;

export function YieldDownstream({ filters, dims, data, loading, grain, onGrain, pick, onPick, orders, ordersLoading, query, onQuery, csvUrl, onView }: {
  filters: YieldPageFilters; dims: YieldDims;
  data: DownstreamData | null; loading: boolean; grain: YieldGrain; onGrain: (g: YieldGrain) => void;
  pick: YieldPick | null; onPick: (p: YieldPick) => void;
  orders: OrdersData | null; ordersLoading: boolean; query: OrdersQuery; onQuery: (q: OrdersQuery) => void; csvUrl: string;
  onView: (def: CheckDef) => void;
}) {
  const w = useWeight();
  const [flowView, setFlowView] = useState<"all" | (typeof FLOWS)[number]>("all");
  const t = data?.totals, prev = data?.prev;
  const flows = data?.flows ?? [];
  const fl = (k: string) => flows.find((f) => f.key === k);
  const direct = fl("DIRECT"), refill = fl("REFILL");
  const sum = (fn: (f: (typeof flows)[number]) => number) => flows.reduce((a, f) => a + fn(f), 0);
  const overfillKg = sum((f) => f.reasons.overfill ?? 0);
  const refillNcKg = sum((f) => f.reasons.refillNotUsed ?? 0);
  const overfillIdr = sum((f) => f.reasonsIdr?.overfill ?? 0);
  const refillNcIdr = sum((f) => f.reasonsIdr?.refillNotUsed ?? 0);
  const both = (fn: (f: (typeof flows)[number]) => number | string) => `${direct ? fn(direct) : 0} DIRECT · ${refill ? fn(refill) : 0} REFILL`;

  const sections: FlowSection[] = flows.filter((f) => f.inKg > 0).map((f) => ({
    id: f.key, stage: "downstream", band: `${f.key} · ${w.loss(f.inKg, f.inIdr)} consumed · ${fmtInt(f.orders)} orders`,
    inKg: f.inKg, lossKg: f.lossKg, lossIdr: f.lossIdr, inIdr: f.inIdr, reasons: f.reasons, reasonsIdr: f.reasonsIdr,
    segments: [
      { key: "fg", label: "FG delivered", kg: f.inKg - f.lossKg, idr: (f.inIdr ?? 0) - (f.lossIdr ?? 0), color: NAVY },
      { key: "loss", label: "Loss", kg: f.lossKg, idr: f.lossIdr, color: STAGE_LOSS_COLORS.downstream },
    ],
  }));

  // All = DIRECT + REFILL in one column and one line (the stage's loss rate); a packing type = that one only
  const trendSeries: TrendSeries[] = flowView === "all"
    ? [{ id: "total", label: "Total", barColor: TOTAL_BAR_COLOR, lineColor: SERIES_TOTAL_COLOR, points: sumByDate(data?.trend ?? []) }]
    : [{ id: flowView, label: flowView, barColor: FLOW_BAR_COLORS[flowView], lineColor: FLOW_COLORS[flowView], points: (data?.trend ?? []).filter((p) => p.flow === flowView) }];

  const checkCount: Record<string, number | null> = data
    ? { fallback: sum((f) => f.checks.fallback), nonetto: sum((f) => f.checks.nonetto), high: sum((f) => f.checks.high) }
    : { fallback: null, nonetto: null, high: null };
  const checkDetail: Record<string, string> = {
    fallback: both((f) => fmtInt(f.checks.fallback)),
    nonetto: `${fmtInt(direct?.checks.nonetto ?? 0)} DIRECT · – REFILL`,
    high: both((f) => fmtInt(f.checks.high)),
  };

  const ai = useYieldAI("downstream", null, data, loading);

  return (
    <div className="flex flex-col gap-4">
      <YieldAISummary text={ai.insight?.summary ?? null} loading={ai.loading} onRefresh={ai.refresh} />
      <div className="grid grid-cols-2 gap-3">
        <LossWeightCard insightId={YIELD_CARD_IDS.downstream.total}
          label="Total bulk loss" valueKg={t?.lossKg} prevKg={prev?.lossKg} valueIdr={t?.lossIdr} prevIdr={prev?.lossIdr} loading={loading}
          sparkKg={data?.spark.lossKg} sparkIdr={data?.spark.lossIdr}
          info={"Bulk lost in packing (FG orders), made of:\n• Loading unloading\n• Overfill\n• Bulk sisa reject\n• FG reject\n• Refills not consumed"}
          footerRight={data ? both((f) => w.loss(f.lossKg, f.lossIdr)) : undefined}
        />
        <LossRateCard insightId={YIELD_CARD_IDS.downstream.rate}
          label="Loss rate" loading={loading} totals={t} prev={prev} spark={data?.spark}
          info={"Packing loss rate:\n• Σ bulk loss ÷ Σ consumption of the FG orders finished in the period\n• DIRECT + REFILL together\n• Never an average of order rates"}
          footerRight={data ? both((f) => fmtPct(w.rate(f), 1)) : undefined}
        />
      </div>
      <div className="grid grid-cols-4 gap-3">
        <FigureCard label="Consumption" value={w.lossCard(t?.inKg ?? 0, t?.inIdr).value} unit={w.lossCard(t?.inKg ?? 0, t?.inIdr).unit}
          cur={w.m(t?.inKg, t?.inIdr)} prev={w.m(prev?.inKg, prev?.inIdr)} loading={loading}
          footer={data ? `${w.loss(direct?.inKg ?? 0, direct?.inIdr)} DIRECT (FG) · ${w.loss(refill?.inKg ?? 0, refill?.inIdr)} REFILL (refill)` : undefined} />
        <FigureCard label="FG delivered" value={w.lossCard(t?.deliveredKg ?? 0, t?.deliveredIdr).value} unit={w.lossCard(t?.deliveredKg ?? 0, t?.deliveredIdr).unit}
          cur={w.m(t?.deliveredKg, t?.deliveredIdr)} prev={w.m(prev?.deliveredKg, prev?.deliveredIdr)} loading={loading} footer={w.isIdr ? "Delivered bulk × bulk price" : "pcs × net weight"} />
        <FigureCard label="FG orders" value={fmtInt(t?.orders ?? 0)} cur={t?.orders} prev={prev?.orders} loading={loading} footer={data ? both((f) => fmtInt(f.orders)) : undefined} />
        <FigureCard label="FG materials" value={fmtInt(t?.materials ?? 0)} cur={t?.materials} prev={prev?.materials} loading={loading} footer={data ? both((f) => fmtInt(f.materials)) : undefined} />
      </div>
      <div className="grid grid-cols-4 gap-3">
        <FigureCard label="FG delivered" value={fmtInt(t?.deliveredPcs ?? 0)} unit="pcs" cur={t?.deliveredPcs} loading={loading} footer="fg_delivered_quantity_in_pcs" />
        <FigureCard label="Reject tidak layak pakai" value={fmtInt(t?.rejectPcs ?? 0)} unit="pcs" cur={t?.rejectPcs} loading={loading} footer="Refill + FG reject pcs" />
        <FigureCard label="Refill not consumed" value={w.lossCard(refillNcKg, refillNcIdr, 2).value} unit={w.lossCard(refillNcKg, refillNcIdr, 2).unit} cur={data ? w.m(refillNcKg, refillNcIdr) : null} loading={loading}
          footer={`${fmtInt(refill?.refillNotUsedOrders ?? 0)} refill orders`} />
        <FigureCard label="Avg overfill"
          value={!t?.deliveredPcs ? "—" : w.isIdr ? (overfillIdr / t.deliveredPcs).toFixed(1) : ((overfillKg * 1000) / t.deliveredPcs).toFixed(2)}
          unit={w.isIdr ? "Rp / pc" : "g / pc"}
          cur={data ? w.m(overfillKg, overfillIdr) : null} loading={loading} footer={w.isIdr ? "Overfill value ÷ delivered pcs" : "Actual netto − net weight"} />
      </div>

      <YieldAIRisks insight={ai.insight} loading={ai.loading} onRefresh={ai.refresh} />

      <WhereBulkGoesCard
        title="Where the bulk goes, per packing type" hint="Each packing type's consumption = 100% · hover a loss part for its definition · click it to list its orders"
        sections={sections} loading={loading} pick={pick} onPick={onPick}
        note="REFILL: overfill, refill reject, loading unloading and bulk sisa reject happen in step 1 (refill); refill not consumed between steps; FG reject and loading unloading also in step 2 (assembly)."
      />

      <YieldTrendChart
        series={trendSeries} grain={grain} onGrain={onGrain} loading={loading} pick={pick}
        // DIRECT / REFILL view travels with a column click, so the order list shows that packing type only
        onPick={(p) => onPick(flowView === "all" ? p : { ...p, flow: flowView, label: `${p.label} · ${flowView}` })}
        legendNote={flowView === "all" ? "DIRECT + REFILL" : undefined}
        toggle={(
          <SegmentedToggle<"all" | (typeof FLOWS)[number]> ariaLabel="Packing type" value={flowView} onChange={setFlowView}
            options={[{ key: "all", label: "All" }, { key: "DIRECT", label: "DIRECT" }, { key: "REFILL", label: "REFILL" }]} />
        )}
      />

      <LossParetoCard stage="downstream" filters={filters} dims={dims} pick={pick} onPick={onPick} />

      <div className="grid grid-cols-2 gap-4">
        <PlantRateCard
          loading={loading} pick={pick} onPick={onPick}
          series={FLOWS.map((k) => ({
            id: k, label: k, color: FLOW_COLORS[k],
            rows: (data?.plants ?? []).filter((p) => p.flow === k),
            total: { inKg: fl(k)?.inKg ?? 0, lossKg: fl(k)?.lossKg ?? 0, lossIdr: fl(k)?.lossIdr ?? 0, inIdr: fl(k)?.inIdr ?? 0 },
          }))}
        />
        <DistributionCard buckets={data?.buckets ?? null} flows={flows} loading={loading} pick={pick} onPick={onPick} />
      </div>

      <BulkSisaCard
        reusedKg={sum((f) => f.reusedKg)} pendingKg={sum((f) => f.pendingKg)} rejectedKg={sum((f) => f.reasons.sisaReject ?? 0)} loading={loading}
        reusedIdr={sum((f) => f.reusedIdr ?? 0)} pendingIdr={sum((f) => f.pendingIdr ?? 0)} rejectedIdr={sum((f) => f.reasonsIdr?.sisaReject ?? 0)}
      />

      <LossByProductCard filters={filters} dims={dims} />

      <YieldCard title="Orders needing a second look" hint="DIRECT / REFILL · hover ⓘ for the rule · View POs for the list" loading={loading}>
        <CheckCards onView={(i) => onView(i.def)} items={CHECKS.downstream.map((def) => ({ def, count: checkCount[def.key], sub: def.owner, detail: checkDetail[def.key] }))} />
      </YieldCard>

      <YieldCard title="Order list" hint="One row per FG order (refill rows summed) · all orders in the filters · sorted by loss (kg), largest first" loading={ordersLoading}>
        <OrderTable stage="downstream" data={orders} loading={ordersLoading} query={query} onQuery={onQuery} csvUrl={csvUrl} />
      </YieldCard>
    </div>
  );
}
