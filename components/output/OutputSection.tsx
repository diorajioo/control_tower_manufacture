"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { togglePick, type OutputPick } from "@/components/output/outputPick";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { PLANT_COLORS } from "@/lib/ui/chartConfig";
import { useT } from "@/lib/ui/i18n";
import { OutputMixRow } from "@/components/output/OutputMixRow";
import { OutputCountCard, OutputFGCard, OutputPieCard } from "@/components/output/OutputCards";
import { TacticalOutputTrendChart } from "@/components/output/OutputTrendChart";
import { TopLineByOutputTable } from "@/components/output/TopLineByOutputTable";
import { useOutputStats } from "@/components/output/useOutputStats";
import { SectionHeading, SkeletonCard } from "@/components/tactical/TacticalCards";
import { Spinner, refetchStyle } from "@/components/ui/Loading";
import { type TacticalFilters, type TacticalViewProps } from "@/components/tactical/types";

export function OutputSection({ kpi, loading, tacticalFilters }: Pick<TacticalViewProps, "kpi" | "loading"> & { tacticalFilters: TacticalFilters }) {
  const { t } = useT();
  const [metric, setMetric] = useState<"fg" | "bulk">("fg");
  // Cross-filter inside Output (CLAUDE.md → Chart cross-filter): one pick, cleared by the same click, ✕ or Esc,
  // and reset when the header filters or FG / Bulk change.
  const [pick, setPick] = useState<OutputPick | null>(null);
  const onPick = useCallback((p: OutputPick) => setPick((cur) => togglePick(cur, p)), []);
  useEffect(() => { setPick(null); }, [tacticalFilters.plant, tacticalFilters.startDate, tacticalFilters.endDate, tacticalFilters.period, metric]);
  useEffect(() => {
    if (!pick) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setPick(null); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [pick]);

  // Mini cards + donut follow the header filters, FG / Bulk and the pick (/api/dashboard/output-stats).
  // The donut that owns the pick keeps all its slices (it highlights instead) — same rule as the other Output charts.
  // Plant = the plant of the row's form (lib/queries/ → OUTPUT_PLANT_SQL); no separate form donut (user 2026-11-02).
  const cards = useOutputStats(tacticalFilters, metric, pick, []);
  const plantStats = useOutputStats(tacticalFilters, metric, pick, "plant");
  // Refetch (toggle, pick, filters): old cards stay at 45%. Labels / units follow the metric of the data on screen,
  // so FG pcs never show under a Bulk label while Bulk loads.
  const statsLoading = cards.loading || plantStats.loading;
  const [shownMetric, setShownMetric] = useState(metric);
  useEffect(() => { if (!statsLoading) setShownMetric(metric); }, [statsLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  const plantSegs = useMemo(() => (plantStats.data?.byPlant ?? [])
    .filter((d) => d.qty > 0)
    .map((d, i) => ({ label: d.name, qty: d.qty, color: PLANT_COLORS[i % PLANT_COLORS.length] as string })), [plantStats.data]);

  return (
    <div className="flex flex-col gap-4">
      <SectionHeading
        title={t("card_output")}
        right={
          <>
            {statsLoading && !loading && <Spinner />}
            <SegmentedToggle<"fg" | "bulk">
              ariaLabel="Output metric"
              options={[{ key: "fg", label: "FG" }, { key: "bulk", label: "Bulk" }]}
              value={metric}
              onChange={setMetric}
            />
            {pick && (
              <span
                className="inline-flex items-center gap-1.5 rounded-full border border-[#C3CEE3] bg-[#EEF4FB] pl-2.5 pr-1 py-0.5 text-[11px] text-[#16305C]"
                style={{ fontFamily: "Lato, sans-serif" }}
              >
                <span className="text-slate-500">{t("output_pick_filtered")}</span>
                <span className="font-bold max-w-[320px] truncate">{pick.label}</span>
                <button
                  type="button"
                  onClick={() => setPick(null)}
                  aria-label={t("output_pick_clear")}
                  title={t("output_pick_clear")}
                  className="rounded-full w-4 h-4 inline-flex items-center justify-center hover:bg-[#C3CEE3] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1E4076]"
                >
                  ×
                </button>
              </span>
            )}
          </>
        }
      />

      <div className="grid grid-cols-3 gap-3" style={refetchStyle(!loading && statsLoading && !!cards.data)}>
        {loading || (cards.loading && !cards.data) ? (
          Array.from({ length: 3 }).map((_, i) => <SkeletonCard key={i} />)
        ) : (
          <>
            <OutputFGCard
              metric={shownMetric}
              qty={cards.data?.total ?? 0}
              trend={cards.data?.trend ?? null}
              theoretical={cards.data?.theoretical}
              noData={!cards.data}
            />
            <OutputCountCard
              metric={shownMetric}
              skuCount={cards.data?.skuCount}
              poCount={cards.data?.poCount}
              noData={!cards.data}
            />
            <OutputPieCard title={t("output_pie_plant")} pickLabel={t("output_pick_plant")} segments={plantSegs} noData={!plantStats.data} loading={plantStats.loading} unit={shownMetric === "bulk" ? "kg" : "pcs"} pickDim="plant" pick={pick} onPick={onPick} />
          </>
        )}
      </div>

      <div className="grid grid-cols-[3fr_2fr] gap-4">
        <TacticalOutputTrendChart filters={tacticalFilters} metric={metric} pick={pick} onPick={onPick} />
        <TopLineByOutputTable filters={tacticalFilters} metric={metric} pick={pick} onPick={onPick} />
      </div>

      <OutputMixRow filters={tacticalFilters} metric={metric} pick={pick} onPick={onPick} />
    </div>
  );
}
