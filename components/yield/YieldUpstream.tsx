"use client";

import { YieldCard, CheckCards } from "@/components/yield/YieldParts";
import { FigureCard, LossRateCard, LossWeightCard } from "@/components/yield/YieldCards";
import { YieldTrendChart } from "@/components/yield/YieldTrendChart";
import { OrderTable, PlantRateCard, SourceMixCard, WhereBulkGoesCard } from "@/components/yield/YieldVisuals";
import { upstreamSection } from "@/components/yield/YieldOverview";
import { LossParetoCard } from "@/components/yield/YieldBreakdown";
import { YieldAIRisks, YieldAISummary, useYieldAI } from "@/components/yield/YieldAI";
import { YIELD_CARD_IDS } from "@/lib/yield/yieldInsight";
import { CHECKS, STAGE_BAR_COLORS, STAGE_COLORS, type CheckDef, type YieldDims, type YieldGrain, type YieldPick } from "@/lib/yield/yieldFilters";
import { fmtInt, share } from "@/lib/yield/yieldFormat";
import { useWeight, type OrdersData, type OrdersQuery, type UpstreamData, type YieldPageFilters } from "@/components/yield/useYield";

// Yield → Bulk loss → Upstream tab (SFG bulk processing). Clicking the loss tree, a trend column, a plant or a
// consumption source narrows the order list at the bottom.

export function YieldUpstream({ filters, dims, data, loading, grain, onGrain, pick, onPick, orders, ordersLoading, query, onQuery, csvUrl, onView }: {
  filters: YieldPageFilters; dims: YieldDims;
  data: UpstreamData | null; loading: boolean; grain: YieldGrain; onGrain: (g: YieldGrain) => void;
  pick: YieldPick | null; onPick: (p: YieldPick) => void;
  orders: OrdersData | null; ordersLoading: boolean; query: OrdersQuery; onQuery: (q: OrdersQuery) => void; csvUrl: string;
  onView: (def: CheckDef) => void;
}) {
  const w = useWeight();
  const t = data?.totals, prev = data?.prev;
  const c = data?.checks;
  const counts: Record<string, number | null> = { fallback: c?.fallback ?? null, nocons: c?.nocons ?? null, negpack: c?.negpack ?? null, high: c?.high ?? null };
  const subs: Record<string, string> = {
    fallback: `Handled · ${share(c?.fallback ?? 0, t?.orders ?? 0).toFixed(1)}% of orders`,
    nocons: "Review · IT SAP",
    negpack: "Review",
    high: `Review · Factory · ${share(w.m(c?.highLossKg, c?.highLossIdr) ?? 0, w.m(t?.lossKg, t?.lossIdr) ?? 0).toFixed(1)}% of loss${w.isIdr ? " value" : ""}`,
  };

  const ai = useYieldAI("upstream", data, null, loading);

  return (
    <div className="flex flex-col gap-4">
      <YieldAISummary text={ai.insight?.summary ?? null} loading={ai.loading} onRefresh={ai.refresh} />
      <div className="grid grid-cols-2 gap-3">
        <LossWeightCard insightId={YIELD_CARD_IDS.upstream.total}
          label="Total bulk loss" valueKg={t?.lossKg} prevKg={prev?.lossKg} valueIdr={t?.lossIdr} prevIdr={prev?.lossIdr} loading={loading}
          sparkKg={data?.spark.lossKg} sparkIdr={data?.spark.lossIdr}
          info={"Bulk lost in processing (SFG orders), made of:\n• Loading unloading = consumption − delivered\n• Production reject (QC, on the PO)\n• Adhoc reject (QC, adhoc inspection)"}
          footerRight={data ? `Production reject ${w.loss(data.reasons.prodReject ?? 0, data.reasonsIdr?.prodReject)} · adhoc reject ${w.loss(data.reasons.adhocReject ?? 0, data.reasonsIdr?.adhocReject)}` : undefined}
        />
        <LossRateCard insightId={YIELD_CARD_IDS.upstream.rate}
          label="Loss rate" loading={loading} totals={t} prev={prev} spark={data?.spark} footerRight={w.isIdr ? "Loss value ÷ consumption value" : "Loss ÷ consumption"}
          info={"Processing loss rate:\n• Σ bulk loss ÷ Σ consumption of the SFG orders finished in the period\n• Never an average of order rates\n• Target ≤ 3%"}
        />
      </div>
      <div className="grid grid-cols-5 gap-3">
        <FigureCard label="Consumption" value={w.lossCard(t?.inKg ?? 0, t?.inIdr).value} unit={w.lossCard(t?.inKg ?? 0, t?.inIdr).unit}
          cur={w.m(t?.inKg, t?.inIdr)} prev={w.m(prev?.inKg, prev?.inIdr)} loading={loading} footer={w.isIdr ? "Consumption × bulk price" : "After fallback"} />
        <FigureCard label="Delivered" value={w.lossCard(t?.deliveredKg ?? 0, t?.deliveredIdr).value} unit={w.lossCard(t?.deliveredKg ?? 0, t?.deliveredIdr).unit}
          cur={w.m(t?.deliveredKg, t?.deliveredIdr)} prev={w.m(prev?.deliveredKg, prev?.deliveredIdr)} loading={loading} footer="Goods receipt of bulk" />
        <FigureCard label="Ready for packing" value={w.lossCard(t?.packKg ?? 0, t?.packIdr).value} unit={w.lossCard(t?.packKg ?? 0, t?.packIdr).unit}
          cur={w.m(t?.packKg, t?.packIdr)} prev={w.m(prev?.packKg, prev?.packIdr)} loading={loading} footer="Delivered − samples − rejects" />
        <FigureCard label="SFG orders" value={fmtInt(t?.orders ?? 0)} cur={t?.orders} prev={prev?.orders} loading={loading} footer="Finished, not deleted" />
        <FigureCard label="SFG materials" value={fmtInt(t?.materials ?? 0)} cur={t?.materials} prev={prev?.materials} loading={loading} footer="Unique bulk material numbers" />
      </div>

      <YieldAIRisks insight={ai.insight} loading={ai.loading} onRefresh={ai.refresh} />

      <WhereBulkGoesCard
        title="Where the bulk goes" hint="Consumption = 100% · hover a loss part for its definition · click it to list its orders"
        sections={data ? [upstreamSection(data, `Upstream · processing · ${w.loss(data.totals.inKg, data.totals.inIdr)} consumed`)] : []}
        loading={loading} pick={pick} onPick={onPick}
      />

      <YieldTrendChart
        series={[{ id: "up", label: "Upstream", barColor: STAGE_BAR_COLORS.upstream, lineColor: STAGE_COLORS.upstream, points: data?.trend ?? [] }]}
        grain={grain} onGrain={onGrain} loading={loading} pick={pick} onPick={onPick}
      />

      <LossParetoCard stage="upstream" filters={filters} dims={dims} pick={pick} onPick={onPick} />

      <div className="grid grid-cols-2 gap-4">
        <PlantRateCard
          loading={loading} pick={pick} onPick={onPick}
          series={[{ id: "up", label: "Upstream", color: STAGE_COLORS.upstream, rows: data?.plants ?? [], total: { inKg: t?.inKg ?? 0, lossKg: t?.lossKg ?? 0, lossIdr: t?.lossIdr ?? 0, inIdr: t?.inIdr ?? 0 } }]}
        />
        <SourceMixCard sources={data?.sources ?? null} loading={loading} pick={pick} onPick={onPick} />
      </div>

      <YieldCard title="Orders needing a second look" hint="Hover ⓘ for the rule · View POs for the list" loading={loading}>
        <CheckCards onView={(i) => onView(i.def)} items={CHECKS.upstream.map((def) => ({ def, count: counts[def.key], sub: subs[def.key] }))} />
      </YieldCard>

      <YieldCard title="Order list" hint="One row per SFG PO · all orders in the filters · sorted by loss (kg), largest first" loading={ordersLoading}>
        <OrderTable stage="upstream" data={orders} loading={ordersLoading} query={query} onQuery={onQuery} csvUrl={csvUrl} />
      </YieldCard>
    </div>
  );
}
