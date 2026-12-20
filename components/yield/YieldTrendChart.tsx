"use client";

import { useRef, useState, useEffect, type ReactNode } from "react";
import { ResponsiveBar, type BarCustomLayerProps, type BarDatum } from "@nivo/bar";
import { LINE_THEME, LineTooltip, hexToRgba } from "@/components/charts/StandardLine";
import { ToggleSelect } from "@/components/ui/ToggleSelect";
import { Fade } from "@/components/ui/Fade";
import { YieldCard, EmptyNote, Skeleton } from "@/components/yield/YieldParts";
import { GRAIN_CHOICES, bucketEnd, periodLabel, pickOpacity, type YieldGrain, type YieldPick } from "@/lib/yield/yieldFilters";
import { fmtIdr, fmtKg, fmtPct, idrScale } from "@/lib/yield/yieldFormat";
import { useWeight } from "@/components/yield/useYield";
import type { YieldPoint } from "@/lib/queries/yield";

// Bulk loss trend (reference layout): loss columns per period, stacked per stage / packing type, and the loss rate
// of each as a line on the right axis. Rate per period = Σ loss ÷ Σ consumption of that period (never an average).
// Click a column → the tab's order list shows that period's orders.

export interface TrendSeries { id: string; label: string; barColor: string; lineColor: string; points: YieldPoint[] }
type Row = BarDatum & { key: string };

const MARGIN = { top: 12, right: 48, bottom: 28, left: 52 };

export function YieldTrendChart({ series, grain, onGrain, loading, toggle, pick, onPick, height = 260, legendNote, bare = false }: {
  series: TrendSeries[]; grain: YieldGrain; onGrain: (g: YieldGrain) => void; loading: boolean;
  /** Stage / packing type selector next to the period dropdown */
  toggle?: ReactNode;
  pick?: YieldPick | null; onPick?: (p: YieldPick) => void; height?: number;
  /** How the line is computed, shown at the end of the legend (e.g. "rate = total loss ÷ upstream consumption") */
  legendNote?: string;
  /** Plot + legend only, filling the parent (no card, title or dropdowns) — Overview Metric Trend */
  bare?: boolean;
}) {
  const w = useWeight();
  const dates = [...new Set(series.flatMap((s) => s.points.map((p) => p.date)))].sort();
  const multiYear = new Set(dates.map((d) => d.slice(0, 4))).size > 1;
  const at = new Map(series.map((s) => [s.id, new Map(s.points.map((p) => [p.date, p]))]));
  const data: Row[] = dates.map((d) => {
    const row: Row = { key: d };
    for (const s of series) {
      const p = at.get(s.id)?.get(d);
      row[s.id] = w.lossVal(p?.lossKg ?? 0, p?.lossIdr ?? 0);
    }
    return row;
  });
  // Line = loss rate by weight, or by value in IDR mode (Σ loss value ÷ Σ consumption value)
  const rateAt = (id: string, d: string) => { const p = at.get(id)?.get(d); return p ? w.rate(p) : null; };
  const maxRate = Math.max(0.5, ...series.flatMap((s) => dates.map((d) => rateAt(s.id, d) ?? 0)));
  const rateTop = niceCeil(maxRate * 1.15);
  const totalAt = (r: Row) => series.reduce((a, s) => a + Number(r[s.id] ?? 0), 0);
  const maxBar = Math.max(1e-9, ...data.map(totalAt));
  const valueTop = maxBar * 1.15;
  // IDR: one scale (K / M / bn) for the whole chart — axis, column labels and legend use it
  const idr = idrScale(maxBar);
  const scaleIdr = (v: number) => v / idr.div;
  // Left axis: enough decimals that the 4 ticks never repeat (e.g. 0.4k / 0.8k / 1.2k, not 0k / 1k / 1k)
  const axisFmt = (v: number) => {
    if (w.isIdr) return scaleIdr(v).toLocaleString("en-US", { maximumFractionDigits: scaleIdr(valueTop) >= 40 ? 0 : scaleIdr(valueTop) >= 4 ? 1 : 2 });
    if (w.unit === "kg" && valueTop >= 10_000) return `${(v / 1000).toLocaleString("en-US", { maximumFractionDigits: valueTop >= 40_000 ? 0 : 1 })}k`;
    const d = valueTop >= 40 ? 0 : valueTop >= 4 ? 1 : 2;
    return `${v.toLocaleString("en-US", { maximumFractionDigits: d })}${w.unit === "t" ? " t" : ""}`;
  };
  // Value labels: loss on each column, rate above each point — only while the columns are wide enough to read them
  const labelDec = w.isIdr ? (scaleIdr(maxBar) >= 100 ? 0 : 1) : w.unit === "kg" || maxBar >= 1000 ? 0 : maxBar >= 1 ? 1 : 2; // one decimal count for the whole chart
  const labelNum = (v: number) => (w.isIdr ? scaleIdr(v) : v).toLocaleString("en-US", { minimumFractionDigits: labelDec, maximumFractionDigits: labelDec });
  const lossUnitLabel = w.isIdr ? `Rp${idr.suffix ? " " + idr.suffix : ""}` : w.unit;

  // Thin the period labels so they never overlap (~44px per label)
  const plotRef = useRef<HTMLDivElement>(null);
  const [plotW, setPlotW] = useState(600);
  useEffect(() => {
    const el = plotRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setPlotW(e.contentRect.width - MARGIN.left - MARGIN.right));
    ro.observe(el);
    return () => ro.disconnect();
  }, [dates.length]);
  const step = Math.max(1, Math.ceil((dates.length * 44) / Math.max(plotW, 1)));
  const tickValues = dates.filter((_, i) => i % step === 0);

  const RateLines = ({ xScale, innerHeight, innerWidth }: BarCustomLayerProps<Row>) => {
    const band = (xScale as unknown as { bandwidth: () => number }).bandwidth();
    const x = (d: string) => (xScale as unknown as (v: string) => number)(d) + band / 2;
    const y = (r: number) => innerHeight * (1 - r / rateTop);
    const yBar = (v: number) => innerHeight * (1 - v / valueTop);
    const ticks = [0, rateTop / 2, rateTop];
    const showLabels = band >= 26;
    const labelStyle = { fontSize: 9.5, fontFamily: "inherit", fontVariantNumeric: "tabular-nums" as const };
    return (
      <g style={{ pointerEvents: "none" }}>
        {showLabels && data.map((r) => {
          const v = totalAt(r);
          if (v <= 0) return null;
          const top = yBar(v);
          // inside the column near its base; above the column when it is too short to hold the text
          const inside = innerHeight - top >= 16;
          return (
            <text key={`v-${r.key}`} x={x(r.key)} y={inside ? innerHeight - 5 : top - 4} textAnchor="middle"
              style={{ ...labelStyle, fill: "#475467", fontWeight: 600 }}>
              {labelNum(v)}
            </text>
          );
        })}
        {series.map((s) => {
          const pts = dates.map((d) => ({ d, r: rateAt(s.id, d) })).filter((p): p is { d: string; r: number } => p.r != null);
          if (pts.length === 0) return null;
          const path = pts.map((p, i) => `${i ? "L" : "M"}${x(p.d).toFixed(1)},${y(p.r).toFixed(1)}`).join(" ");
          return (
            <g key={s.id}>
              <path d={path} fill="none" stroke={s.lineColor} strokeWidth={2} strokeLinejoin="round" />
              {pts.length <= 40 && pts.map((p) => <circle key={p.d} cx={x(p.d)} cy={y(p.r)} r={2.5} fill="white" stroke={s.lineColor} strokeWidth={1.5} />)}
              {showLabels && series.length === 1 && pts.map((p) => (
                <text key={`r-${p.d}`} x={x(p.d)} y={y(p.r) - 8} textAnchor="middle"
                  style={{ ...labelStyle, fill: s.lineColor, fontWeight: 700, paintOrder: "stroke", stroke: "white", strokeWidth: 3 }}>
                  {fmtPct(p.r, 1)}
                </text>
              ))}
            </g>
          );
        })}
        {ticks.map((t) => (
          <text key={t} x={innerWidth + 8} y={y(t)} dominantBaseline="middle"
            style={{ fontSize: 10, fill: "#a0a6b1", fontFamily: "inherit", fontVariantNumeric: "tabular-nums" }}>
            {t.toFixed(rateTop < 3 ? 1 : 0)}%
          </text>
        ))}
      </g>
    );
  };

  const empty = dates.length === 0;
  const plotStyle = bare ? { flex: 1, minHeight: 0 } : { height };
  const content = (
    <>
      {empty ? (loading ? <Skeleton height={bare ? 160 : height} /> : <EmptyNote height={bare ? 160 : height} />) : (
        <Fade depKey={`${grain}|${series.map((s) => `${s.id}:${s.points.reduce((t, p) => t + (p.lossKg || 0), 0).toFixed(0)}`).join(",")}|${dates.length}|${dates[0]}|${w.mode}`} className={bare ? "flex-1 min-h-0 flex flex-col" : undefined}>
          <div ref={plotRef} style={{ ...plotStyle, opacity: loading ? 0.45 : 1, transition: "opacity 0.18s ease" }} className={onPick ? "[&_svg_rect]:cursor-pointer" : undefined}>
            <ResponsiveBar<Row>
              data={data}
              keys={series.map((s) => s.id)}
              indexBy="key"
              groupMode="stacked"
              theme={LINE_THEME}
              margin={MARGIN}
              padding={dates.length > 60 ? 0.15 : 0.3}
              valueScale={{ type: "linear", min: 0, max: valueTop }}
              colors={(bar) => hexToRgba(
                series.find((s) => s.id === bar.id)?.barColor ?? "#98a2b3",
                pickOpacity(pick ?? null, "period", String(bar.indexValue)),
              )}
              borderRadius={1}
              enableLabel={false}
              enableGridX={false}
              gridYValues={4}
              axisLeft={{ tickSize: 0, tickPadding: 8, tickValues: 4, format: (v) => axisFmt(Number(v)) }}
              axisBottom={{
                tickSize: 0, tickValues,
                renderTick: (tick) => (
                  <g transform={`translate(${tick.x},${tick.y + 12})`}>
                    <text textAnchor="middle" dominantBaseline="central" style={{ fontSize: 9.5, fill: "#667085", fontFamily: "inherit" }}>
                      {periodLabel(String(tick.value), grain, multiYear)}
                    </text>
                  </g>
                ),
              }}
              onClick={onPick ? (bar) => {
                const d = String(bar.indexValue);
                onPick({ dim: "period", value: d, start: d, end: bucketEnd(d, grain), label: `Period ${periodLabel(d, grain, true)}` });
              } : undefined}
              layers={["grid", "axes", "bars", RateLines]}
              tooltip={({ indexValue }) => {
                const d = String(indexValue);
                const end = bucketEnd(d, grain);
                return (
                  <LineTooltip
                    title={periodLabel(d, grain, true)}
                    subtitle={grain === "day" ? d : `${d} → ${end}`}
                    rows={series.map((s) => {
                      const p = at.get(s.id)?.get(d);
                      return {
                        label: s.label, color: s.lineColor,
                        value: p ? fmtPct(w.rate(p)) : "No orders",
                        sub: p ? `${w.full(p.lossKg, p.lossIdr)} loss of ${w.full(p.inKg, p.inIdr)} · ${w.isIdr ? fmtKg(p.lossKg) : fmtIdr(p.lossIdr ?? 0)}` : undefined,
                      };
                    })}
                    footer={onPick ? { label: "Click", value: "list this period's orders" } : undefined}
                    nowrap
                  />
                );
              }}
              animate={false}
              role="img"
              ariaLabel="Bulk loss trend"
            />
          </div>
        </Fade>
      )}
      {!empty && (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-0.5 mt-1.5 text-[10.5px] text-slate-500" style={{ fontFamily: "Lato, sans-serif" }}>
          {series.map((s) => (
            <span key={`${s.id}-bar`} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: s.barColor }} />{s.label} loss ({lossUnitLabel})</span>
          ))}
          {series.map((s) => (
            <span key={`${s.id}-line`} className="flex items-center gap-1.5"><span className="w-3 h-[3px] rounded" style={{ background: s.lineColor }} />{s.label} loss rate</span>
          ))}
          {legendNote && <span className="text-[#98a2b3]">{legendNote}</span>}
        </div>
      )}
    </>
  );
  if (bare) return <div className="h-full flex flex-col">{content}</div>;
  return (
    <YieldCard
      title="Bulk loss trend"
      loading={loading}
      info={"• Columns = bulk loss per period\n• Line = loss rate of the period (right axis): Σ loss ÷ Σ consumption\n• All (upstream + downstream) = total loss ÷ upstream consumption, end to end\n• IDR unit: columns = loss value; line = loss value ÷ consumption value\n• Click a column to list that period's orders"}
      actions={(
        <div className="flex items-center gap-2">
          {toggle}
          <ToggleSelect options={GRAIN_CHOICES} value={grain} onChange={onGrain} ariaLabel="Time granularity" align="right" />
        </div>
      )}
    >
      {content}
    </YieldCard>
  );
}

function niceCeil(v: number) {
  const steps = [0.5, 1, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 150, 200];
  return steps.find((s) => s >= v) ?? Math.ceil(v / 50) * 50;
}
