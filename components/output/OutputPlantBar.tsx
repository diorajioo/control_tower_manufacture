"use client";

import { useMemo } from "react";
import { Spinner, refetchStyle } from "@/components/ui/Loading";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { useT } from "@/lib/ui/i18n";
import { Fade } from "@/components/ui/Fade";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { LineTooltip, LINE_THEME, hexToRgba } from "@/components/charts/StandardLine";
import { PLANT_COLORS } from "@/lib/ui/chartConfig";
import { LAST_YEAR_BAR_COLOR, YOY_OPTIONS, yoyChange } from "@/components/output/OutputTrendChart";
import { pickOpacity, type OutputPick } from "@/components/output/outputPick";
import { ResponsiveBar } from "@nivo/bar";

// ── OutputPlantBar ────────────────────────────────────────────────────────────
// Horizontal bar: output qty per plant, follows the FG/Bulk toggle and cross-filter.
// Clicking a bar picks that plant; every other Output chart on the page filters to it.

export function OutputPlantBar({ data, prev, yoy, onYoy, loading, metric, pick, onPick }: {
  data: { name: string; qty: number }[];
  /** vs Last year: per plant, same filters one year back (null while off / loading) */
  prev: { name: string; qty: number }[] | null;
  yoy: "off" | "yoy";
  onYoy: (v: "off" | "yoy") => void;
  loading: boolean;
  metric: "fg" | "bulk";
  pick: OutputPick | null;
  onPick: (p: OutputPick) => void;
}) {
  const { t } = useT();
  const unit = metric === "bulk" ? "kg" : "pcs";
  const showYoy = yoy === "yoy";
  const prevMap = useMemo(() => new Map((prev ?? []).map((d) => [d.name, d.qty])), [prev]);
  const noPrev = showYoy && prev != null && !(prev ?? []).some((d) => d.qty > 0);
  // Plants with output this period, plus (vs Last year) plants that only had output last year
  const sorted = useMemo(() => {
    const cur = data.filter((d) => d.qty > 0);
    const only = showYoy ? (prev ?? []).filter((d) => d.qty > 0 && !cur.some((c) => c.name === d.name)).map((d) => ({ name: d.name, qty: 0 })) : [];
    return [...cur, ...only].sort((a, b) => b.qty - a.qty || (prevMap.get(b.name) ?? 0) - (prevMap.get(a.name) ?? 0));
  }, [data, prev, prevMap, showYoy]);
  const colorMap = useMemo(
    () => new Map(sorted.map((d, i) => [d.name, PLANT_COLORS[i % PLANT_COLORS.length] as string])),
    [sorted],
  );
  const fmtVal = (v: number) =>
    v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M`
    : v >= 1_000   ? `${(v / 1_000).toFixed(0)}K`
    : String(Math.round(v));
  const maxQty = sorted.reduce((m, d) => Math.max(m, d.qty, showYoy ? prevMap.get(d.name) ?? 0 : 0), 1);

  return (
    // Height follows the row (= the Output Trend card next to it); the plot fills what is left under the title
    <div className="rounded-lg border border-[#EBEBEB] bg-white p-4 h-full flex flex-col" style={{ fontFamily: "Lato, sans-serif" }}>
      <div className="flex items-center gap-1.5 mb-3">
        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Output per Plant</p>
        {loading && <Spinner />}
        <span className="flex-1" />
        <InfoTooltip
          text={`${metric === "bulk" ? "Bulk accepted (kg)" : "FG released (pcs)"} per plant in the selected period. Click a bar to filter all charts to that plant.`}
          size={13} width={240}
        />
        <SegmentedToggle<"off" | "yoy"> ariaLabel="Compare with last year" options={YOY_OPTIONS(t)} value={yoy} onChange={onYoy} />
      </div>
      {loading && sorted.length === 0 ? (
        <div className="flex-1 min-h-[240px] rounded bg-[#f9fafb] animate-pulse" />
      ) : sorted.length === 0 ? (
        <div className="flex-1 min-h-[240px] flex items-center justify-center">
          <p className="text-[11px] text-[#98a2b3]">No plant data for the selected period</p>
        </div>
      ) : (
        <Fade depKey={`${metric}|${yoy}|${sorted.map((d) => d.name + d.qty).join(",")}|${pick?.dim}:${pick?.value}`}>
          <div className="flex-1 min-h-[240px]" style={refetchStyle(loading)}>
            <ResponsiveBar
              data={sorted.map((d) => ({ plant: d.name, Qty: d.qty, LastYear: prevMap.get(d.name) ?? 0 }))}
              keys={showYoy ? ["Qty", "LastYear"] : ["Qty"]}
              groupMode="grouped"
              innerPadding={showYoy ? 2 : 0}
              indexBy="plant"
              layout="horizontal"
              theme={LINE_THEME}
              margin={{ top: 8, right: 76, bottom: 32, left: 64 }}
              padding={showYoy ? 0.3 : 0.42}
              colors={(bar) => hexToRgba(
                bar.id === "LastYear" ? LAST_YEAR_BAR_COLOR : colorMap.get(bar.indexValue as string) ?? "#1E4076",
                pickOpacity(pick, "plant", bar.indexValue as string),
              )}
              onClick={(bar) => onPick({ dim: "plant", value: bar.indexValue as string, label: `Plant: ${bar.indexValue}` })}
              borderRadius={2}
              enableLabel={false}
              enableGridX={true}
              enableGridY={false}
              valueScale={{ type: "linear", min: 0, max: maxQty * 1.3 }}
              axisLeft={{
                tickSize: 0, tickPadding: 8,
                renderTick: (tick) => (
                  <g transform={`translate(${tick.x},${tick.y})`}>
                    <text textAnchor="end" dominantBaseline="middle"
                      style={{ fontSize: 10.5, fill: "#667085", fontFamily: "inherit" }}>
                      {String(tick.value)}
                    </text>
                  </g>
                ),
              }}
              axisBottom={{ tickSize: 0, tickPadding: 6, format: (v) => fmtVal(Number(v)) }}
              layers={["grid", "axes", "bars", ({ bars: nivoBar }) => (
                <g>
                  {nivoBar.map((b, i) => {
                    const last = b.data.id === "LastYear";
                    const v = Number(b.data.value ?? 0);
                    if (last && !prevMap.has(String(b.data.indexValue))) return null;
                    return (
                      <text
                        key={i}
                        x={b.x + b.width + 6}
                        y={b.y + b.height / 2}
                        dominantBaseline="middle"
                        style={{ fontSize: last ? 9.5 : 10.5, fill: last ? "#98a2b3" : "#667085", fontFamily: "inherit", fontVariantNumeric: "tabular-nums" }}
                      >
                        {fmtVal(v)}
                      </text>
                    );
                  })}
                </g>
              )]}
              tooltip={({ indexValue, data: d }) => (
                <LineTooltip
                  title={String(indexValue)}
                  rows={[
                    { label: "Output", value: Math.round(d.Qty as number).toLocaleString("en-US"), unit },
                    ...(showYoy ? [
                      prevMap.has(String(indexValue))
                        ? { label: t("chart_last_year"), color: LAST_YEAR_BAR_COLOR, value: Math.round(d.LastYear as number).toLocaleString("en-US"), unit }
                        : { label: t("chart_last_year"), color: LAST_YEAR_BAR_COLOR, value: t("empty_no_data") },
                      ...(yoyChange(d.Qty as number, prevMap.get(String(indexValue))) ? [{ label: t("yoy_change"), value: yoyChange(d.Qty as number, prevMap.get(String(indexValue)))! }] : []),
                    ] : []),
                  ]}
                />
              )}
              animate={false}
            />
          </div>
        </Fade>
      )}
      {showYoy && !loading && sorted.length > 0 && (
        <p className="mt-1 text-center text-[10.5px] text-[#98a2b3]">
          {noPrev ? t("yoy_no_prev") : (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: LAST_YEAR_BAR_COLOR }} />
              {t("chart_last_year")}
            </span>
          )}
        </p>
      )}
    </div>
  );
}
