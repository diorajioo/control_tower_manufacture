"use client";

import { withBase } from "@/lib/basePath";
import { Spinner, refetchStyle } from "@/components/ui/Loading";
import { prodToday, prodYearStart } from "@/lib/kpi/productionDay";
import { useMemo, useState, useEffect } from "react";
import { dimsKey, dimsToParams, type LtDims } from "@/lib/lead-time/leadTimeFilters";
import { ResponsiveScatterPlotCanvas } from "@nivo/scatterplot";
import { Info } from "lucide-react";
import { LINE_THEME, LineTooltip } from "@/components/charts/StandardLine";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { Fade } from "@/components/ui/Fade";

// ─────────────────────────────────────────────────────────────────────────────
// Lead Time page charts — data from /api/lead-time/charts (CT_MANUF_LEADTIME)
// The trend line chart lives in LeadTimeTrendChart.tsx (Standard Line Chart).
// ─────────────────────────────────────────────────────────────────────────────

export interface LeadTimeChartData {
  trend: {
    total: { week: string; days: number }[];
    positions: { week: string; position: string; days: number }[];
  };
  skus: { code: string; name: string; poCount: number; days: number }[];
  /** Per stage (POSITION) × activity × category, days per PO; WIP rows carry the stage they follow in `attached` */
  stages?: { stage: string; activity: string; activityId: number; attached: string; category: "VA" | "NNVA" | "UNVA"; days: number }[];
  /** Top 10 SKU (≥5 POs) by average gross lead time; p10 / p90 = percentiles of gross days per PO */
  topSkus?: { code: string; name: string; poCount: number; avg: number; p10: number; p90: number; va: number; nnva: number; unva: number }[];
}

// Scatter uses the standard line theme plus axis legends
const scatterTheme = {
  ...LINE_THEME,
  axis: {
    ...LINE_THEME.axis,
    legend: { text: { fill: "#9ca3af", fontSize: 11, fontFamily: "inherit" } },
  },
};

export function ChartCard({ title, subtitle, info, actions, fadeKey, loading = false, children }: {
  title: string; subtitle: string; info?: string; actions?: React.ReactNode;
  /** Data is (re)loading → spinner after the title (the caller dims old content with refetchStyle) */
  loading?: boolean;
  /** Content fades in when this changes (view toggle, unit, new data); default = every new content */
  fadeKey?: unknown;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-white rounded-lg p-3 border border-[#EBEBEB] hover:shadow-[0px_8px_16px_-6px_rgba(42,61,74,0.12)] transition-shadow duration-200 flex flex-col min-w-0 relative">
      {actions && <div className="absolute top-3 right-3 flex items-center gap-2">{actions}</div>}
      <div className="flex items-center gap-1.5">
        <h3 className="text-[11.5px] font-bold text-slate-500 uppercase tracking-[0.08em] leading-none">{title}</h3>
        {info && (
          <span className="group relative flex cursor-help" tabIndex={0} aria-label={info}>
            <Info size={13} className="text-slate-300 group-hover:text-slate-500 group-focus:text-slate-500 transition-colors" strokeWidth={1.75} />
            <span
              role="tooltip"
              className="pointer-events-none absolute left-1/2 top-full z-20 mt-2 w-64 -translate-x-1/2 rounded-lg border border-white/10 bg-[#2A3D4A]/[.82] backdrop-blur-sm px-3 py-2 text-[11px] font-normal leading-relaxed text-slate-100 opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus:opacity-100"
            >
              {info}
            </span>
          </span>
        )}
        {loading && <Spinner />}
      </div>
      <p className="text-[11px] text-slate-400 mt-1 mb-2">{subtitle}</p>
      <Fade depKey={fadeKey ?? children}>
        {children}
      </Fade>
    </div>
  );
}

export function EmptyState({ loading }: { loading: boolean }) {
  return (
    <div className="h-full flex items-center justify-center gap-2 text-[11px] text-slate-400">
      {loading ? <><Spinner />Loading data…</> : "No data for the selected filters"}
    </div>
  );
}

// ── 2. Lead time vs PO count scatter (self-fetching, dimension toggle) ────────

type ScatterDim = "brand" | "variant" | "su_group" | "sku";

interface ScatterFilters {
  plant?: string;
  startDate?: string;
  endDate?: string;
  period?: string;
  /** Lead Time page filters (lib/lead-time/leadTimeFilters.ts) */
  lt?: LtDims;
  /** Lead Time page Scope / Basis (gross starts at PO Created or Released; gross or nett average) */
  scope?: "created" | "released";
  metric?: "gross" | "nett";
  /** Lead Time page Unit (the API sends days) */
  unit?: "days" | "hours";
  refreshKey?: number;
}

interface ScatterPoint { label: string; poCount: number; days: number }

const DIM_OPTIONS: { value: ScatterDim; label: string }[] = [
  { value: "brand",    label: "Brand" },
  { value: "variant",  label: "Variant" },
  { value: "su_group", label: "SKU Group" },
  { value: "sku",      label: "SKU" },
];

function useScatterData(filters: ScatterFilters, dim: ScatterDim) {
  const [data, setData] = useState<ScatterPoint[] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({
      plant:     filters.plant     ?? "All Plant",
      startDate: filters.startDate ?? prodYearStart(),
      endDate:   filters.endDate   ?? prodToday(),
      dim,
    });
    if (filters.period) params.set("period", filters.period);
    params.set("scope", filters.scope ?? "created");
    params.set("metric", filters.metric ?? "gross");
    dimsToParams(filters.lt, params);

    fetch(withBase(`/api/lead-time/scatter?${params}`))
      .then((r) => r.json())
      .then((rows: ScatterPoint[]) => { if (!cancelled) { setData(Array.isArray(rows) ? rows : []); setLoading(false); } })
      .catch(() => { if (!cancelled) { setData([]); setLoading(false); } });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.plant, filters.startDate, filters.endDate, filters.period, filters.scope, filters.metric, filters.refreshKey, dim, dimsKey(filters.lt)]);

  return { data, loading };
}

export function LeadTimeSkuScatter({ filters }: { filters?: ScatterFilters }) {
  const [dim, setDim] = useState<ScatterDim>("sku");
  const { data, loading } = useScatterData(filters ?? {}, dim);

  // Refetch: useScatterData keeps the last loaded points until the new ones arrive; they stay on screen at 45%
  // (refetchStyle) with a spinner by the title — never a blank plot while loading.
  const displayed = data ?? [];

  const f = filters?.unit === "hours" ? 24 : 1;
  const u = filters?.unit === "hours" ? "hours" : "days";
  const points = useMemo(
    () => displayed.map((s) => ({ x: s.poCount, y: s.days * f, label: s.label })),
    [displayed, f],
  );

  const dimLabel = DIM_OPTIONS.find((o) => o.value === dim)?.label ?? "SKU";
  const info = dim === "sku"
    ? `Average ${filters?.metric === "nett" ? "nett" : "gross"} lead time vs PO count per SKU. SKUs with fewer than 100 completed POs in the selected period are shown. SKUs with 100+ POs are few outliers that would compress the rest of the chart.`
    : `Average ${filters?.metric === "nett" ? "nett" : "gross"} lead time vs PO count per ${dimLabel}.`;

  return (
    <div className="bg-white rounded-lg p-3 border border-[#EBEBEB] hover:shadow-[0px_8px_16px_-6px_rgba(42,61,74,0.12)] transition-shadow duration-200 flex flex-col min-w-0">
      {/* Header row: title+info left, toggle right */}
      <div className="flex items-start justify-between gap-3 mb-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <h3 className="text-[11.5px] font-bold text-slate-500 uppercase tracking-[0.08em] leading-none whitespace-nowrap">Lead time and PO count</h3>
          {loading && <Spinner />}
          <span className="group relative flex cursor-help shrink-0" tabIndex={0} aria-label={info}>
            <Info size={13} className="text-slate-300 group-hover:text-slate-500 group-focus:text-slate-500 transition-colors" strokeWidth={1.75} />
            <span
              role="tooltip"
              className="pointer-events-none absolute left-1/2 top-full z-20 mt-2 w-64 -translate-x-1/2 rounded-lg border border-white/10 bg-[#2A3D4A]/[.82] backdrop-blur-sm px-3 py-2 text-[11px] font-normal leading-relaxed text-slate-100 opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus:opacity-100"
            >
              {info}
            </span>
          </span>
        </div>
        <div className="shrink-0">
          <SegmentedToggle
            options={DIM_OPTIONS.map((o) => ({ key: o.value, label: o.label }))}
            value={dim}
            onChange={(v) => setDim(v as ScatterDim)}
          />
        </div>
      </div>

      <p className="text-[11px] text-slate-400 mb-2">
        Each dot is one {dimLabel}{points.length ? ` · ${points.length.toLocaleString("en-US")} items` : ""}.{dim === "sku" ? " SKUs with 100+ POs are excluded." : ""}
      </p>

      {/* Old points dimmed while the next set loads */}
      <Fade depKey={`${dim}|${filters?.scope}|${filters?.metric}|${u}|${points.length}|${points[0]?.y}`}>
      <div style={{ height: 262, ...refetchStyle(loading && points.length > 0) }}>
        {points.length === 0 && !loading ? (
          <EmptyState loading={false} />
        ) : points.length === 0 ? (
          <EmptyState loading={true} />
        ) : (
          <ResponsiveScatterPlotCanvas
            data={[{ id: dimLabel, data: points }]}
            theme={scatterTheme}
            margin={{ top: 8, right: 20, bottom: 32, left: 52 }}
            xScale={{ type: "linear", min: 0, max: "auto" }}
            yScale={{ type: "linear", min: 0, max: "auto" }}
            colors={["rgba(42,120,214,0.55)"]}
            nodeSize={8}
            enableGridX
            axisBottom={{
              tickSize: 0, tickPadding: 6, tickValues: 6,
              legend: "PO count", legendOffset: 26, legendPosition: "middle",
            }}
            axisLeft={{
              tickSize: 0, tickPadding: 6, tickValues: 6,
              legend: `Lead time (${u})`, legendOffset: -42, legendPosition: "middle",
            }}
            tooltip={({ node }) => {
              const d = node.data as { x: number; y: number; label: string };
              return (
                <LineTooltip
                  title={d.label}
                  rows={[
                    { label: "Lead time", value: d.y.toFixed(1), unit: u },
                    { label: "POs completed", value: d.x.toLocaleString("en-US") },
                  ]}
                />
              );
            }}
          />
        )}
      </div>
      </Fade>
    </div>
  );
}
