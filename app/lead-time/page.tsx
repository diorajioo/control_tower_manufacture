"use client";

// Lead Time page (rebuilt 2026-10-13).
//   Global filters (Header) · Lead Time filters (Scope · Basis · Unit · No. PO · Activity · Line category · Line ·
//   SKU group · SKU · Variant) · tabs:
//     Analysis — Lead Time card, composition, Group process and process sunburst, lead time trend
//     Pareto   — Pareto lead time (Group Process / Process, Par / Seq) + lead time breakdown per plant
//     Ranking  — Top 10 SKU by lead time + lead time vs PO count scatter
// Every figure is real data; the dimension filters select whole POs (lib/lead-time/leadTimeFilters.ts).

import { withBase } from "@/lib/basePath";
import { prodToday, prodYearStart } from "@/lib/kpi/productionDay";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header, withFreshPresetDates } from "@/components/layout/Header";
import { FloatingChat } from "@/components/chat/FloatingChat";
import { KpiHighlightTarget } from "@/components/kpi-cards/KpiHighlight";
import { LeadTimeSkuScatter, type LeadTimeChartData } from "@/components/lead-time/LeadTimeCharts";
import { LeadTimeTopSkuChart } from "@/components/lead-time/LeadTimeTopSkuChart";
import { LeadTimePlantTable, type PlantBreakdown, type PlantActivity } from "@/components/lead-time/LeadTimePlantTable";
import type { StageStdPoint } from "@/components/lead-time/LeadTimeStageStdChart";
import { TacticalParetoChart } from "@/components/lead-time/TacticalParetoChart";
import { LeadTimeFilterCard, type LtBasis, type LtScope, type LtUnit } from "@/components/lead-time/LeadTimeFilterCard";
import { StickyFilterBar } from "@/components/ui/StickyFilterBar";
import { LeadTimeBoxPlot } from "@/components/lead-time/LeadTimeBoxPlot";
import { LeadTimeSummaryCard, LeadTimeCompositionCard, type LtStats } from "@/components/lead-time/LeadTimeSummaryCards";
import { ProcessSunburst, type ActivityTime } from "@/components/lead-time/ProcessSunburst";
import { LeadTimeHistogram } from "@/components/lead-time/LeadTimeHistogram";
import { LeadTimePoTable, type PoListResponse } from "@/components/lead-time/LeadTimePoTable";
import { LeadTimeLineSection } from "@/components/lead-time/LeadTimeLineSection";
import { LeadTimeScorecardBar } from "@/components/lead-time/LeadTimeScorecardBar";
import { dimsKey, dimsToParams, type LtDims } from "@/lib/lead-time/leadTimeFilters";
import { PROCESS_GROUPS } from "@/lib/lead-time/leadTimeStages";
import { LEAD_TIME_TARGET_DAYS } from "@/lib/lead-time/leadTimeDefinition";
import { trackFilterApplied, trackTabSwitched } from "@/lib/analytics/events";
import { cn } from "@/lib/ui/utils";
import { useT, type TranslationKey } from "@/lib/ui/i18n";
import { PageAISummary } from "@/components/overview/PageAISummary";
import { ltInsightLines } from "@/lib/lead-time/ltInsight";

type BaseFilters = { plant: string; startDate: string; endDate: string; period: string };

// Matches Header's initial state (All Plant · YTD) so the page always reflects what the filter row shows.
const DEFAULT_FILTERS: BaseFilters = {
  plant:     "All Plant",
  startDate: prodYearStart(),
  endDate:   prodToday(),
  period:    "YTD",
};

const TABS: { id: "analysis" | "pareto" | "ranking"; labelKey: TranslationKey }[] = [
  { id: "analysis", labelKey: "tab_analysis" },
  { id: "pareto",   labelKey: "tab_pareto" },
  { id: "ranking",  labelKey: "tab_ranking" },
];
type TabId = (typeof TABS)[number]["id"];

interface Analysis {
  targetDays: number;
  gross: LtStats; nett: LtStats;
  weekly: { week: string; gross: number | null; nett: number | null }[];
  composition: { va: number; nnva: number; unva: number; wip: number };
  activities: ActivityTime[];
  boxPlot?: { stage: string; poCount: number; min: number; p25: number; median: number; mean: number; p75: number; p90: number; max: number }[];
}

/** GET helper: base filters + dims (+ extra), cancelled when inputs change. */
function useFetch<T>(path: string | null, base: BaseFilters, dims: LtDims, extra: Record<string, string>, refreshKey: number) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const key = `${path}|${JSON.stringify(base)}|${dimsKey(dims)}|${JSON.stringify(extra)}|${refreshKey}`;
  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    setLoading(true);
    const params = dimsToParams(dims, new URLSearchParams({ ...base, ...extra }));
    fetch(withBase(`${path}?${params}`))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled) setData(d && !d.error ? d : null); })
      .catch(() => { if (!cancelled) setData(null); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { data, loading };
}

export default function LeadTimePage() {
  const { t: tr } = useT();
  const { status } = useSession();
  const router = useRouter();
  const [lastUpdated, setLastUpdated] = useState<Date>();
  // Same saved Header filters as the Overview (`ct-filters`), so the page opens on the range the user just applied
  const [filters, setFilters] = useState<BaseFilters>(() => {
    try {
      const stored = typeof window === "undefined" ? null : localStorage.getItem("ct-filters");
      if (!stored) return DEFAULT_FILTERS;
      const s = JSON.parse(stored) as Partial<BaseFilters>;
      return withFreshPresetDates({ plant: s.plant ?? DEFAULT_FILTERS.plant, startDate: s.startDate ?? DEFAULT_FILTERS.startDate, endDate: s.endDate ?? DEFAULT_FILTERS.endDate, period: s.period ?? DEFAULT_FILTERS.period });
    } catch { return DEFAULT_FILTERS; }
  });
  const [plants, setPlants] = useState<string[]>(["All Plant"]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [tab, setTab] = useState<TabId>("analysis");
  const [scope, setScope] = useState<LtScope>("created");
  const [basis, setBasis] = useState<LtBasis>("gross");
  const [unit, setUnit] = useState<LtUnit>("days");
  const [dims, setDims] = useState<LtDims>({});

  useEffect(() => {
    if (status !== "authenticated") return;
    fetch(withBase("/api/dashboard/plants"))
      .then((r) => r.json())
      .then((d) => { if (Array.isArray(d?.plants)) setPlants(d.plants); })
      .catch(() => { /* keep All Plant */ });
  }, [status]);
  useEffect(() => { if (status === "unauthenticated") router.replace("/login"); }, [status, router]);
  useEffect(() => { setLastUpdated(new Date()); }, []);

  const handleRefresh = useCallback(() => { setRefreshKey((n) => n + 1); setLastUpdated(new Date()); }, []);

  // Every visual follows Scope (gross start) and Basis (gross / nett) — CLAUDE.md → Filter contract
  const analysis = useFetch<Analysis>(tab === "analysis" ? "/api/lead-time/analysis" : null, filters, dims, { scope, metric: basis }, refreshKey);
  const charts   = useFetch<LeadTimeChartData>(tab === "ranking" ? "/api/lead-time/charts" : null, filters, dims, { scope, metric: basis }, refreshKey);
  const stages   = useFetch<{ plants: PlantBreakdown[]; targetDays: number; activities: PlantActivity[]; stages: StageStdPoint[] }>(
    tab === "pareto" || tab === "analysis" ? "/api/lead-time/stages" : null, filters, dims, { basis: scope }, refreshKey);

  // Flattened filters for components that build their own query string (trend Monthly, scatter, Pareto)
  const flat = useMemo(() => dimsToParams(dims, new URLSearchParams(filters)), [filters, dims]);
  const flatRecord = useMemo(() => Object.fromEntries(flat.entries()), [flat]);
  const tacticalFilters = useMemo(() => ({ ...filters, lt: dims }), [filters, dims]);

  // Distribution per PO + PO table: a clicked histogram bin filters the table; any filter change clears it
  const poList = useFetch<PoListResponse>(tab === "analysis" ? "/api/lead-time/po-list" : null, filters, dims, { basis: scope, metric: basis }, refreshKey);
  const [poBin, setPoBin] = useState<number | null>(null);
  const poBinReset = `${JSON.stringify(filters)}|${dimsKey(dims)}|${scope}|${basis}|${refreshKey}`;
  useEffect(() => { setPoBin(null); }, [poBinReset]);

  // Plant row click → filter LeadTimeLineSection; clears when global filters change
  const [selectedPlant, setSelectedPlant] = useState<string | null>(null);
  useEffect(() => { setSelectedPlant(null); }, [poBinReset]);

  // AI Summary: fact lines computed from analysis data (analysis tab only); cache key includes scope
  const aiFilterKey = `${filters.plant}|${filters.startDate}|${filters.endDate}|${filters.period}|${scope}`;
  const aiLines = useMemo(() => analysis.data ? ltInsightLines(analysis.data) : [], [analysis.data]);

  if (status === "loading") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FA]">
        <div className="w-6 h-6 border-2 border-[#1E4076] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const a = analysis.data;
  const stats = a ? (basis === "gross" ? a.gross : a.nett) : null;
  // When exactly one activity is selected, pass it to components that accept a single-value filter;
  // with 0 or 2+ selections the ltWhere clause already restricts the data, so we show all bars.
  // Activity filter: the sunburst and Pareto show only the picked activities (any number — before 2026-12-18 only when
  // exactly one was picked); other visuals select whole POs that pass through them (ltWhere)
  const pickedActivities = dims.activity?.length ? dims.activity : undefined;
  // Largest group process on the current basis (same values as the sunburst; PO group left out for PO Released)
  const largestBlock = (() => {
    if (!a) return null;
    const groups = PROCESS_GROUPS.filter((g) => !(scope === "released" && g.id === "po")).map((g) => ({
      label: g.label,
      days: a.activities.filter((x) => (g.stages as readonly string[]).includes(x.stage)).reduce((t, x) => t + Math.max(0, basis === "gross" ? x.gross : x.nett), 0),
    }));
    const total = groups.reduce((t, g) => t + g.days, 0);
    const top = [...groups].sort((x, y) => y.days - x.days)[0];
    return top && total > 0 ? { ...top, share: (top.days / total) * 100 } : null;
  })();

  return (
    <div className="flex h-screen overflow-hidden bg-[#F7F8FA]">
      <Sidebar />

      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <Header
          plants={plants}
          initialFilters={filters}
          onFilterChange={({ plant, startDate, endDate, period }) => {
            setFilters({ plant, startDate, endDate, period: period ?? "" });
            try {
              const prev = JSON.parse(localStorage.getItem("ct-filters") ?? "{}");
              localStorage.setItem("ct-filters", JSON.stringify({ ...prev, plant, startDate, endDate, period: period ?? "" }));
            } catch { /* ignore */ }
            setLastUpdated(new Date());
            trackFilterApplied("lead_time", "apply", { period: period ?? "", plant: Array.isArray(plant) ? plant.join(",") : (plant ?? "All") });
          }}
          views={[]}
          activeView=""
          onViewChange={() => {}}
          onRefresh={handleRefresh}
          isLoading={false}
          lastUpdated={lastUpdated}
          alertCount={0}
          alerts={[]}
          onMonitorMode={() => router.push(`/monitor?page=lead-time&plant=${encodeURIComponent(filters.plant)}&period=${encodeURIComponent(filters.period)}&startDate=${filters.startDate}&endDate=${filters.endDate}`)}
          pageTitle="Lead Time"
        />

        <main className="flex-1 overflow-y-auto min-h-0 px-5 py-4 flex flex-col gap-3.5">
          <StickyFilterBar>
            <LeadTimeFilterCard
              base={filters}
              scope={scope} onScope={(v) => { setScope(v); trackFilterApplied("lead_time", "apply", { lt_basis: v }); }}
              basis={basis} onBasis={setBasis}
              unit={unit} onUnit={setUnit}
              dims={dims} onDims={setDims}
            />
          </StickyFilterBar>

          <PageAISummary
            pageId="leadtime"
            lines={aiLines}
            filterKey={aiFilterKey}
            ready={!analysis.loading && !!analysis.data}
            dataLoading={analysis.loading}
          />

          {/* Tabs — same minimal style as the Overview Tactical tab bar */}
          <div className="border-b border-slate-200 flex items-center gap-5" role="tablist">
            {TABS.map((tabDef) => (
              <button key={tabDef.id} role="tab" aria-selected={tab === tabDef.id} onClick={() => { setTab(tabDef.id); trackTabSwitched({ report: "lead_time", tab: tabDef.id }); }}
                className={cn("relative py-2 text-[12px] transition-colors focus:outline-none focus-visible:text-[#1E4076]",
                  tab === tabDef.id ? "text-slate-900 font-semibold" : "text-slate-500 hover:text-slate-800")}>
                {tr(tabDef.labelKey)}
                {tab === tabDef.id && <span className="absolute -bottom-px left-0 right-0 h-[2px] bg-[#1E4076] rounded-full" />}
              </button>
            ))}
          </div>

          {tab === "analysis" && (
            <>
              <div className="grid grid-cols-12 gap-3.5">
                <div className="col-span-5 flex flex-col gap-3.5">
                  <KpiHighlightTarget id="leadtime">
                    <LeadTimeSummaryCard
                      stats={stats}
                      weekly={(a?.weekly ?? []).map((w) => (basis === "gross" ? w.gross : w.nett)).filter((v): v is number => v != null)}
                      basis={basis} scope={scope} unit={unit}
                      targetDays={a?.targetDays ?? LEAD_TIME_TARGET_DAYS}
                      loading={analysis.loading}
                      poStageDays={a ? a.activities.filter((x) => x.stage === "PO").reduce((t, x) => t + x.gross, 0) : null}
                      largest={largestBlock}
                    />
                  </KpiHighlightTarget>
                  <KpiHighlightTarget id="composition">
                    <LeadTimeCompositionCard comp={a?.composition ?? null} unit={unit} loading={analysis.loading} />
                  </KpiHighlightTarget>
                </div>
                <div className="col-span-7 flex flex-col gap-3.5">
                  <LeadTimeScorecardBar stats={stats} unit={unit} loading={analysis.loading} />
                  <ProcessSunburst activities={a?.activities ?? []} basis={basis} scope={scope} unit={unit}
                    onlyActivities={pickedActivities} loading={analysis.loading} />
                </div>
              </div>
              <TacticalParetoChart
                showExtendedFilters
                filters={tacticalFilters}
                stageStd={[]}
                stageLoading={false}
                unit={unit}
                onlyActivities={pickedActivities}
                detailHref={null}
                scope={scope}
                metric={basis}
                refreshKey={refreshKey}
              />
              <LeadTimeBoxPlot data={a?.boxPlot ?? null} loading={analysis.loading} unit={unit} />
              <LeadTimeHistogram filters={tacticalFilters} basis={scope} metric={basis} unit={unit} detailHref={null} refreshKey={refreshKey}
                selectedBin={poBin} onBinClick={(b) => setPoBin((cur) => (cur === b ? null : b))} />
              <LeadTimePoTable data={poList.data} loading={poList.loading} unit={unit} metric={basis}
                bin={poBin} onClearBin={() => setPoBin(null)} />
              {/* Bottom: lead time per plant (same table as the Pareto tab), then per line + SKU per line */}
              <LeadTimePlantTable
                data={stages.data?.plants ?? null}
                activities={stages.data?.activities ?? []}
                targetDays={stages.data?.targetDays ?? LEAD_TIME_TARGET_DAYS}
                loading={stages.loading}
                basis={scope}
                metric={basis}
                unit={unit}
                selectedPlant={selectedPlant}
                onRowClick={(p) => setSelectedPlant(p)}
              />
              {selectedPlant && (
                <div className="flex items-center gap-2 text-[11.5px] text-[#1E4076] font-semibold">
                  <span>Filtered by plant: {selectedPlant}</span>
                  <button onClick={() => setSelectedPlant(null)} className="text-slate-400 hover:text-slate-700 leading-none" aria-label="Clear plant filter">×</button>
                </div>
              )}
              <LeadTimeLineSection
                filters={{ ...tacticalFilters, plant: selectedPlant ?? tacticalFilters.plant }}
                unit={unit}
                scope={scope}
                metric={basis}
                refreshKey={refreshKey}
              />
            </>
          )}

          {tab === "pareto" && (
            <>
              <TacticalParetoChart filters={tacticalFilters} stageStd={stages.data?.stages ?? []} stageLoading={stages.loading}
                unit={unit} onlyActivities={pickedActivities} detailHref={null} scope={scope} metric={basis} refreshKey={refreshKey} />
              <LeadTimePlantTable
                data={stages.data?.plants ?? null}
                activities={stages.data?.activities ?? []}
                targetDays={stages.data?.targetDays ?? LEAD_TIME_TARGET_DAYS}
                loading={stages.loading}
                basis={scope}
                metric={basis}
                unit={unit}
              />
            </>
          )}

          {tab === "ranking" && (
            <div className="flex flex-col gap-3.5">
              <LeadTimeTopSkuChart data={charts.data} loading={charts.loading} unit={unit} />
              <LeadTimeSkuScatter filters={{ ...tacticalFilters, scope, metric: basis, unit, refreshKey }} />
            </div>
          )}
        </main>
      </div>

      <FloatingChat />
    </div>
  );
}
