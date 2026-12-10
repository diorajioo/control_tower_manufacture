"use client";

import { ResponsiveBar, type BarDatum } from "@nivo/bar";
import { LINE_THEME, LineTooltip, hexToRgba, type TooltipRow } from "@/components/charts/StandardLine";
import { Fade } from "@/components/ui/Fade";

// One Nivo bar for every Yield bar chart (reasons, plants, sources, distribution, monthly loss, flows):
// standard theme + LineTooltip, click = cross-filter, other items dim to 30% while one is picked,
// value labels drawn at the end of each bar / stack. Wrap in a YieldCard.

export interface BarTip { title: string; subtitle?: string; rows: TooltipRow[]; footer?: { label: string; value: string } }

export function YieldBar<D extends BarDatum>({
  data, keys, indexBy = "key", layout = "horizontal", groupMode = "stacked", height = 220,
  colorOf, tickLabel, tooltip, onClick, opacityOf, endLabel, inLabel, axisFormat, maxValue, margin, depKey, dimmed = false,
  hideCategoryAxis = false, hideValueAxis = false, padding,
}: {
  data: D[];
  keys: string[];
  indexBy?: string;
  layout?: "horizontal" | "vertical";
  groupMode?: "stacked" | "grouped";
  height?: number;
  /** Bar color for a key (series) at an index (category) */
  colorOf: (id: string, index: string, datum: D) => string;
  /** Category axis label (defaults to the index value) */
  tickLabel?: (index: string) => string;
  tooltip: (index: string, datum: D, id: string) => BarTip;
  onClick?: (index: string, datum: D, id: string) => void;
  /** 0–1 opacity per bar (cross-filter dimming) */
  opacityOf?: (index: string, id: string) => number;
  /** Label after the stack (stacked) or after each bar (grouped); null = none */
  endLabel?: (index: string, datum: D, id: string) => string | null;
  /** Text inside a segment (horizontal), drawn only when it fits; `light` = dark text on a light segment */
  inLabel?: (index: string, datum: D, id: string) => { text: string; light?: boolean } | null;
  axisFormat?: (v: number) => string;
  maxValue?: number;
  margin?: { top: number; right: number; bottom: number; left: number };
  depKey: string;
  /** Refetch in progress: keep the old bars at 45% */
  dimmed?: boolean;
  /** Single-row bars (flow / share bars) need no category or value axis */
  hideCategoryAxis?: boolean;
  hideValueAxis?: boolean;
  padding?: number;
}) {
  const horizontal = layout === "horizontal";
  const m = margin ?? (horizontal ? { top: 4, right: 92, bottom: 24, left: 128 } : { top: 18, right: 8, bottom: 28, left: 44 });
  const peak = maxValue ?? Math.max(1, ...data.map((d) =>
    groupMode === "stacked" ? keys.reduce((a, k) => a + Number(d[k] ?? 0), 0) : Math.max(...keys.map((k) => Number(d[k] ?? 0)))));
  const label = (v: string | number) => (tickLabel ? tickLabel(String(v)) : String(v));

  return (
    <Fade depKey={depKey}>
      <div style={{ height, opacity: dimmed ? 0.45 : 1, transition: "opacity 0.18s ease" }} className={onClick ? "[&_svg_rect]:cursor-pointer" : undefined}>
        <ResponsiveBar<D>
          // Nivo draws the first category of a horizontal bar at the bottom — reverse so the list reads top-down
          data={horizontal ? [...data].reverse() : data}
          keys={keys}
          indexBy={indexBy}
          layout={layout}
          groupMode={groupMode}
          innerPadding={groupMode === "grouped" ? 2 : 0}
          theme={LINE_THEME}
          margin={m}
          padding={padding ?? (horizontal ? 0.38 : 0.3)}
          valueScale={{ type: "linear", min: 0, max: maxValue ?? peak * (endLabel ? 1.18 : 1.05) }}
          colors={(bar) => hexToRgba(
            colorOf(String(bar.id), String(bar.indexValue), bar.data as D),
            opacityOf ? opacityOf(String(bar.indexValue), String(bar.id)) : 1,
          )}
          onClick={onClick ? (bar) => onClick(String(bar.indexValue), bar.data as D, String(bar.id)) : undefined}
          borderRadius={2}
          enableLabel={false}
          enableGridX={horizontal && !hideValueAxis}
          enableGridY={!horizontal && !hideValueAxis}
          gridYValues={4}
          axisLeft={horizontal ? (hideCategoryAxis ? null : {
            tickSize: 0, tickPadding: 8,
            renderTick: (tick) => (
              <g transform={`translate(${tick.x},${tick.y})`}>
                <text x={-8} textAnchor="end" dominantBaseline="middle" style={{ fontSize: 10.5, fill: "#667085", fontFamily: "inherit" }}>
                  {label(tick.value)}
                </text>
              </g>
            ),
          }) : hideValueAxis ? null : { tickSize: 0, tickPadding: 8, tickValues: 4, format: (v) => (axisFormat ? axisFormat(Number(v)) : String(v)) }}
          axisBottom={horizontal
            ? (hideValueAxis ? null : { tickSize: 0, tickPadding: 6, tickValues: 4, format: (v) => (axisFormat ? axisFormat(Number(v)) : String(v)) })
            : hideCategoryAxis ? null : {
              tickSize: 0,
              renderTick: (tick) => (
                <g transform={`translate(${tick.x},${tick.y + 12})`}>
                  <text textAnchor="middle" dominantBaseline="central" style={{ fontSize: 9.5, fill: "#667085", fontFamily: "inherit" }}>
                    {label(tick.value)}
                  </text>
                </g>
              ),
            }}
          layers={["grid", "axes", "bars", ({ bars }) => {
            if (!inLabel || !horizontal) return null;
            // ~5.6px per character at 10.5px Lato bold; skip labels that would not fit their segment
            return (
              <g style={{ pointerEvents: "none" }}>
                {bars.map((b, i) => {
                  const l = inLabel(String(b.data.indexValue), b.data.data as D, String(b.data.id));
                  if (!l || l.text.length * 5.6 + 16 > b.width) return null;
                  return (
                    <text key={i} x={b.x + 8} y={b.y + b.height / 2} dominantBaseline="middle"
                      style={{ fontSize: 10.5, fontWeight: 700, fill: l.light ? "#342900" : "#ffffff", fontFamily: "inherit", fontVariantNumeric: "tabular-nums" }}>
                      {l.text}
                    </text>
                  );
                })}
              </g>
            );
          }, ({ bars }) => {
            if (!endLabel) return null;
            // One label per stack (stacked) or per bar (grouped), at its far end
            const ends = new Map<string, { x: number; y: number; text: string }>();
            for (const b of bars) {
              const idx = String(b.data.indexValue), id = String(b.data.id);
              const key = groupMode === "stacked" ? idx : `${idx}|${id}`;
              const text = endLabel(idx, b.data.data as D, id);
              if (text == null) continue;
              const x = horizontal ? b.x + b.width : b.x + b.width / 2;
              const y = horizontal ? b.y + b.height / 2 : b.y;
              const cur = ends.get(key);
              if (!cur || (horizontal ? x > cur.x : y < cur.y)) ends.set(key, { x, y, text });
            }
            return (
              <g style={{ pointerEvents: "none" }}>
                {[...ends.entries()].map(([k, e]) => (
                  <text
                    key={k}
                    x={horizontal ? e.x + 6 : e.x}
                    y={horizontal ? e.y : e.y - 5}
                    textAnchor={horizontal ? "start" : "middle"}
                    dominantBaseline={horizontal ? "middle" : "auto"}
                    style={{ fontSize: 10, fill: "#667085", fontFamily: "inherit", fontVariantNumeric: "tabular-nums" }}
                  >
                    {e.text}
                  </text>
                ))}
              </g>
            );
          }]}
          tooltip={({ indexValue, data: d, id }) => {
            const t = tooltip(String(indexValue), d as D, String(id));
            return <LineTooltip title={t.title} subtitle={t.subtitle} rows={t.rows} footer={t.footer} nowrap />;
          }}
          animate={false}
          role="img"
          ariaLabel="Bar chart"
        />
      </div>
    </Fade>
  );
}

/** Small legend under a bar chart: colored square · name. */
export function BarLegend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 mt-1.5" style={{ fontFamily: "Lato, sans-serif" }}>
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5 text-[10.5px] text-slate-500">
          <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}
