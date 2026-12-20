"use client";

import { useEffect, useRef, useState } from "react";
import { ResponsiveBar, type BarCustomLayerProps, type BarDatum } from "@nivo/bar";
import { LINE_THEME, LineTooltip } from "@/components/charts/StandardLine";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { Fade } from "@/components/ui/Fade";
import { YieldCard, EmptyNote, Skeleton } from "@/components/yield/YieldParts";
import {
  PARETO_GROUPS, STAGE_BAR_COLORS, STAGE_COLORS, dimsKey, groupDef, type YieldPick, type YieldStage, type YieldDims,
} from "@/lib/yield/yieldFilters";
import { fmtIdrFull, fmtInt, fmtKg, fmtPct, idrScale } from "@/lib/yield/yieldFormat";
import { useWeight, useYieldPareto, useYieldProducts, type YieldPageFilters } from "@/components/yield/useYield";

// Loss Pareto (Upstream / Downstream tabs) and Loss by product (Downstream) — CT Manufacturing Reference, 2026-12-14.
// Pareto: columns = Σ loss per group, largest first (top 10 + Others), line = cumulative share of the stage loss on the
// right axis, dashed line = 80%. Click a column → the tab's order list shows that group's orders (pick dim "group").

type Row = BarDatum & { key: string; loss: number };
const MARGIN = { top: 18, right: 46, bottom: 66, left: 56 };
const LABEL_LINES = 4;

/** Split a label into lines of at most `max` characters (words kept whole when they fit); the last line ends in … when cut. */
function wrapLabel(text: string, max: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    for (let part = w; part; ) {
      const room = cur ? max - cur.length - 1 : max;
      if (part.length <= room) { cur = cur ? `${cur} ${part}` : part; part = ""; }
      else if (!cur && part.length > max) { lines.push(part.slice(0, max)); part = part.slice(max); }
      else { lines.push(cur); cur = ""; }
    }
  }
  if (cur) lines.push(cur);
  if (lines.length <= LABEL_LINES) return lines;
  const kept = lines.slice(0, LABEL_LINES);
  kept[LABEL_LINES - 1] = `${kept[LABEL_LINES - 1].slice(0, Math.max(1, max - 1))}…`;
  return kept;
}
const OTHERS_COLOR = "#d0d5dd";
const FLOW_CHOICES = [{ key: "", label: "All" }, { key: "DIRECT", label: "DIRECT" }, { key: "REFILL", label: "REFILL" }] as const;

export function LossParetoCard({ stage, filters, dims, pick, onPick }: {
  stage: YieldStage; filters: YieldPageFilters; dims: YieldDims; pick: YieldPick | null; onPick: (p: YieldPick) => void;
}) {
  const w = useWeight();
  const groups = PARETO_GROUPS[stage];
  const [group, setGroup] = useState(groups[0].key);
  const [flow, setFlow] = useState<"" | "DIRECT" | "REFILL">("");
  const measure = w.isIdr ? "idr" : "kg";
  const { data, loading } = useYieldPareto(stage, filters, dims, group, stage === "downstream" ? flow : "", measure);
  const mOf = (r: { lossKg: number; lossIdr: number }) => (w.isIdr ? r.lossIdr : r.lossKg);
  // Column width → characters per label line (~5.2 px per character at 9.5 px)
  const plotRef = useRef<HTMLDivElement>(null);
  const [plotW, setPlotW] = useState(900);
  useEffect(() => {
    const el = plotRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setPlotW(e.contentRect.width - MARGIN.left - MARGIN.right));
    ro.observe(el);
    return () => ro.disconnect();
  }, [data]);
  const g = groupDef(stage, group)!;
  const barColor = STAGE_BAR_COLORS[stage], lineColor = STAGE_COLORS[stage];

  const rows = data?.rows ?? [];
  const total = data ? mOf(data) : 0;
  const pct = (v: number) => (total > 0 ? (v / total) * 100 : 0);
  const pts = rows.map((r, i) => ({ ...r, share: pct(mOf(r)), cum: pct(rows.slice(0, i + 1).reduce((a, x) => a + mOf(x), 0)) }));
  const chartData: Row[] = pts.map((p) => ({ key: p.key, loss: w.lossVal(p.lossKg, p.lossIdr) }));
  const maxV = Math.max(1e-9, ...chartData.map((d) => d.loss));
  const valueTop = maxV * 1.15;
  // IDR: one scale (K / M / bn) for the whole chart
  const idr = idrScale(maxV);
  const sc = (v: number) => (w.isIdr ? v / idr.div : v);
  const dec = w.isIdr ? (sc(maxV) >= 100 ? 0 : 1) : w.unit === "kg" ? 0 : maxV >= 10 ? 1 : 2;
  const num = (v: number) => sc(v).toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const lossUnitLabel = w.isIdr ? `Rp${idr.suffix ? " " + idr.suffix : ""}` : w.unit;
  const n80 = pts.findIndex((p) => p.cum >= 80) + 1;
  const charsPerLine = Math.max(6, Math.floor((plotW / Math.max(1, pts.length)) * 0.92 / 5.2));
  const picked = (k: string) => pick?.dim === "group" && pick.group === group ? (pick.value === k ? 1 : 0.3) : 1;

  const Overlay = ({ xScale, innerHeight, innerWidth }: BarCustomLayerProps<Row>) => {
    const band = (xScale as unknown as { bandwidth: () => number }).bandwidth();
    const x = (k: string) => (xScale as unknown as (v: string) => number)(k) + band / 2;
    const yC = (c: number) => innerHeight * (1 - c / 100);
    const yV = (v: number) => innerHeight * (1 - v / valueTop);
    const text = { fontSize: 9.5, fontFamily: "inherit", fontVariantNumeric: "tabular-nums" as const };
    return (
      <g style={{ pointerEvents: "none" }}>
        <line x1={0} x2={innerWidth} y1={yC(80)} y2={yC(80)} stroke="#d92d20" strokeWidth={1} strokeDasharray="5 3" opacity={0.6} />
        <text x={innerWidth - 4} y={yC(80) - 4} textAnchor="end" style={{ ...text, fontSize: 9, fill: "#d92d20", opacity: 0.8 }}>80%</text>
        {chartData.map((d) => (
          <text key={`v-${d.key}`} x={x(d.key)} y={yV(d.loss) - 4} textAnchor="middle" style={{ ...text, fill: "#475467", fontWeight: 700 }}>{num(d.loss)}</text>
        ))}
        <path d={pts.map((p, i) => `${i ? "L" : "M"}${x(p.key).toFixed(1)},${yC(p.cum).toFixed(1)}`).join(" ")} fill="none" stroke={lineColor} strokeWidth={2} strokeLinejoin="round" />
        {pts.map((p) => <circle key={`c-${p.key}`} cx={x(p.key)} cy={yC(p.cum)} r={2.5} fill="white" stroke={lineColor} strokeWidth={1.5} />)}
        {[0, 25, 50, 75, 100].map((t) => (
          <text key={t} x={innerWidth + 8} y={yC(t)} dominantBaseline="middle" style={{ ...text, fontSize: 10, fill: "#a0a6b1" }}>{t}%</text>
        ))}
      </g>
    );
  };

  const flowNote = stage === "downstream" && flow ? ` · ${flow}` : "";
  return (
    <YieldCard
      title="Loss Pareto" loading={loading}
      info={"Which groups make most of the loss:\n• Columns = bulk loss per group, largest first (top 10, the rest in Others)\n• Line = cumulative share of the stage loss (right axis)\n• Dashed line = 80% of the loss\n• Hover a column for loss, share and loss rate; click it to list its orders"}
      actions={(
        <div className="flex items-center gap-3 flex-wrap justify-end">
          {stage === "downstream" && (
            <SegmentedToggle<"" | "DIRECT" | "REFILL"> ariaLabel="Packing type" value={flow} onChange={setFlow}
              options={FLOW_CHOICES.map((f) => ({ key: f.key, label: f.label }))} />
          )}
          <div className="flex items-center gap-1.5">
            <span className="text-[9.5px] font-bold uppercase tracking-[0.06em] text-[#98a2b3]">Group by</span>
            <SegmentedToggle<string> ariaLabel="Group by" value={group} onChange={setGroup} options={groups.map((x) => ({ key: x.key, label: x.label }))} />
          </div>
        </div>
      )}
    >
      {rows.length === 0 ? (loading ? <Skeleton height={300} /> : <EmptyNote height={300} />) : (
        <Fade depKey={`${group}|${flow}|${w.mode}|${filters.plant}|${filters.period}|${filters.startDate}|${filters.endDate}|${dimsKey(dims)}|${rows.map((r) => r.key).join(",")}`}>
          <div ref={plotRef} style={{ height: 320, opacity: loading ? 0.45 : 1, transition: "opacity 0.18s ease" }} className="[&_svg_rect]:cursor-pointer">
            <ResponsiveBar<Row>
              data={chartData} keys={["loss"]} indexBy="key" theme={LINE_THEME} margin={MARGIN} padding={0.38}
              valueScale={{ type: "linear", min: 0, max: valueTop }}
              colors={(bar) => {
                const p = pts.find((x) => x.key === String(bar.indexValue));
                const base = p?.others ? OTHERS_COLOR : barColor;
                return picked(String(bar.indexValue)) < 1 ? `${base}55` : base;
              }}
              borderRadius={1} enableLabel={false} enableGridX={false} gridYValues={4}
              axisLeft={{ tickSize: 0, tickPadding: 8, tickValues: 4, format: (v) => `${num(Number(v))}${w.isIdr ? "" : w.unit === "t" ? " t" : ""}` }}
              axisBottom={{
                tickSize: 0,
                renderTick: (tick) => {
                  const s = String(tick.value);
                  return (
                    <g transform={`translate(${tick.x},${tick.y + 12})`}>
                      <title>{s}</title>
                      <text textAnchor="middle" style={{ fontSize: 9.5, fill: "#667085", fontFamily: "inherit" }}>
                        {wrapLabel(s, charsPerLine).map((l, i) => <tspan key={i} x={0} dy={i === 0 ? 0 : 11.5}>{l}</tspan>)}
                      </text>
                    </g>
                  );
                },
              }}
              onClick={(bar) => {
                const p = pts.find((x) => x.key === String(bar.indexValue));
                if (!p || p.others) return;
                const pf = stage === "downstream" && flow ? flow : undefined; // Pareto's DIRECT / REFILL toggle travels with the click
                onPick({ dim: "group", group, value: p.key, flow: pf, label: `${g.label}: ${p.key}${pf ? ` · ${pf}` : ""}` });
              }}
              layers={["grid", "axes", "bars", Overlay]}
              tooltip={({ indexValue }) => {
                const p = pts.find((x) => x.key === String(indexValue));
                if (!p) return null;
                return (
                  <LineTooltip
                    title={p.key} subtitle={`${g.label}${flowNote}`}
                    rows={[
                      { label: "Loss", color: p.others ? OTHERS_COLOR : barColor, value: fmtKg(p.lossKg), sub: w.isIdr ? undefined : `${p.share.toFixed(1)}% of the stage loss` },
                      { label: "Value", value: fmtIdrFull(p.lossIdr), sub: w.isIdr ? `${p.share.toFixed(1)}% of the stage loss value` : undefined },
                      { label: "Cumulative", color: lineColor, value: `${p.cum.toFixed(1)}%` },
                      { label: "Loss rate", value: fmtPct(w.rate(p)), sub: `${w.full(p.lossKg, p.lossIdr)} of ${w.full(p.inKg, p.inIdr)} · ${fmtInt(p.orders)} orders` },
                    ]}
                    footer={p.others ? undefined : { label: "Click", value: "list these orders" }}
                    nowrap
                  />
                );
              }}
              animate={false} role="img" ariaLabel="Loss Pareto"
            />
          </div>
        </Fade>
      )}
      {rows.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-0.5 mt-1.5 text-[10.5px] text-slate-500" style={{ fontFamily: "Lato, sans-serif" }}>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: barColor }} />Loss ({lossUnitLabel})</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-[3px] rounded" style={{ background: lineColor }} />Cumulative % of loss{w.isIdr ? " value" : ""}</span>
          <span className="text-[#98a2b3]">{n80 > 0 ? `${n80} of ${fmtInt(data?.groups ?? 0)} ${g.label.toLowerCase()} values make 80% of the loss${w.isIdr ? " value" : ""}` : ""}</span>
        </div>
      )}
    </YieldCard>
  );
}

// ── Loss by product (downstream) ──────────────────────────────────────────────

const PRODUCT_GROUPS = PARETO_GROUPS.downstream.filter((x) => x.key !== "line");

export function LossByProductCard({ filters, dims }: { filters: YieldPageFilters; dims: YieldDims }) {
  const w = useWeight();
  const [group, setGroup] = useState(PRODUCT_GROUPS[0].key);
  const { data, loading } = useYieldProducts(filters, dims, group, w.isIdr ? "idr" : "kg");
  const mOf = (c: { lossKg: number; lossIdr: number }) => (w.isIdr ? c.lossIdr : c.lossKg);
  const idrS = idrScale(Math.max(0, ...(data?.rows ?? []).map((r) => r.total.lossIdr)));
  const lossTxt = (c: { lossKg: number; lossIdr: number }) => (w.isIdr
    ? (c.lossIdr / idrS.div).toLocaleString("en-US", { minimumFractionDigits: idrS.d, maximumFractionDigits: idrS.d })
    : w.num(c.lossKg, w.unit === "t" ? 1 : 0));
  const lossHead = w.isIdr ? `Rp${idrS.suffix ? " " + idrS.suffix : ""}` : w.unit;
  const g = groupDef("downstream", group)!;
  const rows = data?.rows ?? [];
  const maxLoss = Math.max(1e-9, ...rows.map((r) => mOf(r.total)));
  const th = "px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-[0.04em] text-slate-500 whitespace-nowrap";
  const td = "px-2.5 py-1.5 tabular-nums whitespace-nowrap";
  const rate = (c: { lossKg: number; inKg: number; lossIdr: number; inIdr: number }) => (c.inKg > 0 ? fmtPct(w.rate(c), 2) : "–");
  const cells = (c: { orders: number; lossKg: number; lossIdr: number; inKg: number; inIdr: number }) => (
    <>
      <td className={`${td} text-right border-l border-[#EBEBEB]`}>{c.orders ? fmtInt(c.orders) : "–"}</td>
      <td className={`${td} text-right`} title={c.orders ? fmtIdrFull(c.lossIdr) : undefined}>{c.orders ? lossTxt(c) : "–"}</td>
      <td className={`${td} text-right`}>{c.orders ? rate(c) : "–"}</td>
    </>
  );
  return (
    <YieldCard
      title="Loss by product" loading={loading}
      info={"Bulk loss per product attribute of the FG order:\n• Loss = Σ loss of the FG orders; rate = Σ loss ÷ Σ consumption\n• DIRECT and REFILL side by side, then the total\n• Sorted by total loss, largest first"}
      actions={(
        <div className="flex items-center gap-1.5">
          <span className="text-[9.5px] font-bold uppercase tracking-[0.06em] text-[#98a2b3]">Group by</span>
          <SegmentedToggle<string> ariaLabel="Group by" value={group} onChange={setGroup} options={PRODUCT_GROUPS.map((x) => ({ key: x.key, label: x.label }))} />
        </div>
      )}
    >
      {rows.length === 0 ? (loading ? <Skeleton height={220} /> : <EmptyNote height={160} />) : (
        <Fade depKey={`${group}|${w.mode}|${filters.plant}|${filters.period}|${filters.startDate}|${filters.endDate}|${dimsKey(dims)}|${rows.length}|${rows[0]?.key}`}>
          <div className="max-h-[440px] overflow-auto rounded-md border border-[#EBEBEB]" style={{ opacity: loading ? 0.45 : 1, transition: "opacity 0.18s ease", fontFamily: "Lato, sans-serif" }}>
            <table className="w-full text-[11.5px] text-[#2A3D4A]">
              <thead className="sticky top-0 bg-[#F7F8FA] z-[1]">
                <tr>
                  <th rowSpan={2} className={`${th} text-left`}>{g.label}</th>
                  <th colSpan={3} className={`${th} text-center border-l border-[#EBEBEB]`} style={{ color: "#b45309" }}>DIRECT</th>
                  <th colSpan={3} className={`${th} text-center border-l border-[#EBEBEB]`} style={{ color: "#57534e" }}>REFILL</th>
                  <th colSpan={2} className={`${th} text-center border-l border-[#EBEBEB]`}>Total</th>
                </tr>
                <tr>
                  {["DIRECT", "REFILL"].flatMap((f) => [
                    <th key={`${f}-o`} className={`${th} text-right border-l border-[#EBEBEB]`}>FG orders</th>,
                    <th key={`${f}-l`} className={`${th} text-right`}>Loss ({lossHead})</th>,
                    <th key={`${f}-r`} className={`${th} text-right`}>Rate</th>,
                  ])}
                  <th className={`${th} text-left border-l border-[#EBEBEB]`}>Loss ({lossHead})</th>
                  <th className={`${th} text-right`}>Rate</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} className="border-t border-[#F0F1F3] hover:bg-[#F8FAFC]">
                    <td className={`${td} max-w-[260px] truncate`} title={r.key}>{r.key}</td>
                    {cells(r.direct)}
                    {cells(r.refill)}
                    <td className={`${td} border-l border-[#EBEBEB]`}>
                      <span className="inline-block h-2 rounded-sm align-middle mr-1.5" style={{ width: `${Math.max(2, (mOf(r.total) / maxLoss) * 90)}px`, background: "#b45309" }} />
                      {lossTxt(r.total)}
                    </td>
                    <td className={`${td} text-right`}>{rate(r.total)}</td>
                  </tr>
                ))}
                {data && (
                  <tr className="border-t-2 border-[#EBEBEB] font-bold bg-white sticky bottom-0">
                    <td className={td}>All</td>
                    {cells(data.total.direct)}
                    {cells(data.total.refill)}
                    <td className={`${td} border-l border-[#EBEBEB]`}>{lossTxt(data.total.total)}</td>
                    <td className={`${td} text-right`}>{rate(data.total.total)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[10.5px] text-[#98a2b3]">
            From the FG order. Sorted by total loss{w.isIdr ? " value" : ""}{data && data.groups > rows.length ? ` · top ${rows.length} of ${fmtInt(data.groups)} ${g.label.toLowerCase()} values; All = every order in the filters` : ""}.
          </p>
        </Fade>
      )}
    </YieldCard>
  );
}
