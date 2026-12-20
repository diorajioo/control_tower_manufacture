"use client";

import { withBase } from "@/lib/basePath";
import { dimsKey } from "@/lib/output/outputDims";
import { useRef, useState, useEffect } from "react";
import { Fade } from "@/components/ui/Fade";
import { outputParams, priorYearParams, pickOpacity, type OutputPick } from "@/components/output/outputPick";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { ToggleSelect } from "@/components/ui/ToggleSelect";
import { LINE_THEME, LineTooltip, hexToRgba, isoWeekLabel } from "@/components/charts/StandardLine";
import { ResponsiveBar, type BarCustomLayerProps, type BarDatum } from "@nivo/bar";
import { useT, type TranslationKey } from "@/lib/ui/i18n";
import { type TacticalFilters } from "@/components/tactical/types";

// ── Output Trend chart ────────────────────────────────────────────────────────

type OutputBarDatum = {
  label: string; date: string; Actual: number; theoretical: number; raw: number; rawTheo: number; hasTheo: number;
  /** vs Last year: same bucket one year earlier (M units / raw); hasPrev 0 = no data that bucket */
  LastYear: number; rawPrev: number; hasPrev: number;
} & BarDatum;
const ACTUAL_BAR_COLOR = "#4A6BA3";
/** vs Last year bars (Output Trend + Output per Plant): Paragon Blue tint border, sits beside the current bar */
export const LAST_YEAR_BAR_COLOR = "#C3CEE3";
type YoyMode = "off" | "yoy";
export const YOY_OPTIONS = (t: (k: TranslationKey) => string): { key: YoyMode; label: string }[] => [
  { key: "off", label: t("yoy_current") },
  { key: "yoy", label: t("yoy_compare") },
];

/** Change vs last year as "+12.3%" / "−4.0%"; null when last year is 0 or missing. */
export function yoyChange(cur: number, prev: number | null | undefined): string | null {
  if (!prev) return null;
  const pct = ((cur - prev) / prev) * 100;
  return `${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(1)}%`;
}
const THEO_LINE_COLOR  = "#667085";

function TheoreticalLineLayer({ bars, yScale }: BarCustomLayerProps<OutputBarDatum>) {
  // Drawn only where the source has a theoretical quantity (Bulk); FG has none yet
  const visible = bars.filter((b) => b.data.id === "Actual" && b.data.data.hasTheo === 1);
  if (!visible.length) return null;
  const pts = visible.map((b) => ({
    x: b.x + b.width / 2,
    y: (yScale as (v: number) => number)(b.data.data.theoretical),
  }));
  const d = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  return (
    <g>
      <path d={d} fill="none" stroke={THEO_LINE_COLOR} strokeWidth={1.5} strokeDasharray="6 3" />
      {pts.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={3.5} fill="white" stroke={THEO_LINE_COLOR} strokeWidth={1.5} />
      ))}
    </g>
  );
}

/** Bucket key that lines a bucket up with the same bucket `plusYears` later: month "2026-03", ISO week "2026-W12". */
function bucketKey(date: string, grain: "month" | "week", plusYears = 0): string {
  if (grain === "month") return `${Number(date.slice(0, 4)) + plusYears}-${date.slice(5, 7)}`;
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); // Thursday decides the ISO year
  return `${d.getUTCFullYear() + plusYears}-${isoWeekLabel(date)}`;
}

function bucketEnd(date: string, grain: "month" | "week"): string {
  const d = new Date(date + "T00:00:00Z");
  if (grain === "week") d.setUTCDate(d.getUTCDate() + 6);
  else { d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); }
  return d.toISOString().slice(0, 10);
}

/** "16–22 Mar 2026" / "29 Dec 2025 – 4 Jan 2026" for a week starting on `date`. */
function weekRange(date: string): string {
  const fmt = (iso: string, o: Intl.DateTimeFormatOptions) =>
    new Date(iso + "T00:00:00Z").toLocaleString("en-GB", { ...o, timeZone: "UTC" });
  const end = bucketEnd(date, "week");
  if (date.slice(0, 7) === end.slice(0, 7)) return `${Number(date.slice(8))}–${fmt(end, { day: "numeric", month: "short", year: "numeric" })}`;
  if (date.slice(0, 4) === end.slice(0, 4)) return `${fmt(date, { day: "numeric", month: "short" })} – ${fmt(end, { day: "numeric", month: "short", year: "numeric" })}`;
  return `${fmt(date, { day: "numeric", month: "short", year: "numeric" })} – ${fmt(end, { day: "numeric", month: "short", year: "numeric" })}`;
}

// X-axis labels: horizontal while every label fits ("W52" at 9.5px ≈ 20px + gap), otherwise all at −45°.
const TREND_MARGIN = { top: 8, right: 16, left: 52 };
type TickLayout = "flat" | "tilted";
function tickLayout(plotWidth: number, n: number): TickLayout {
  const step = n > 0 && plotWidth > 0 ? plotWidth / n : Infinity;
  return step >= 24 ? "flat" : "tilted";
}
const TICK_BOTTOM: Record<TickLayout, number> = { flat: 28, tilted: 36 };

export function TacticalOutputTrendChart({ filters, metric, pick, onPick }: {
  filters: TacticalFilters; metric: "fg" | "bulk"; pick: OutputPick | null; onPick: (p: OutputPick) => void;
}) {
  const { t } = useT();
  const [grain, setGrain] = useState<"month" | "week">("month");
  const [rawData, setRawData] = useState<{ date: string; value: number; theo: number | null }[]>([]);
  const [prevData, setPrevData] = useState<{ date: string; value: number }[]>([]);
  const [yoy, setYoy] = useState<YoyMode>("off");
  const [loading, setLoading] = useState(false);
  const unit = metric === "bulk" ? "kg" : "pcs";
  const plotRef = useRef<HTMLDivElement>(null);
  const [plotWidth, setPlotWidth] = useState(0);

  useEffect(() => {
    const el = plotRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setPlotWidth(e.contentRect.width - TREND_MARGIN.left - TREND_MARGIN.right));
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading, rawData.length]);

  useEffect(() => {
    setLoading(true);
    const params = outputParams(filters, pick, "bucket");
    params.set("grain", grain);
    if (metric !== "bulk") params.set("kpiType", "output");
    // FG: released FG per plant series (trends route, "All plants" row); Bulk: realized vs theoretical kg
    const load = (p: URLSearchParams): Promise<{ date: string; value: number; theo: number | null }[]> => metric === "bulk"
      ? fetch(withBase(`/api/dashboard/output-bulk-trend?${p}`))
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => (d?.series ?? []).map((x: { date: string; real: number; theoretical: number | null }) => ({ date: x.date, value: x.real, theo: x.theoretical })))
      : fetch(withBase(`/api/dashboard/trends?${p}`))
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => (d?.trendSeries ?? []).map((row: Record<string, unknown>) => ({ date: String(row.date), value: Number(row["All plants"] ?? 0), theo: null })));
    // vs Last year: the same request with the date range one year back (every other filter unchanged)
    const prevReq = yoy === "yoy" ? load(priorYearParams(params)).catch(() => []) : Promise.resolve([]);
    // Stale-response guard: a slower earlier response must not land after the current filter's (2026-12-18)
    let cancelled = false;
    Promise.all([load(params), prevReq])
      .then(([cur, prev]) => { if (!cancelled) { setRawData(cur); setPrevData(prev); } })
      .catch(() => { if (!cancelled) { setRawData([]); setPrevData([]); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [filters.plant, filters.startDate, filters.endDate, filters.period, dimsKey(filters.out), metric, grain, pick, yoy]);

  const showYoy = yoy === "yoy";
  const prevByKey = new Map(prevData.map((p) => [bucketKey(p.date, grain, 1), p.value]));
  const barData: OutputBarDatum[] = rawData.map((p) => {
    const dt = new Date(p.date + "T00:00:00Z");
    const label = grain === "week"
      ? isoWeekLabel(p.date)
      : dt.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
    const prev = prevByKey.get(bucketKey(p.date, grain));
    return {
      label, date: p.date, Actual: Number((p.value / 1_000_000).toFixed(2)), theoretical: (p.theo ?? 0) / 1_000_000, raw: p.value, rawTheo: p.theo ?? 0, hasTheo: p.theo == null ? 0 : 1,
      LastYear: Number(((prev ?? 0) / 1_000_000).toFixed(2)), rawPrev: prev ?? 0, hasPrev: prev == null ? 0 : 1,
    };
  });
  const noPrev = showYoy && !barData.some((d) => d.hasPrev === 1);
  const maxVal = Math.max(...barData.map((d) => Math.max(d.Actual, d.theoretical, showYoy ? d.LastYear : 0)), 1);
  // Bars are indexed by date (ISO week labels repeat across years); ticks print the label
  const labelOf = new Map(barData.map((d) => [d.date, d.label]));
  const layout = tickLayout(plotWidth, barData.length);

  return (
    <div className="rounded-lg border border-[#EBEBEB] bg-white p-4" style={{ fontFamily: "Lato, sans-serif" }}>
      <div className="flex items-center justify-between mb-3 gap-3">
        <div className="flex items-center gap-1.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{t("output_trend_title")}</p>
          <InfoTooltip text={t(metric === "bulk" ? "output_trend_tooltip_bulk" : "output_trend_tooltip")} size={13} width={240} />
        </div>
        <div className="flex items-center gap-2">
          <SegmentedToggle<YoyMode> ariaLabel="Compare with last year" options={YOY_OPTIONS(t)} value={yoy} onChange={setYoy} />
          <ToggleSelect<"month" | "week">
            ariaLabel="Trend grain"
            options={[{ key: "month", label: t("toggle_monthly") }, { key: "week", label: t("toggle_weekly") }]}
            value={grain}
            onChange={setGrain}
            align="right"
          />
        </div>
      </div>

      {loading ? (
        <div style={{ height: 240, borderRadius: 6, background: "#f9fafb" }} className="animate-pulse" />
      ) : barData.length === 0 ? (
        <div style={{ height: 240, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <p style={{ fontSize: 11, color: "#98a2b3" }}>{t("output_trend_no_data")}</p>
        </div>
      ) : (
        <Fade depKey={`${dimsKey(filters.out)}|${metric}|${grain}|${yoy}|${filters.plant}|${filters.period}|${filters.startDate}|${filters.endDate}|${pick?.dim === "bucket" ? "" : `${pick?.dim}:${pick?.value}`}`}>
          <div ref={plotRef} style={{ height: 240 }} className="[&_svg_rect]:cursor-pointer">
            <ResponsiveBar<OutputBarDatum>
              data={barData}
              keys={showYoy ? ["LastYear", "Actual"] : ["Actual"]}
              groupMode="grouped"
              innerPadding={showYoy ? 1 : 0}
              indexBy="date"
              theme={LINE_THEME}
              margin={{ ...TREND_MARGIN, bottom: TICK_BOTTOM[layout] }}
              padding={0.3}
              colors={(bar) => hexToRgba(bar.id === "LastYear" ? LAST_YEAR_BAR_COLOR : ACTUAL_BAR_COLOR, pickOpacity(pick, "bucket", bar.data.date))}
              onClick={(bar) => onPick({
                dim: "bucket", value: bar.data.date,
                label: `${t(grain === "week" ? "output_pick_week" : "output_pick_month")}: ${bar.data.label} ${bar.data.date.slice(0, 4)}`,
                start: bar.data.date, end: bucketEnd(bar.data.date, grain),
              })}
              borderRadius={2}
              enableLabel={false}
              enableGridX={false}
              valueScale={{ type: "linear", min: 0, max: maxVal * 1.2 }}
              axisLeft={{
                tickSize: 0, tickPadding: 8,
                format: (v) => Number(v).toFixed(1),
                legend: t(metric === "bulk" ? "output_bulk_unit_mkg" : "output_fg_unit_mpcs"), legendOffset: -44, legendPosition: "middle",
              }}
              axisBottom={{
                tickSize: 0,
                renderTick: (tick) => {
                  const text = labelOf.get(String(tick.value)) ?? String(tick.value);
                  const tilted = layout === "tilted";
                  return (
                    <g transform={`translate(${tick.x},${tick.y + (tilted ? 6 : 12)})`}>
                      <text textAnchor={tilted ? "end" : "middle"} dominantBaseline="central"
                        transform={tilted ? "rotate(-45)" : undefined}
                        style={{ fontSize: 9.5, fill: "#667085", fontFamily: "inherit" }}>{text}</text>
                    </g>
                  );
                },
              }}
              layers={["grid", "axes", "bars", TheoreticalLineLayer]}
              tooltip={({ data: d }) => (
                <LineTooltip
                  title={d.label}
                  subtitle={grain === "week" ? weekRange(d.date) : d.date.slice(0, 4)}
                  rows={[
                    { label: t("chart_actual"), color: ACTUAL_BAR_COLOR, value: Math.round(d.raw).toLocaleString("en-US"), unit },
                    ...(showYoy ? [
                      d.hasPrev === 1
                        ? { label: t("chart_last_year"), color: LAST_YEAR_BAR_COLOR, value: Math.round(d.rawPrev).toLocaleString("en-US"), unit }
                        : { label: t("chart_last_year"), color: LAST_YEAR_BAR_COLOR, value: t("empty_no_data") },
                      ...(yoyChange(d.raw, d.hasPrev === 1 ? d.rawPrev : null) ? [{ label: t("yoy_change"), value: yoyChange(d.raw, d.rawPrev)! }] : []),
                    ] : []),
                    d.hasTheo !== 1
                      ? { label: t("output_legend_theoretical"), color: THEO_LINE_COLOR, value: t("empty_no_data") }
                      : { label: t("output_legend_theoretical"), color: THEO_LINE_COLOR, value: Math.round(d.rawTheo).toLocaleString("en-US"), unit },
                  ]}
                />
              )}
              animate={false}
            />
          </div>
        </Fade>
      )}

      <div style={{ display: "flex", gap: 16, marginTop: 8, justifyContent: "center", fontSize: 10.5, color: "#667085" }}>
        <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <svg width={18} height={10}>
            <line x1={0} y1={5} x2={18} y2={5} stroke={THEO_LINE_COLOR} strokeWidth={1.5} strokeDasharray="5 3" />
            <circle cx={9} cy={5} r={3} fill="white" stroke={THEO_LINE_COLOR} strokeWidth={1.5} />
          </svg>
          {t("output_legend_theoretical")}
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: ACTUAL_BAR_COLOR, display: "inline-block" }} />
          {t("chart_actual")}
        </span>
        {showYoy && (
          <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: LAST_YEAR_BAR_COLOR, display: "inline-block" }} />
            {t("chart_last_year")}
          </span>
        )}
      </div>
      {noPrev && !loading && barData.length > 0 && (
        <p style={{ marginTop: 4, textAlign: "center", fontSize: 10.5, color: "#98a2b3" }}>{t("yoy_no_prev")}</p>
      )}
    </div>
  );
}
