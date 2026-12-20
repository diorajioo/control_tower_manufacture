"use client";

import { withBase } from "@/lib/basePath";
import { useState, useEffect, useMemo } from "react";
import { LeadTimePlantTable } from "@/components/lead-time/LeadTimePlantTable";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { PROCESS_GROUPS } from "@/lib/lead-time/leadTimeStages";
import { LeadTimeHistogram } from "@/components/lead-time/LeadTimeHistogram";
import { TacticalParetoChart } from "@/components/lead-time/TacticalParetoChart";
import { DonutCard, type DonutSegment, SectionHeading, SkeletonCard, TKpiCard } from "@/components/tactical/TacticalCards";
import { Spinner, refetchStyle } from "@/components/ui/Loading";
import { type LtMeasure, type LtUnit, type TacticalFilters, type TacticalViewProps, fmtLt, ltFactor } from "@/components/tactical/types";

// ── Sections ──────────────────────────────────────────────────────────────────

function momDelta(monthly: number[] | undefined): { abs: number | null; trend: number | null } {
  if (!monthly || monthly.length < 2) return { abs: null, trend: null };
  const cur = monthly[monthly.length - 1];
  const prev = monthly[monthly.length - 2];
  const abs = Number((cur - prev).toFixed(2));
  const trend = prev !== 0 ? Number(((cur - prev) / prev * 100).toFixed(1)) : null;
  return { abs, trend };
}

// Fixed palette for the Group Process donut. Largest = Paragon Blue, remaining = varied hues.
const GROUP_PROCESS_PALETTE = [
  "#1E4076", "#4A6BA3", "#7A94C4", "#2d9a66", "#b45309",
  "#8b5cf6", "#ec4899", "#64748b",
];

interface LtAnalysis {
  gross: { avg: number | null; trend: number | null; poCount: number; prevAvg?: number | null };
  nett: { avg: number | null; trend: number | null; poCount: number; prevAvg?: number | null };
  weekly: { week: string; gross: number | null; nett: number | null }[];
  composition: { va: number; nnva: number; unva: number; wip: number };
  activities: { stage: string; activity: string; gross: number; nett: number }[];
}

/** /api/lead-time/analysis for the Tactical Lead Time section (Header filters + PO Created / Released + Gross / Nett). */
function useLtAnalysis(filters: TacticalFilters, scope: "created" | "released", metric: LtMeasure) {
  const [data, setData] = useState<LtAnalysis | null>(null);
  const [loading, setLoading] = useState(true);
  const params = new URLSearchParams({ plant: filters.plant, startDate: filters.startDate, endDate: filters.endDate, scope, metric });
  if (filters.period) params.set("period", filters.period);
  const url = withBase(`/api/lead-time/analysis?${params}`);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled) setData(d && !d.error ? d : null); })
      .catch(() => { if (!cancelled) setData(null); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [url]);
  return { data, loading };
}

export function LeadTimeSection({ kpi, loading, plantLT, stageStd, stageLoading, ltBasis, onLtBasisChange, tacticalFilters }: TacticalViewProps) {
  // Toggles next to the title — they apply to this section only (unit everywhere, gross/nett on the card and histogram)
  const [unit, setUnit] = useState<LtUnit>("days");
  const [measure, setMeasure] = useState<LtMeasure>("gross");
  const [selectedPlant, setSelectedPlant] = useState<string | null>(null);
  // Reset plant selection when global filters change
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const filtersKey = `${tacticalFilters.plant}|${tacticalFilters.startDate}|${tacticalFilters.endDate}`;
  useEffect(() => { setSelectedPlant(null); }, [filtersKey]);
  const plantFilters = { ...tacticalFilters, plant: selectedPlant ?? tacticalFilters.plant };
  const f = ltFactor(unit);
  const sfx = unit === "hours" ? "h" : "d";

  // Card trend / sparkline / PO count and both donuts follow PO Created / Released and Gross / Nett
  // (/api/lead-time/analysis, same data as the Lead Time page); the KPI snapshot is PO Created only.
  // A clicked plant row (plant table) narrows the card and donuts too, like the histogram and Pareto (2026-12-18)
  const { data: analysis, loading: analysisLoading } = useLtAnalysis(plantFilters, ltBasis, measure);
  // Toggle / filter refetch: cards and donuts keep the old values at 45% until the new ones land
  const cardsRefetching = !loading && (analysisLoading || !!stageLoading);

  const comp = analysis?.composition;
  const c = comp ? { vaDays: comp.va, nnvaDays: comp.nnva, unvaDays: comp.unva } : kpi?.leadTime.composition;
  // Network values from plantLT (getLeadTimeByPlant, per PO, gross follows ltBasis); nett does not depend on the basis
  const networkRow = plantLT?.plants.find((p) => p.plant === null);
  const shownRow = (selectedPlant && plantLT?.plants.find((p) => p.plant === selectedPlant)) || networkRow;
  const gross = shownRow?.gross ?? kpi?.leadTime.grossDays;
  const nett = shownRow?.nett ?? kpi?.leadTime.nettDays;
  const maxGross = kpi?.leadTime.maxGrossDays ?? 0;
  const poCount = analysis?.gross.poCount ?? kpi?.leadTime.poCount ?? 0;
  // PO & approval = gross share of the PO stage (PO Created only — it is ~0 from PO Released)
  const avgPoStage = analysis
    ? (ltBasis === "created" ? analysis.activities.filter((x) => x.stage === "PO").reduce((t, x) => t + x.gross, 0) : 0)
    : kpi?.leadTime.avgPoStageDays ?? 0;
  const poStagePct = gross && gross > 0 ? (avgPoStage / gross) * 100 : 0;
  // Group Process donut: the ltSplitSql split per group (adds up to the card's gross / nett); PO left out for PO Released
  const groupProcess = analysis
    ? analysis.activities
        .filter((x) => !(ltBasis === "released" && x.stage === "PO"))
        .map((x) => ({ activity: x.stage, avgDays: measure === "nett" ? x.nett : x.gross }))
    : kpi?.leadTime.groupProcess ?? [];

  const vanaSegments: DonutSegment[] = c ? [
    { color: "#067647", label: "VA",   sub: "Value Added",                 value: c.vaDays * f },
    { color: "#f59e0b", label: "NNVA", sub: "Necessary Non-Value Added",   value: c.nnvaDays * f },
    { color: "#d92d20", label: "UNVA", sub: "Unnecessary Non-Value Added", value: c.unvaDays * f },
  ] : [];
  const vanaTotal = vanaSegments.reduce((s, seg) => s + seg.value, 0);
  const vaPct = vanaTotal > 0 && c ? (c.vaDays   / vanaTotal) * 100 : 0;
  const nnPct = vanaTotal > 0 && c ? (c.nnvaDays / vanaTotal) * 100 : 0;
  const unPct = vanaTotal > 0 && c ? (c.unvaDays / vanaTotal) * 100 : 0;

  const groupByProcess = useMemo(() => {
    return PROCESS_GROUPS
      .map((grp) => {
        const matched = groupProcess.filter((g) => (grp.stages as readonly string[]).includes(g.activity));
        const avgDays = matched.reduce((s, r) => s + r.avgDays, 0);
        return { label: grp.label, avgDays, color: "" };
      })
      .filter((g) => g.avgDays > 0)
      .sort((a, b) => b.avgDays - a.avgDays);
  }, [groupProcess]);

  const groupSegments: DonutSegment[] = groupByProcess.map((g, i) => ({
    color: GROUP_PROCESS_PALETTE[i] ?? "#98a2b3",
    label: g.label,
    value: g.avgDays * f,
  }));
  const groupTotal = groupSegments.reduce((s, seg) => s + seg.value, 0);
  const groupLargest = groupSegments[0];
  const groupLargestPct = groupLargest && groupTotal > 0 ? (groupLargest.value / groupTotal) * 100 : 0;

  const nnvaFooter = c
    ? `Largest NNVA: ${nnPct.toFixed(0)}%; UNVA ${unPct.toFixed(0)}%, VA ${vaPct.toFixed(0)}%`
    : "";
  const groupFooter = groupLargest
    ? `${groupLargest.label} largest: ${groupLargest.value.toFixed(unit === "hours" ? 1 : 2)} ${unit} (${groupLargestPct.toFixed(0)}%)`
    : "";

  return (
    <div className="flex flex-col gap-4">
      <SectionHeading
        title="Lead Time"
        right={<>
          {cardsRefetching && <Spinner />}
          <SegmentedToggle<"created" | "released">
            ariaLabel="Lead time start"
            options={[{ key: "created", label: "PO Created" }, { key: "released", label: "PO Released" }]}
            value={ltBasis}
            onChange={onLtBasisChange}
          />
          <SegmentedToggle<LtUnit>
            ariaLabel="Lead time unit"
            options={[{ key: "days", label: "Days" }, { key: "hours", label: "Hours" }]}
            value={unit}
            onChange={setUnit}
          />
          <SegmentedToggle<LtMeasure>
            ariaLabel="Gross or nett lead time"
            options={[{ key: "gross", label: "Gross" }, { key: "nett", label: "Nett" }]}
            value={measure}
            onChange={setMeasure}
          />
        </>}
      />

      <div className="grid grid-cols-3 gap-3" style={refetchStyle(cardsRefetching)}>
        {loading ? (
          Array.from({ length: 3 }).map((_, i) => <SkeletonCard key={i} />)
        ) : (
          <>
            {measure === "gross" ? (
              <TKpiCard
                label="Lead Time"
                value={gross != null ? fmtLt(gross, unit) : null}
                unit={unit}
                ltUnit={unit}
                trend={analysis ? analysis.gross.trend : kpi?.leadTime.grossTrend ?? null}
                inverse
                sparkline={(analysis ? analysis.weekly.map((w) => w.gross).filter((v): v is number => v != null) : kpi?.leadTime.sparkline)?.map((v) => v * f)}
                sparkUnit="weeks"
                ltDays={gross ?? undefined}
                footerLeft={`End-to-end gross · ${ltBasis === "released" ? "PO Released" : "PO Created"} → Receive NDC`}
                noData={!kpi}
                // Gauge follows the PO Created / Released toggle (network row of /api/lead-time/stages); KPI snapshot is Released-only
                gaugeCounts={networkRow?.gauge ?? (kpi && poCount > 0 ? { onTime: kpi.leadTime.onTimeCount ?? 0, atRisk: kpi.leadTime.atRiskCount ?? 0, late: kpi.leadTime.lateCount ?? 0 } : null)}
                gaugePoCount={poCount}
                gaugePoStageLabel={avgPoStage > 0
                  ? `PO & approval ${fmtLt(avgPoStage, unit)} ${unit} · ${poStagePct.toFixed(0)}% of gross`
                  : undefined}
              />
            ) : (
              <TKpiCard
                label="Lead Time"
                value={nett != null ? fmtLt(nett, unit) : null}
                unit={unit}
                ltUnit={unit}
                trend={analysis ? analysis.nett.trend : kpi?.leadTime.nettTrend ?? null}
                deltaAbsValue={analysis?.nett.avg != null && analysis.nett.prevAvg != null
                  ? +((analysis.nett.avg - analysis.nett.prevAvg) * f).toFixed(2)
                  : undefined}
                deltaUnit={unit}
                inverse
                sparkline={analysis?.weekly.map((w) => w.nett).filter((v): v is number => v != null).map((v) => v * f)}
                sparkUnit="weeks"
                footerLeft="End-to-end nett · time in active production activities"
                noData={!kpi}
                gaugeCounts={networkRow?.gauge ?? (kpi && poCount > 0 ? { onTime: kpi.leadTime.onTimeCount ?? 0, atRisk: kpi.leadTime.atRiskCount ?? 0, late: kpi.leadTime.lateCount ?? 0 } : null)}
                gaugePoCount={poCount}
                gaugePoStageLabel={avgPoStage > 0
                  ? `PO & approval ${fmtLt(avgPoStage, unit)} ${unit} · excl. from nett`
                  : undefined}
              />
            )}
            <DonutCard
              title="VA · NNVA · UNVA"
              segments={vanaSegments}
              footer={nnvaFooter}
              loading={!kpi}
              unitSuffix={sfx}
            />
            <DonutCard
              title="Group Process"
              segments={groupSegments}
              footer={groupFooter}
              loading={!kpi}
              unitSuffix={sfx}
            />
          </>
        )}
      </div>

      <LeadTimeHistogram filters={plantFilters} basis={ltBasis} metric={measure} unit={unit} />

      <TacticalParetoChart filters={plantFilters} stageStd={stageStd} stageLoading={stageLoading} unit={unit} scope={ltBasis} metric={measure} />

      {/* The table is its own card (ChartCard) with the Group Process / Process toggle */}
      {selectedPlant && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11.5, color: "#1E4076", fontWeight: 600, fontFamily: "Lato, sans-serif" }}>
          <span>Filtered by plant: {selectedPlant}</span>
          <button onClick={() => setSelectedPlant(null)} style={{ color: "#98a2b3", background: "none", border: "none", cursor: "pointer", lineHeight: 1, fontSize: 14 }} aria-label="Clear plant filter">×</button>
        </div>
      )}
      <LeadTimePlantTable
        data={plantLT?.plants ?? null}
        activities={plantLT?.activities ?? []}
        targetDays={plantLT?.targetDays ?? 13}
        loading={stageLoading}
        basis={ltBasis}
        metric={measure}
        unit={unit}
        selectedPlant={selectedPlant}
        onRowClick={(p) => setSelectedPlant(p)}
      />
    </div>
  );
}
