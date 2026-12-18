"use client";

import { withBase } from "@/lib/basePath";
import { prodToday, prodYearStart } from "@/lib/kpi/productionDay";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header } from "@/components/layout/Header";
import { FloatingChat } from "@/components/chat/FloatingChat";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { trackFilterApplied, trackReportViewed } from "@/lib/analytics/events";
import { OutputFGCard, OutputCountCard } from "@/components/output/OutputCards";
import { TacticalOutputTrendChart } from "@/components/output/OutputTrendChart";
import { TopLineByOutputTable } from "@/components/output/TopLineByOutputTable";
import { useOutputStats } from "@/components/output/useOutputStats";
import { type TacticalFilters } from "@/components/tactical/types";
import { OutputMixRow } from "@/components/output/OutputMixRow";
import { togglePick, type OutputPick } from "@/components/output/outputPick";
import { OutputParetoChart } from "@/components/output/OutputParetoChart";
import { OutputPlantBar } from "@/components/output/OutputPlantBar";
import { OutputPoTable } from "@/components/output/OutputPoTable";
import { OutputFilterCard } from "@/components/output/OutputFilterCard";
import { type OutputDims } from "@/lib/output/outputDims";

type BaseFilters = { plant: string; startDate: string; endDate: string; period: string };

const DEFAULT_FILTERS: BaseFilters = {
  plant:     "All Plant",
  startDate: prodYearStart(),
  endDate:   prodToday(),
  period:    "YTD",
};

// ── Main page ─────────────────────────────────────────────────────────────────

export default function OutputPage() {
  const { status } = useSession();
  const router = useRouter();
  const [lastUpdated, setLastUpdated] = useState<Date>();
  const [filters, setFilters] = useState<BaseFilters>(() => {
    try {
      const stored = typeof window === "undefined" ? null : localStorage.getItem("ct-filters");
      if (!stored) return DEFAULT_FILTERS;
      const s = JSON.parse(stored) as Partial<BaseFilters>;
      return {
        plant:     s.plant     ?? DEFAULT_FILTERS.plant,
        startDate: s.startDate ?? DEFAULT_FILTERS.startDate,
        endDate:   s.endDate   ?? DEFAULT_FILTERS.endDate,
        period:    s.period    ?? DEFAULT_FILTERS.period,
      };
    } catch { return DEFAULT_FILTERS; }
  });
  const [plants, setPlants]   = useState<string[]>(["All Plant"]);
  const [metric, setMetric]   = useState<"fg" | "bulk">("fg");
  const [pick,   setPick]     = useState<OutputPick | null>(null);
  const [dims,   setDims]     = useState<OutputDims>({});
  const onPick = useCallback((p: OutputPick) => setPick((cur) => togglePick(cur, p)), []);

  // Clear pick and dims when header filters or metric change; Esc also clears pick
  useEffect(() => { setPick(null); setDims({}); }, [filters.plant, filters.startDate, filters.endDate, filters.period, metric]);
  useEffect(() => {
    if (!pick) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") setPick(null); };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [pick]);

  useEffect(() => { if (status === "unauthenticated") router.replace(withBase("/login")); }, [status, router]);
  useEffect(() => { setLastUpdated(new Date()); }, []);
  useEffect(() => {
    if (status !== "authenticated") return;
    fetch(withBase("/api/dashboard/plants"))
      .then((r) => r.json())
      .then((d) => { if (Array.isArray(d?.plants)) setPlants(d.plants); })
      .catch(() => {});
  }, [status]);
  useEffect(() => {
    if (status === "authenticated") trackReportViewed("output");
  }, [status]);

  // KPI summary cards: always fetch both FG and Bulk totals (not filtered by pick)
  const fgStats   = useOutputStats(filters, "fg",   null, []);
  const bulkStats = useOutputStats(filters, "bulk", null, []);
  // Per-plant bar: follows the FG/Bulk toggle + pick; the bar itself owns "plant" picks so it stays full
  const plantStats = useOutputStats(filters, metric, pick, "plant");
  const [plantYoy, setPlantYoy] = useState<"off" | "yoy">("off");
  const plantPrev = useOutputStats(filters, metric, pick, "plant", { priorYear: true, enabled: plantYoy === "yoy" });

  // Carry dims into tf so outputParams() propagates them to every Output chart fetch automatically
  const tf: TacticalFilters = { ...filters, out: dims };

  if (status === "loading") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FA]">
        <div className="w-6 h-6 border-2 border-[#1E4076] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const cardsLoading = (fgStats.loading && !fgStats.data) || (bulkStats.loading && !bulkStats.data);

  return (
    <div className="flex h-screen overflow-hidden bg-[#F7F8FA]">
      <Sidebar />

      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <Header
          plants={plants}
          initialFilters={filters}
          onFilterChange={({ plant, startDate, endDate, period }) => {
            const next = { plant, startDate, endDate, period: period ?? "" };
            setFilters(next);
            try {
              const prev = JSON.parse(localStorage.getItem("ct-filters") ?? "{}");
              localStorage.setItem("ct-filters", JSON.stringify({ ...prev, ...next }));
            } catch { /* ignore */ }
            setLastUpdated(new Date());
            trackFilterApplied("output", "apply", { period: period ?? "", plant: plant ?? "All" });
          }}
          views={[]}
          activeView=""
          onViewChange={() => {}}
          onRefresh={() => setLastUpdated(new Date())}
          isLoading={false}
          lastUpdated={lastUpdated}
          alertCount={0}
          alerts={[]}
          pageTitle="Output"
        />

        <main className="flex-1 overflow-y-auto min-h-0 px-5 py-4 flex flex-col gap-4">

          <OutputFilterCard
            base={filters}
            metric={metric}
            dims={dims}
            onDims={setDims}
          />

          {/* ── 4 KPI summary cards (always both FG and Bulk, no pick influence) ── */}
          <div className="grid grid-cols-4 gap-3">
            {cardsLoading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="rounded-lg border border-[#EBEBEB] bg-white h-[150px] animate-pulse" />
              ))
            ) : (
              <>
                <OutputFGCard
                  metric="fg"
                  qty={fgStats.data?.total ?? 0}
                  trend={fgStats.data?.trend ?? null}
                  theoretical={null}
                  noData={!fgStats.data}
                />
                <OutputFGCard
                  metric="bulk"
                  qty={bulkStats.data?.total ?? 0}
                  trend={bulkStats.data?.trend ?? null}
                  theoretical={bulkStats.data?.theoretical}
                  noData={!bulkStats.data}
                />
                <OutputCountCard
                  metric="fg"
                  skuCount={fgStats.data?.skuCount}
                  poCount={fgStats.data?.poCount}
                  noData={!fgStats.data}
                />
                <OutputCountCard
                  metric="bulk"
                  skuCount={bulkStats.data?.skuCount}
                  poCount={bulkStats.data?.poCount}
                  noData={!bulkStats.data}
                />
              </>
            )}
          </div>

          {/* ── FG / Bulk toggle + active pick chip ───────────────────────────── */}
          <div className="flex items-center gap-3 flex-wrap">
            <SegmentedToggle<"fg" | "bulk">
              ariaLabel="Output metric"
              options={[{ key: "fg", label: "Finished Goods" }, { key: "bulk", label: "Bulk" }]}
              value={metric}
              onChange={setMetric}
            />
            {pick && (
              <span
                className="inline-flex items-center gap-1.5 rounded-full border border-[#C3CEE3] bg-[#EEF4FB] pl-2.5 pr-1 py-0.5 text-[11px] text-[#16305C]"
                style={{ fontFamily: "Lato, sans-serif" }}
              >
                <span className="text-slate-500">Filtered by</span>
                <span className="font-bold max-w-[320px] truncate">{pick.label}</span>
                <button
                  type="button"
                  onClick={() => setPick(null)}
                  aria-label="Clear filter"
                  title="Clear filter"
                  className="rounded-full w-4 h-4 inline-flex items-center justify-center hover:bg-[#C3CEE3] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1E4076]"
                >
                  ×
                </button>
              </span>
            )}
          </div>

          {/* ── Trend chart · per-plant horizontal bar ────────────────────────── */}
          <div className="grid grid-cols-[3fr_2fr] gap-4">
            <TacticalOutputTrendChart filters={tf} metric={metric} pick={pick} onPick={onPick} />
            <OutputPlantBar
              data={plantStats.data?.byPlant ?? []}
              prev={plantYoy === "yoy" && !plantPrev.loading ? plantPrev.data?.byPlant ?? [] : null}
              yoy={plantYoy}
              onYoy={setPlantYoy}
              loading={(plantStats.loading && !plantStats.data) || (plantYoy === "yoy" && plantPrev.loading)}
              metric={metric}
              pick={pick}
              onPick={onPick}
            />
          </div>

          {/* ── Brand / variant treemap · top SKU table ───────────────────────── */}
          {/* -- Output Pareto by Line / SKU -- */}
          <OutputParetoChart filters={tf} metric={metric} pick={pick} onPick={onPick} />

          <OutputMixRow filters={tf} metric={metric} pick={pick} onPick={onPick} hideSku />

          {/* ── Output by line · Output by PO ─────────────────────────────────── */}
          <div className="grid grid-cols-2 gap-4 pb-4">
            <TopLineByOutputTable filters={tf} metric={metric} pick={pick} onPick={onPick} />
            <OutputPoTable filters={tf} metric={metric} pick={pick} />
          </div>

        </main>
      </div>

      <FloatingChat filters={filters} />
    </div>
  );
}

