"use client";

import { withBase } from "@/lib/basePath";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ResponsiveLine } from "@nivo/line";
import { ResponsiveBar } from "@nivo/bar";
import { LineDraw } from "@/components/charts/LineDraw";
import { Fade } from "@/components/ui/Fade";
import {
  LINE_DEFAULTS, LineChartCard, LineLegend, LineTooltip, LineTooltip as BarTooltip,
  evenWeekTicks, isolatedColor, monthLabel, isoWeekLabel, GRAIN_OPTIONS,
  makeActivePointsLayer, makeActiveLineLayer, rowsAtX,
  type StandardSeries, type TrendGrain,
} from "@/components/charts/StandardLine";
import { ToggleSelect } from "@/components/ui/ToggleSelect";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { TKpiCard, SectionHeading, SkeletonCard } from "@/components/tactical/TacticalCards";
import { SkeletonBlock, Spinner, refetchStyle } from "@/components/ui/Loading";
import { OEEGaugeRing } from "@/components/oee/OEEGaugeRing";
import { type TacticalViewProps, type TacticalFilters } from "@/components/tactical/types";
import { PLANT_COLORS, SERIES_TOTAL_COLOR } from "@/lib/ui/chartConfig";

// ── Constants ──────────────────────────────────────────────────────────────────

const OEE_TARGET = 65;

type OEESectionProps = Pick<TacticalViewProps, "kpi" | "loading"> & {
  tacticalFilters?: TacticalFilters;
};

function relChange(cur: number, prev: number): number | null {
  return prev === 0 ? null : Number((((cur - prev) / prev) * 100).toFixed(1));
}

// ── OEE Trend Chart (Nivo) ─────────────────────────────────────────────────────

const PLANT_VIEW_OPTIONS = [
  { key: "overall" as const, label: "Overall" },
  { key: "byPlant" as const, label: "By plant" },
];

function OEETrendChart({ filters }: { filters: TacticalFilters | undefined }) {
  const [grain, setGrain]       = useState<TrendGrain>("week");
  const [view, setView]         = useState<"overall" | "byPlant">("overall");
  const [hovered, setHovered]   = useState<string | null>(null);
  const [rawData, setRawData]   = useState<Record<string, unknown>[]>([]);
  const [plants, setPlants]     = useState<string[]>([]);
  const [loading, setLoading]   = useState(false);
  const activeXRef              = useRef<string | null>(null);
  const activeSerieRef          = useRef<string | null>(null);

  const fetchKey = filters
    ? `${filters.plant}|${filters.startDate}|${filters.endDate}|${filters.period ?? ""}|${grain}`
    : null;

  useEffect(() => {
    if (!filters) return;
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({
      plant: filters.plant, startDate: filters.startDate, endDate: filters.endDate,
      kpiType: "oee", grain,
      ...(filters.period ? { period: filters.period } : {}),
    });
    fetch(withBase(`/api/dashboard/trends?${params}`))
      .then((r) => r.json())
      .then((res) => {
        if (cancelled) return;
        setRawData(res?.trendSeries ?? []);
        setPlants(res?.plants ?? []);
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchKey]);

  const years = useMemo(() => {
    const ys = new Set<string>();
    rawData.forEach((r) => ys.add(String(r.date ?? "").slice(0, 4)));
    return ys.size;
  }, [rawData]);

  const xLabel = useCallback((d: string) => grain === "month" ? monthLabel(d, years > 1) : isoWeekLabel(d), [grain, years]);

  const series = useMemo((): StandardSeries[] => {
    if (!rawData.length) return [];
    const seriesKeys = view === "overall"
      ? ["All plants"]
      : plants.filter((p) => p !== "All plants");
    return seriesKeys.map((plant, i) => ({
      id: plant,
      color: plant === "All plants" ? SERIES_TOTAL_COLOR : (PLANT_COLORS[i % PLANT_COLORS.length] as string),
      data: rawData
        .filter((r) => r[plant] != null)
        .map((r) => ({ x: xLabel(String(r.date)), y: Number(r[plant]) })),
    })).filter((s) => s.data.length > 0);
  }, [rawData, plants, view, xLabel]);

  const ActivePointsLayer = useMemo(
    () => makeActivePointsLayer(series, () => activeXRef.current, undefined, () => activeSerieRef.current),
    [series],
  );
  const ActiveLineLayer = useMemo(() => makeActiveLineLayer(series, hovered), [series, hovered]);

  const xs      = series[0]?.data.map((d) => d.x) ?? [];
  const isEmpty = series.length === 0 || series.every((s) => s.data.length === 0);

  // 65% target dashed line layer
  const TargetLineLayer = useCallback(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ({ yScale, innerWidth }: any) => {
      if (!yScale) return null;
      const y = yScale(OEE_TARGET);
      return (
        <g>
          <line x1={0} y1={y} x2={innerWidth} y2={y}
            stroke="#f59e0b" strokeWidth={1.5} strokeDasharray="5 3" />
          <text x={innerWidth + 3} y={y} fontSize={9} fill="#f59e0b"
            dominantBaseline="middle" fontFamily="inherit">
            {OEE_TARGET}%
          </text>
        </g>
      );
    },
    [],
  );

  return (
    <LineChartCard
      label="OEE Trend"
      unitBadge="%"
      loading={loading}
      actions={
        <div style={{ display: "flex", gap: 6 }}>
          <SegmentedToggle
            ariaLabel="OEE trend view"
            options={PLANT_VIEW_OPTIONS}
            value={view}
            onChange={setView}
          />
          <ToggleSelect options={GRAIN_OPTIONS} value={grain} onChange={setGrain} ariaLabel="Granularity" align="right" />
        </div>
      }
      legend={!isEmpty && <LineLegend series={series} hovered={hovered} onHover={setHovered} />}
      height={240}
      empty={isEmpty}
      emptyText="No OEE data for the selected period"
    >
      <LineDraw drawKey={`${JSON.stringify(series)}|${grain}|${view}`}
        style={{ opacity: loading && rawData.length ? 0.45 : 1, transition: "opacity 0.18s ease" }}>
        <ResponsiveLine
          {...LINE_DEFAULTS}
          data={series.map((s) => ({ ...s, color: isolatedColor(s.color, s.id, hovered) }))}
          yScale={{ type: "linear", min: 0, max: "auto", stacked: false }}
          axisLeft={{
            tickSize: 0, tickPadding: 10, tickValues: 5,
            format: (v: string | number | Date) => `${Number(v)}%`,
          }}
          axisBottom={{
            tickSize: 0, tickPadding: 8,
            tickValues: grain === "month" ? xs : evenWeekTicks(xs),
          }}
          margin={{ top: 16, right: 44, bottom: 26, left: 40 }}
          onMouseMove={(point: unknown) => {
            const p = point as { data?: { x?: unknown }; seriesId?: unknown };
            activeXRef.current = String(p.data?.x ?? "");
            activeSerieRef.current = p.seriesId != null ? String(p.seriesId) : null;
          }}
          onMouseLeave={() => { activeXRef.current = null; activeSerieRef.current = null; }}
          tooltip={({ point }) => {
            const x = String(point.data.x);
            return (
              <LineTooltip
                title={x}
                rows={rowsAtX(series, x, "%")}
                decimals={1}
              />
            );
          }}
          layers={[
            "grid", "markers", "axes",
            TargetLineLayer,
            "lines",
            ActivePointsLayer,
            ActiveLineLayer,
            "crosshair", "mesh", "legends",
          ]}
        />
      </LineDraw>
    </LineChartCard>
  );
}

// ── Loss per Plant (Nivo stacked bar) ─────────────────────────────────────────

const LOSS_KEYS  = ["Effective", "Performance Loss", "Availability Loss"] as const;
const LOSS_COLORS: Record<string, string> = {
  "Effective":          "#1E4076",
  "Performance Loss":   "#f59e0b",
  "Availability Loss":  "#d92d20",
};

type LossBarDatum = { plant: string; Effective: number; "Performance Loss": number; "Availability Loss": number };

function computeLosses(byPlant: { PLANT: string; OEE: number; AVAILABILITY: number; PERFORMANCE: number; QUALITY: number }[]): LossBarDatum[] {
  return byPlant.map((p) => {
    const A = p.AVAILABILITY / 100, P = p.PERFORMANCE / 100;
    const availLoss = (1 - A) * 100;
    const perfLoss  = A * (1 - P) * 100;
    const effective = p.OEE;
    return {
      plant: p.PLANT,
      "Effective":          Math.max(0, effective),
      "Performance Loss":   Math.max(0, perfLoss),
      "Availability Loss":  Math.max(0, availLoss),
    };
  });
}

function LossPerPlant({ byPlant, loading }: {
  byPlant: { PLANT: string; OEE: number; AVAILABILITY: number; PERFORMANCE: number; QUALITY: number }[];
  loading: boolean;
}) {
  const data = useMemo(() => computeLosses(byPlant), [byPlant]);
  const noData = !byPlant.length;

  return (
    <div className="bg-white rounded-lg p-3 border border-[#EBEBEB] flex flex-col min-w-0">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11.5px] font-bold text-slate-500 uppercase tracking-[0.06em] leading-none">
          Loss per Plant
        </span>
        <span className="text-[11px] bg-[#EEF4FB] text-[#16305C] px-2.5 py-0.5 rounded-full font-semibold tracking-tight">
          % of time
        </span>
      </div>

      <Fade depKey={JSON.stringify(data)}>
        {loading ? (
          <SkeletonBlock height={180} />
        ) : noData ? (
          <div className="flex items-center justify-center text-[11px] text-gray-300" style={{ height: 180 }}>
            No plant data available
          </div>
        ) : (
          <div style={{ height: data.length * 36 + 48 }}>
            <ResponsiveBar
              data={data}
              keys={[...LOSS_KEYS]}
              indexBy="plant"
              layout="horizontal"
              margin={{ top: 4, right: 32, bottom: 32, left: 36 }}
              padding={0.3}
              colors={({ id }) => LOSS_COLORS[id as string] ?? "#98a2b3"}
              enableLabel={false}
              enableGridX
              enableGridY={false}
              gridXValues={[0, 25, 50, 75, 100]}
              axisLeft={{ tickSize: 0, tickPadding: 8, tickValues: data.map((d) => d.plant) }}
              axisBottom={{
                tickSize: 0, tickPadding: 6, tickValues: [0, 25, 50, 75, 100],
                format: (v) => `${v}%`,
              }}
              theme={{
                text: { fontFamily: "inherit" },
                axis: {
                  ticks: {
                    line: { strokeWidth: 0 },
                    text: { fill: "#a0a6b1", fontSize: 10, fontFamily: "inherit" },
                  },
                  domain: { line: { strokeWidth: 0 } },
                },
                grid: { line: { stroke: "#eef0f3", strokeWidth: 1 } },
              }}
              markers={[{
                axis: "x", value: OEE_TARGET,
                lineStyle: { stroke: "#f59e0b", strokeWidth: 1.5, strokeDasharray: "5 3" },
                legend: `${OEE_TARGET}%`,
                legendPosition: "top",
                textStyle: { fill: "#f59e0b", fontSize: 9 },
              }]}
              tooltip={({ id, value, indexValue }) => (
                <BarTooltip
                  title={String(indexValue)}
                  rows={[{ label: String(id), value: Number(value), unit: "%", color: LOSS_COLORS[String(id)] }]}
                  decimals={1}
                />
              )}
              animate={false}
            />
          </div>
        )}
      </Fade>

      {/* Legend */}
      {!noData && (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 mt-1">
          {LOSS_KEYS.map((k) => (
            <div key={k} className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: LOSS_COLORS[k] }} />
              <span className="text-[9.5px] text-slate-500">{k}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Loss Tree ─────────────────────────────────────────────────────────────────

type LossNode = {
  label: string;
  value: number;
  color: string;
  children?: { label: string; hours?: number; note?: string }[];
};

function LossBar({ value, color, total = 100 }: { value: number; color: string; total?: number }) {
  const pct = Math.min(100, Math.max(0, (value / total) * 100));
  return (
    <div style={{ flex: 1, height: 7, borderRadius: 4, background: "#f1f5f9", overflow: "hidden" }}>
      <div style={{
        height: "100%", borderRadius: 4,
        background: color, width: `${pct}%`,
        transition: "width 500ms cubic-bezier(0.22,1,0.36,1)",
      }} />
    </div>
  );
}

type AnatomyData = { performance: { label: string; hours: number }[]; availability: { label: string; hours: number }[] };

function LossTree({ oee, availability, performance, quality, noData, loading = false, filters }: {
  oee: number; availability: number; performance: number; quality: number; noData: boolean; loading?: boolean;
  filters?: TacticalFilters;
}) {
  const A = availability / 100, P = performance / 100;
  const availLoss = (1 - A) * 100;
  const perfLoss  = A * (1 - P) * 100;
  const qualLoss  = A * P * (1 - quality / 100) * 100;

  const [anatomy, setAnatomy] = useState<AnatomyData | null>(null);

  const fetchKey = filters
    ? `${filters.plant}|${filters.startDate}|${filters.endDate}|${filters.period ?? ""}`
    : null;

  useEffect(() => {
    if (!filters) return;
    let cancelled = false;
    const params = new URLSearchParams({ plant: filters.plant, startDate: filters.startDate, endDate: filters.endDate });
    if (filters.period) params.set("period", filters.period);
    fetch(withBase(`/api/oee/anatomy?${params}`))
      .then((r) => r.ok ? r.json() : null)
      .then((d: AnatomyData | null) => { if (!cancelled && d && !("error" in d)) setAnatomy(d); })
      .catch(() => {});
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchKey]);

  const topPerf  = (anatomy?.performance  ?? []).slice(0, 5);
  const topAvail = (anatomy?.availability ?? []).slice(0, 5);

  const nodes: LossNode[] = [
    {
      label: "Effective Time",
      value: oee,
      color: "#1E4076",
      children: [],
    },
    {
      label: "Performance Loss",
      value: perfLoss,
      color: "#f59e0b",
      children: topPerf.length
        ? topPerf.map((r) => ({ label: r.label, hours: r.hours }))
        : [
            { label: "Minor Stops",  note: "Loading…" },
            { label: "Speed Losses", note: "Loading…" },
          ],
    },
    {
      label: "Availability Loss",
      value: availLoss,
      color: "#d92d20",
      children: topAvail.length
        ? topAvail.map((r) => ({ label: r.label, hours: r.hours }))
        : [
            { label: "Breakdown Machine",  note: "Loading…" },
            { label: "Setup / Changeover", note: "Loading…" },
            { label: "Planned Downtime",   note: "Loading…" },
          ],
    },
    {
      label: "Quality Loss",
      value: qualLoss,
      color: "#667085",
      children: [
        { label: "Defects / Rework", note: "No data" },
      ],
    },
  ];

  return (
    <div className="bg-white rounded-lg p-3 border border-[#EBEBEB] flex flex-col min-w-0">
      <div className="flex items-center justify-between mb-3">
        <span className="text-[11.5px] font-bold text-slate-500 uppercase tracking-[0.06em] leading-none">
          Loss Tree
        </span>
        <span className="flex items-center gap-2 text-[9.5px] text-slate-400">
          {loading && <Spinner />}Source: OEE components (IoT / AUK)
        </span>
      </div>

      {loading && noData ? (
        <SkeletonBlock height={200} />
      ) : noData ? (
        <div className="flex items-center justify-center text-[11px] text-gray-300" style={{ height: 200 }}>
          No OEE data available
        </div>
      ) : (
        <div className="flex flex-col gap-2.5" style={refetchStyle(loading)}>
          {nodes.map((node) => {
            const childTotal = (node.children ?? []).reduce((s, c) => s + (c.hours ?? 0), 0);
            return (
              <div key={node.label}>
                {/* Top-level row */}
                <div className="flex items-center gap-2">
                  <span style={{
                    display: "inline-block", width: 10, height: 10,
                    borderRadius: 2, background: node.color, flexShrink: 0,
                  }} />
                  <span className="text-[11px] font-semibold text-slate-700 flex-1 min-w-0">
                    {node.label}
                  </span>
                  <LossBar value={node.value} color={node.color} />
                  <span className="text-[11px] font-bold tabular-nums" style={{ color: node.color, width: 44, textAlign: "right", flexShrink: 0 }}>
                    {node.value.toFixed(1)}%
                  </span>
                </div>

                {/* Children — border-l connector, proportion bar, right-aligned hours */}
                {node.children && node.children.length > 0 && (
                  <div className="mt-1 ml-3 pl-3 border-l border-slate-100 flex flex-col gap-0.5">
                    {node.children.map((child) => {
                      const pct = child.hours != null && childTotal > 0
                        ? (child.hours / childTotal) * 100 : 0;
                      return (
                        <div key={child.label} className="flex items-center gap-2 py-px">
                          <span className="text-[9.5px] text-slate-500 flex-1 min-w-0 truncate">
                            {child.label}
                          </span>
                          {child.hours != null ? (
                            <>
                              <div style={{ width: 44, height: 4, borderRadius: 2, background: "#e2e8f0", flexShrink: 0 }}>
                                <div style={{ height: "100%", borderRadius: 2, background: node.color, width: `${pct}%` }} />
                              </div>
                              <span className="text-[9.5px] font-bold text-slate-600 tabular-nums" style={{ width: 72, textAlign: "right", flexShrink: 0 }}>
                                {child.hours >= 1 ? `${Math.round(child.hours).toLocaleString()} h` : "< 1 h"}
                              </span>
                            </>
                          ) : (
                            <span className="text-[9px] text-slate-400 italic">{child.note}</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          <div className="text-[9px] text-slate-300 mt-1">
            Hours from DETAIL_LOSS_ANATOMY · Loading = Availability · Performance = Performance
          </div>
        </div>
      )}
    </div>
  );
}

// ── Main Section ───────────────────────────────────────────────────────────────

export function OEESection({ kpi, loading, tacticalFilters }: OEESectionProps) {
  const oee = kpi?.oee;
  const isLoading = loading && !oee;          // first load: skeletons, never "No Data"
  const refetching = loading && !!oee;        // refetch: old values at 45%
  const noData = !oee || oee.byPlant.length === 0;

  return (
    <div className="flex flex-col gap-4">
      <SectionHeading title="OEE" />

      {/* Row 1: 4 KPI cards */}
      {isLoading ? (
        <div className="grid grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} />)}
        </div>
      ) : (
      <div className="grid grid-cols-4 gap-3" style={refetchStyle(refetching)}>
        <TKpiCard
          label="OEE"
          value={oee ? oee.value.toFixed(1) : null}
          unit="%"
          trend={oee ? relChange(oee.value, oee.prevValue) : null}
          sparkline={oee?.sparkline}
          sparkUnit="weeks"
          footerLeft="Overall Equipment Effectiveness"
        />
        <TKpiCard
          label="Availability"
          value={oee ? oee.availability.toFixed(1) : null}
          unit="%"
          trend={oee ? relChange(oee.availability, oee.prevAvailability) : null}
          footerLeft="Machine uptime from IoT (AUK)"
        />
        <TKpiCard
          label="Performance"
          value={oee ? oee.performance.toFixed(1) : null}
          unit="%"
          trend={oee ? relChange(oee.performance, oee.prevPerformance) : null}
          footerLeft="Actual ÷ Standard productivity"
        />
        <TKpiCard
          label="Quality"
          value={oee ? oee.quality.toFixed(1) : null}
          unit="%"
          trend={oee ? relChange(oee.quality, oee.prevQuality) : null}
          footerLeft="Good pcs ÷ Total pcs"
        />
      </div>
      )}

      {/* Row 2: Ring gauge (left) + OEE Trend (right) */}
      <div className="grid gap-4" style={{ gridTemplateColumns: "240px 1fr" }}>
        <div className="relative bg-white rounded-lg border border-[#EBEBEB] p-4 flex items-center justify-center">
          {loading && <Spinner className="absolute top-3 right-3" />}
          {isLoading ? <SkeletonBlock height={200} className="w-full" /> : (
          <div className="flex items-center justify-center" style={refetchStyle(refetching)}>
          <OEEGaugeRing
            oee={oee?.value ?? 0}
            availability={oee?.availability ?? 0}
            performance={oee?.performance ?? 0}
            quality={oee?.quality ?? 0}
            noData={noData}
          />
          </div>
          )}
        </div>
        <OEETrendChart filters={tacticalFilters} />
      </div>

      {/* Row 3: Loss per Plant (left) + Loss Tree (right) */}
      <div className="grid grid-cols-2 gap-4">
        <LossPerPlant byPlant={oee?.byPlant ?? []} loading={isLoading} />
        <LossTree
          loading={loading}
          oee={oee?.value ?? 0}
          availability={oee?.availability ?? 0}
          performance={oee?.performance ?? 0}
          quality={oee?.quality ?? 0}
          noData={noData}
          filters={tacticalFilters}
        />
      </div>
    </div>
  );
}
