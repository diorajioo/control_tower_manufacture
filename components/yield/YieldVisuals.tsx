"use client";

import { useEffect, useRef, useState } from "react";
import { YieldBar, BarLegend } from "@/components/yield/YieldBar";
import { LineTooltip } from "@/components/charts/StandardLine";
import { FloatingTooltip } from "@/components/ui/FloatingTooltip";
import { Fade } from "@/components/ui/Fade";
import { YieldCard, EmptyNote, Skeleton } from "@/components/yield/YieldParts";
import { YieldTable, type YieldCol, type YieldSort } from "@/components/yield/YieldTable";
import {
  FALLBACK_COLOR, LOSS_REASONS, NAVY, RATE_BUCKETS, orderTypeLabel, pickOpacity, plantLabel, reasonOf,
  type YieldPick, type YieldStage,
} from "@/lib/yield/yieldFilters";
import { fmtIdrFull, fmtInt, fmtKg, fmtPct, share } from "@/lib/yield/yieldFormat";
import type { YieldBucketRow, YieldGroupRow, YieldOrderRow } from "@/lib/queries/yield";
import { useWeight, type OrdersData, type OrdersQuery } from "@/components/yield/useYield";

// Visuals shared by the Yield tabs (layout of the "CT Manufacturing Reference" Yield page).
// Every clickable chart calls onPick: the tab's order list shows only those orders.

type OnPick = (p: YieldPick) => void;

// ── Where the bulk goes ───────────────────────────────────────────────────────

/** idr = loss value of the segment (only the loss segment has one) */
export interface FlowSegment { key: string; label: string; kg: number; color: string; light?: boolean; note?: string; idr?: number }
export interface FlowSection {
  id: string; stage: YieldStage; band: string; inKg: number; lossKg: number;
  /** Loss value (IDR) of the stage / packing type; inIdr = consumption value (consumption × bulk price per gram) */
  lossIdr?: number; inIdr?: number;
  /** Consumption split, e.g. ready for packing · samples · loss */
  segments: FlowSegment[];
  reasons: Record<string, number>;
  /** Loss value per reason (IDR) */
  reasonsIdr?: Record<string, number>;
}

/** One block per stage / packing type: consumption = 100% split, then the loss split by loss tree (hover = definition). */
export function WhereBulkGoesCard({ title, hint, sections, loading, pick, onPick, note }: {
  title: string; hint: string; sections: FlowSection[]; loading: boolean; pick?: YieldPick | null; onPick?: OnPick; note?: string;
}) {
  const w = useWeight();
  return (
    <YieldCard title={title} hint={hint} loading={loading}>
      {sections.length === 0 ? (loading ? <Skeleton height={160} /> : <EmptyNote height={120} />) : (
        <div className="flex flex-col">
          {sections.map((s, si) => {
            // IDR mode: % of consumption VALUE (loss value ÷ consumption value)
            const loss = w.isIdr ? share(s.lossIdr ?? 0, s.inIdr ?? 0) : share(s.lossKg, s.inKg);
            const ofIn = (kg: number, idr: number) => (w.isIdr ? share(idr, s.inIdr ?? 0) : share(kg, s.inKg));
            // Main bar in IDR mode: the loss segment takes its value share; the other segments (no value of their own)
            // split the rest by weight
            const restKg = s.segments.filter((g) => g.idr == null).reduce((a, g) => a + g.kg, 0);
            const segShare = (g: FlowSegment) => (!w.isIdr ? share(g.kg, s.inKg)
              : g.idr != null ? share(g.idr, s.inIdr ?? 0) : (restKg > 0 ? (g.kg / restKg) * (100 - loss) : 0));
            // Loss tree: in IDR mode the parts are sized and ranked by loss value (share of loss value)
            const reasons = LOSS_REASONS[s.stage].map((r) => ({ ...r, kg: s.reasons[r.key] ?? 0, idr: s.reasonsIdr?.[r.key] ?? 0 }))
              .map((r) => ({ ...r, m: w.isIdr ? r.idr : r.kg })).filter((r) => r.kg > 0).sort((a, b) => b.m - a.m);
            const lossM = w.isIdr ? (s.lossIdr ?? 0) : s.lossKg;
            const main = { key: "main", ...Object.fromEntries(s.segments.map((g) => [g.key, segShare(g)])) } as { key: string } & Record<string, number | string>;
            const tree = { key: "tree", ...Object.fromEntries(reasons.map((r) => [r.key, share(r.m, lossM)])) } as { key: string } & Record<string, number | string>;
            return (
              // Each stage / packing type is its own block: a text heading (not a bar, so it is not read as data) and a divider
              <section key={s.id} aria-label={s.band} className={`flex flex-col gap-1.5 ${si > 0 ? "mt-4 pt-4 border-t border-[#EBEBEB]" : ""}`}>
                <p className="flex items-center gap-2 text-[12px] text-[#475467]">
                  <span className="w-1 h-4 rounded-full" style={{ background: s.stage === "upstream" ? NAVY : "#b45309" }} aria-hidden />
                  <b className="text-[#101828]">{s.band.split(" · ")[0]}</b>
                  <span className="tabular-nums">{s.band.split(" · ").slice(1).join(" · ")}</span>
                </p>
                <YieldBar
                  data={[main]} keys={s.segments.map((g) => g.key)} height={36} maxValue={100} padding={0.05}
                  hideCategoryAxis hideValueAxis margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
                  depKey={`${s.id}|${s.inKg}|${s.lossKg}|${w.mode}`} dimmed={loading}
                  colorOf={(id) => s.segments.find((g) => g.key === id)?.color ?? "#98a2b3"}
                  inLabel={(_, __, id) => {
                    const g = s.segments.find((x) => x.key === id);
                    if (!g) return null;
                    const amount = g.idr != null ? w.loss(g.kg, g.idr) : w.isIdr ? "" : w.fmt(g.kg);
                    return { text: `${g.label}${amount ? " " + amount : ""} · ${segShare(g).toFixed(2)}%`, light: g.light };
                  }}
                  tooltip={(_, __, id) => {
                    const g = s.segments.find((x) => x.key === id);
                    return {
                      title: g?.label ?? id,
                      subtitle: g?.note,
                      rows: [
                        { label: "Weight", color: g?.color, value: fmtKg(g?.kg ?? 0) },
                        ...(g?.idr != null ? [{ label: "Value", value: fmtIdrFull(g.idr) }] : []),
                        { label: w.isIdr ? "Share of consumption value" : "Share of consumption", value: `${g ? segShare(g).toFixed(2) : "0.00"}%` },
                      ],
                    };
                  }}
                />
                {s.lossKg > 0 && (
                  <>
                    <p className="text-[11px] text-[#475467] mt-1">
                      Loss <b className="tabular-nums">{w.loss(s.lossKg, s.lossIdr)} · {loss.toFixed(2)}%</b> of consumption{w.isIdr ? " value" : ""}, split by loss tree{w.isIdr ? " (by value)" : ""}
                    </p>
                    <YieldBar
                      data={[tree]} keys={reasons.map((r) => r.key)} height={26} maxValue={100} padding={0.05}
                      hideCategoryAxis hideValueAxis margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
                      depKey={`${s.id}|tree|${w.mode}|${reasons.map((r) => r.m.toFixed(0)).join(",")}`} dimmed={loading}
                      colorOf={(id) => reasonOf(s.stage, id)?.color ?? "#98a2b3"}
                      opacityOf={(_, id) => (pick?.dim === "reason" && pick.flow && pick.flow !== s.id ? 0.3 : pickOpacity(pick ?? null, "reason", id))}
                      onClick={onPick ? (_, __, id) => {
                        // Per-packing-type sections (Downstream: id DIRECT / REFILL) keep their packing type in the pick
                        const flow = s.id === "DIRECT" || s.id === "REFILL" ? s.id : undefined;
                        onPick({ dim: "reason", value: id, flow, label: `${flow ? `${flow} · ` : ""}${reasonOf(s.stage, id)?.label ?? id}` });
                      } : undefined}
                      inLabel={(_, d, id) => (Number(d[id]) >= 8 ? { text: `${reasonOf(s.stage, id)?.label} ${Number(d[id]).toFixed(1)}%`, light: id === "overfill" } : null)}
                      tooltip={(_, __, id) => {
                        const r = reasonOf(s.stage, id), kg = s.reasons[id] ?? 0, idr = s.reasonsIdr?.[id] ?? 0;
                        return {
                          title: r?.label ?? id,
                          subtitle: r?.desc,
                          rows: [
                            { label: "Loss", color: r?.color, value: fmtKg(kg) },
                            { label: "Value", value: fmtIdrFull(idr) },
                            { label: w.isIdr ? "Share of consumption value" : "Share of consumption", value: `${ofIn(kg, idr).toFixed(2)}%` },
                            { label: w.isIdr ? "Share of stage loss value" : "Share of stage loss", value: `${share(w.isIdr ? idr : kg, w.isIdr ? (s.lossIdr ?? 0) : s.lossKg).toFixed(1)}%`, sub: r?.formula },
                          ],
                          footer: onPick ? { label: "Click", value: "list these orders" } : undefined,
                        };
                      }}
                    />
                    <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[10.5px] text-[#475467]" style={{ fontFamily: "Lato, sans-serif" }}>
                      {reasons.map((r) => (
                        <span key={r.key} className="flex items-center gap-1.5 tabular-nums">
                          <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: r.color }} />
                          {r.label} <b>{ofIn(r.kg, r.idr).toFixed(2)}%</b>
                          <span className="text-[#98a2b3]">({w.loss(r.kg, r.idr)} · {share(r.m, lossM).toFixed(1)}% of loss{w.isIdr ? " value" : ""})</span>
                        </span>
                      ))}
                    </div>
                  </>
                )}
              </section>
            );
          })}
          {note && <p className="mt-4 text-[10.5px] text-[#98a2b3]">{note}</p>}
        </div>
      )}
    </YieldCard>
  );
}

// ── Loss rate by plant ────────────────────────────────────────────────────────

export interface PlantSeries { id: string; label: string; color: string; rows: YieldGroupRow[]; total: { inKg: number; lossKg: number; lossIdr?: number; inIdr?: number } }

export function PlantRateCard({ series, loading, pick, onPick }: {
  series: PlantSeries[]; loading: boolean; pick?: YieldPick | null; onPick?: OnPick;
}) {
  // Reference layout: one row per plant, one bar column per series (stage or packing type), "no orders" where a
  // plant has none, the "All plants" total as the last row. Bars share one scale (largest rate = 65% of the column, so its label still fits).
  const ALL = "All plants", NOT_SET = "(Not set)";
  const [tip, setTip] = useState<{ p: string; x: number; y: number } | null>(null);
  const found = [...new Set(series.flatMap((s) => s.rows.map((r) => r.key)))];
  const plants = [...found.filter((p) => p !== NOT_SET).sort(), ...(found.includes(NOT_SET) ? [NOT_SET] : [])];
  const byId = new Map(series.map((s) => [s.id, new Map(s.rows.map((r) => [r.key, r]))]));
  const rowOf = (id: string, p: string) => {
    const s = series.find((x) => x.id === id);
    return p === ALL ? (s && s.total.inKg > 0 ? { orders: 0, ...s.total } : undefined) : byId.get(id)?.get(p);
  };
  // "All plants" only adds something when there is more than one plant to sum
  const keys = plants.length > 1 ? [...plants, ALL] : plants;
  const w = useWeight();
  const rateAt = (id: string, p: string) => { const r = rowOf(id, p); return r ? w.rate(r) : null; };
  const maxRate = Math.max(1e-9, ...keys.flatMap((p) => series.map((s) => rateAt(s.id, p) ?? 0)));
  const cols = `100px repeat(${series.length}, minmax(0, 1fr))`;
  const canPick = (p: string) => !!onPick && p !== ALL && p !== NOT_SET;
  return (
    <YieldCard title="Loss rate by plant" hint={`Σ loss ÷ Σ consumption per plant (the order's factory)${onPick ? " · click a plant to list its orders" : ""}`} loading={loading}>
      {plants.length === 0 ? (loading ? <Skeleton height={180} /> : <EmptyNote height={180} />) : (
        <Fade depKey={`${series.map((s) => `${s.id}:${s.total.lossKg.toFixed(0)}:${s.total.inKg.toFixed(0)}`).join(",")}|${keys.join(",")}|${w.mode}`}>
          <div className="flex flex-col gap-2 text-[11.5px] text-[#344054]" style={{ fontFamily: "Lato, sans-serif", opacity: loading ? 0.45 : 1, transition: "opacity 0.18s ease" }}
            role="table" aria-label="Loss rate by plant">
            <div role="row" className="grid gap-3 items-center text-[10px] font-bold uppercase tracking-[0.06em]" style={{ gridTemplateColumns: cols }}>
              <span role="columnheader" />
              {series.map((s) => <span key={s.id} role="columnheader" style={{ color: s.color }}>{s.label}</span>)}
            </div>
            {keys.map((p) => {
              const total = p === ALL;
              return (
                <div key={p} role="row"
                  className={`grid gap-3 items-center rounded-sm ${total ? "border-t border-[#EBEBEB] pt-2 font-bold" : ""} ${canPick(p) ? "cursor-pointer hover:bg-[#F8FAFC]" : ""}`}
                  style={{ gridTemplateColumns: cols, opacity: total ? 1 : pickOpacity(pick ?? null, "plant", p), transition: "opacity 0.18s ease" }}
                  onMouseMove={(e) => setTip({ p, x: e.clientX, y: e.clientY })}
                  onMouseLeave={() => setTip(null)}
                  onClick={canPick(p) ? () => onPick!({ dim: "plant", value: p, label: `Plant ${plantLabel(p)}` }) : undefined}>
                  <span role="rowheader" className="truncate">{total ? ALL : plantLabel(p)}</span>
                  {series.map((s) => {
                    const r = rateAt(s.id, p);
                    return (
                      <div key={s.id} role="cell" className="flex items-center gap-1.5 min-w-0">
                        {r == null ? <span className="text-[11px] text-[#98a2b3]">no orders</span> : (
                          <>
                            <div className="h-3.5 rounded-[3px] shrink-0"
                              style={{ width: `${(r / maxRate) * 65}%`, minWidth: 4, background: s.color, transition: "width 0.45s ease" }} />
                            <span className="text-[11px] font-bold tabular-nums whitespace-nowrap">{fmtPct(r, 2)}</span>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </Fade>
      )}
      {tip && (
        <FloatingTooltip x={tip.x} y={tip.y}>
          <LineTooltip
            title={tip.p === ALL ? ALL : plantLabel(tip.p)}
            rows={series.map((s) => {
              const r = rowOf(s.id, tip.p);
              return {
                label: s.label, color: s.color, value: r ? fmtPct(w.rate(r)) : "No orders",
                sub: r ? `${w.full(r.lossKg, r.lossIdr)} of ${w.full(r.inKg, r.inIdr)}${r.orders ? ` · ${fmtInt(r.orders)} orders` : ""}` : undefined,
              };
            })}
            footer={canPick(tip.p) ? { label: "Click", value: "list this plant's orders" } : undefined}
            nowrap
          />
        </FloatingTooltip>
      )}
    </YieldCard>
  );
}

// ── Consumption source mix (100% of orders) ───────────────────────────────────

const SOURCE_COLOR = (s: string) => (s === "SAP Consumption" ? NAVY : s === "FRO Consumption" ? "#6E9CC0" : s === "Delivered" ? FALLBACK_COLOR : s === "Target" ? "#E59A4B" : "#98a2b3");

export function SourceMixCard({ sources, loading, pick, onPick }: {
  sources: YieldGroupRow[] | null; loading: boolean; pick: YieldPick | null; onPick: OnPick;
}) {
  const w = useWeight();
  const rows = [...(sources ?? [])].sort((a, b) => b.orders - a.orders);
  const total = rows.reduce((a, r) => a + r.orders, 0);
  const datum = { key: "orders", ...Object.fromEntries(rows.map((r) => [r.key, share(r.orders, total)])) } as { key: string } & Record<string, number | string>;
  const fallback = rows.filter((r) => r.key === "Delivered" || r.key === "Target").reduce((a, r) => a + r.orders, 0);
  return (
    <YieldCard title="Consumption source mix" hint="Orders by consumption source" loading={loading}>
      {!rows.length ? (loading ? <Skeleton height={60} /> : <EmptyNote height={80} />) : (
        <>
          <YieldBar
            data={[datum]} keys={rows.map((r) => r.key)} height={36} maxValue={100} padding={0.05}
            hideCategoryAxis hideValueAxis margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
            depKey={rows.map((r) => r.key + r.orders).join(",")} dimmed={loading}
            colorOf={(id) => SOURCE_COLOR(id)}
            opacityOf={(_, id) => pickOpacity(pick, "source", id)}
            onClick={(_, __, id) => onPick({ dim: "source", value: id, label: `Consumption source: ${id}` })}
            inLabel={(_, d, id) => ({ text: `${id} ${Number(d[id]).toFixed(1)}%` })}
            tooltip={(_, __, id) => {
              const r = rows.find((x) => x.key === id);
              return {
                title: id,
                subtitle: id === "Delivered" || id === "Target" ? "Fallback — consumption = delivered or target, so loss is understated" : undefined,
                rows: [
                  { label: "Orders", color: SOURCE_COLOR(id), value: `${fmtInt(r?.orders ?? 0)} · ${share(r?.orders ?? 0, total).toFixed(1)}%` },
                  { label: "Loss rate", value: fmtPct(w.rate(r ?? { lossKg: 0, inKg: 0 })) },
                ],
                footer: { label: "Click", value: "list these orders" },
              };
            }}
          />
          <BarLegend items={rows.map((r) => ({ label: `${r.key} ${share(r.orders, total).toFixed(1)}% · ${fmtInt(r.orders)}`, color: SOURCE_COLOR(r.key) }))} />
          <p className="mt-2 text-[10.5px] text-[#98a2b3]">
            Fallback orders hide part of the loss: consumption = delivered gives 0 loss ({fmtInt(fallback)} orders, {share(fallback, total).toFixed(1)}%).
          </p>
        </>
      )}
    </YieldCard>
  );
}

// ── Loss rate distribution per FG order (100% bar per packing type) ───────────

export function DistributionCard({ buckets, flows, loading, pick, onPick }: {
  buckets: YieldBucketRow[] | null; flows: { key: string; orders: number }[]; loading: boolean; pick: YieldPick | null; onPick: OnPick;
}) {
  const bk = RATE_BUCKETS.downstream;
  const flowKeys = flows.filter((f) => f.orders > 0).map((f) => f.key);
  const data = flowKeys.map((fl) => {
    const total = flows.find((f) => f.key === fl)?.orders ?? 0;
    return Object.fromEntries([
      ["key", fl],
      ...bk.map((b) => [b.key, share((buckets ?? []).find((x) => x.key === b.key && x.flow === fl)?.orders ?? 0, total)]),
      ...bk.map((b) => [`${b.key}_n`, (buckets ?? []).find((x) => x.key === b.key && x.flow === fl)?.orders ?? 0]),
    ]);
  }) as ({ key: string } & Record<string, number | string>)[];
  return (
    <YieldCard title="Loss rate distribution per FG order" hint="Buckets 0–5, 5–10, 10–30, 30–50, >50% · click a bucket to list its orders" loading={loading}
      info={"How the FG orders spread over loss-rate buckets:\n• One bar per packing type = 100% of its FG orders\n• Order rate = order loss ÷ order consumption\n• Click a bucket to list its orders"}>
      {!data.length ? (loading ? <Skeleton height={110} /> : <EmptyNote height={110} />) : (
        <>
          {/* Reference layout: "DIRECT · 23,645 orders" above each packing type's 100% bar */}
          <div className="flex flex-col gap-1.5">
          {data.map((row) => (
          <div key={row.key} className="flex flex-col gap-1">
          <p className="text-[11px] font-bold text-[#1e293b] tabular-nums">{row.key} · {fmtInt(flows.find((f) => f.key === row.key)?.orders ?? 0)} orders</p>
          <YieldBar
            data={[row]} keys={bk.map((b) => b.key)} height={32} maxValue={100} padding={0.05}
            hideCategoryAxis hideValueAxis margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
            depKey={JSON.stringify(row)} dimmed={loading}
            colorOf={(id) => bk.find((b) => b.key === id)?.color ?? "#98a2b3"}
            opacityOf={(fl, id) => (pick?.dim === "bucket" && pick.flow && pick.flow !== fl ? 0.3 : pickOpacity(pick, "bucket", id))}
            onClick={(fl, __, id) => onPick({ dim: "bucket", value: id, flow: fl, label: `${fl} · loss rate ${bk.find((b) => b.key === id)?.label}` })}
            inLabel={(_, d, id) => ({ text: `${bk.find((b) => b.key === id)?.label} · ${Number(d[id]).toFixed(1)}%`, light: id === "10-30" })}
            tooltip={(fl, d, id) => ({
              title: `${fl} · loss rate ${bk.find((b) => b.key === id)?.label}`,
              rows: bk.map((b) => ({ label: b.label, color: b.color, strong: b.key === id, value: `${fmtInt(Number(d[`${b.key}_n`]))} · ${Number(d[b.key]).toFixed(1)}%` })),
              footer: { label: "Click", value: "list these orders" },
            })}
          />
          </div>
          ))}
          </div>
          <BarLegend items={bk.map((b) => ({ label: b.label, color: b.color }))} />
        </>
      )}
    </YieldCard>
  );
}

// ── Bulk sisa status ──────────────────────────────────────────────────────────

export function BulkSisaCard({ reusedKg, pendingKg, rejectedKg, reusedIdr = 0, pendingIdr = 0, rejectedIdr = 0, loading }: {
  reusedKg: number; pendingKg: number; rejectedKg: number; reusedIdr?: number; pendingIdr?: number; rejectedIdr?: number; loading: boolean;
}) {
  const w = useWeight();
  const total = reusedKg + pendingKg + rejectedKg;
  const totalIdr = reusedIdr + pendingIdr + rejectedIdr;
  const parts = [
    { key: "reused", label: "Reused", kg: reusedKg, idr: reusedIdr, color: NAVY },
    { key: "rejected", label: "Rejected (loss)", kg: rejectedKg, idr: rejectedIdr, color: "#b45309" },
    { key: "pending", label: "Pending", kg: pendingKg, idr: pendingIdr, color: "#f0c58e", light: true },
  ];
  // IDR mode: shares of the bulk sisa value
  const shareOf = (x: { kg: number; idr: number }) => (w.isIdr ? share(x.idr, totalIdr) : share(x.kg, total));
  const datum = { key: "sisa", ...Object.fromEntries(parts.map((p) => [p.key, shareOf(p)])) } as { key: string } & Record<string, number | string>;
  return (
    <YieldCard title={`Bulk sisa status · ${w.loss(total, totalIdr)}`} hint="Only Rejected counts as loss" loading={loading}
      info={"Bulk left over after the FG orders:\n• Reused = used again (not loss)\n• Pending = waiting for a decision (not loss)\n• Rejected = destroyed, counted as loss\n• Reused is not split into finished / waiting QC / in production yet"}>
      {total <= 0 ? (loading ? <Skeleton height={60} /> : <EmptyNote height={70} text="No bulk sisa in the selected period" />) : (
        <>
          <YieldBar
            data={[datum]} keys={parts.map((p) => p.key)} height={36} maxValue={100} padding={0.05}
            hideCategoryAxis hideValueAxis margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
            depKey={`${reusedKg}|${pendingKg}|${rejectedKg}|${w.mode}`} dimmed={loading}
            colorOf={(id) => parts.find((p) => p.key === id)?.color ?? "#98a2b3"}
            inLabel={(_, d, id) => { const p = parts.find((x) => x.key === id); return p ? { text: `${p.label} ${Number(d[id]).toFixed(1)}%`, light: p.light } : null; }}
            tooltip={(_, __, id) => ({
              title: "Bulk sisa",
              rows: parts.map((p) => ({ label: p.label, color: p.color, strong: p.key === id, value: `${shareOf(p).toFixed(1)}%`, sub: `${fmtKg(p.kg)} · ${fmtIdrFull(p.idr)}` })),
            })}
          />
          <BarLegend items={parts.map((p) => ({ label: `${p.label} ${w.loss(p.kg, p.idr)} · ${shareOf(p).toFixed(1)}%`, color: p.color }))} />
        </>
      )}
    </YieldCard>
  );
}

// ── Order list ────────────────────────────────────────────────────────────────

/** Order list columns as the reference lists them (+ "Why flagged" in the PO drawer). */
export function orderCols(stage: YieldStage, withFlags = false): YieldCol<YieldOrderRow>[] {
  const up = stage === "upstream";
  return [
    { key: "po", label: up ? "PO" : "PO FG", value: (r) => r.po, render: (r) => <span className="font-bold text-[#1E4076]">{r.po}</span> },
    { key: "material", label: "Material", value: (r) => r.matName || r.matNo, maxWidth: 240, render: (r) => <span title={`${r.matNo} · ${r.matName}`}>{r.matName || r.matNo}</span> },
    ...(up
      ? [{ key: "batch", label: "Batch", value: (r: YieldOrderRow) => r.batch }]
      : [{ key: "flow", label: "Packing type", value: (r: YieldOrderRow) => r.flow ?? "" }]),
    { key: "line", label: "Line", value: (r) => r.line || "—" },
    { key: "plant", label: "Plant", value: (r) => r.plant },
    { key: "finish", label: "Finish", value: (r) => r.finish },
    ...(withFlags ? [{ key: "type", label: "Order type", value: (r: YieldOrderRow) => orderTypeLabel(r.orderType) }] : []),
    { key: "source", label: "Consumption source", value: (r) => r.source },
    { key: "in", label: "Consumption (kg)", right: true, value: (r) => r.inKg, render: (r) => fmtInt(r.inKg) },
    ...(up
      ? [{ key: "deliv", label: "Delivered (kg)", right: true, value: (r: YieldOrderRow) => r.deliveredKg, render: (r: YieldOrderRow) => fmtInt(r.deliveredKg) }]
      : [
        { key: "pcs", label: "Delivered (pcs)", right: true, value: (r: YieldOrderRow) => r.deliveredPcs ?? 0, render: (r: YieldOrderRow) => fmtInt(r.deliveredPcs ?? 0) },
        { key: "rejpcs", label: "Reject (pcs)", right: true, value: (r: YieldOrderRow) => r.rejectPcs ?? 0, render: (r: YieldOrderRow) => fmtInt(r.rejectPcs ?? 0) },
        { key: "overfill", label: "Overfill (g/pc)", right: true, value: (r: YieldOrderRow) => r.overfillGPerPc ?? null, render: (r: YieldOrderRow) => (r.overfillGPerPc == null ? "—" : r.overfillGPerPc.toFixed(2)) },
      ]),
    { key: "loss", label: "Loss (kg)", right: true, value: (r) => r.lossKg, render: (r) => <span className="font-bold">{fmtInt(r.lossKg)}</span> },
    { key: "lossidr", label: "Loss (Rp)", right: true, value: (r) => r.lossIdr, render: (r) => fmtInt(r.lossIdr ?? 0) },
    { key: "rate", label: "Rate", right: true, value: (r) => r.ratePct, render: (r) => fmtPct(r.ratePct) },
    ...(withFlags ? [{ key: "flags", label: "Why flagged", value: (r: YieldOrderRow) => r.flags.join(", "), maxWidth: 260, render: (r: YieldOrderRow) => <span title={r.flags.join(", ")}>{r.flags.join(" · ") || "—"}</span> }] : []),
  ];
}

/** Server-paged, searchable, sortable order table + pager + CSV link. */
export function OrderTable({ stage, data, loading, query, onQuery, csvUrl, withFlags = false, maxHeight = 420 }: {
  stage: YieldStage; data: OrdersData | null; loading: boolean; query: OrdersQuery; onQuery: (q: OrdersQuery) => void;
  csvUrl: string; withFlags?: boolean; maxHeight?: number;
}) {
  const [text, setText] = useState(query.q);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const total = data?.total ?? 0, size = data?.size ?? 50;
  const pages = Math.max(1, Math.ceil(total / size));
  const from = total ? query.page * size + 1 : 0, to = Math.min(total, (query.page + 1) * size);
  const go = (page: number) => onQuery({ ...query, page: Math.min(Math.max(0, page), pages - 1) });
  const pageButtons = [...new Set([0, query.page - 1, query.page, query.page + 1, pages - 1])].filter((p) => p >= 0 && p < pages).sort((a, b) => a - b);
  const btn = "h-6 min-w-6 px-1.5 rounded border text-[10.5px] tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1E4076] disabled:opacity-40";

  return (
    <div className="flex flex-col gap-2" style={{ fontFamily: "Lato, sans-serif" }}>
      <input
        type="search" value={text} placeholder="Search PO, material, batch, line" aria-label="Search orders"
        onChange={(e) => {
          const v = e.target.value;
          setText(v);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => onQuery({ ...query, q: v, page: 0 }), 350);
        }}
        className="h-7 w-[260px] px-2.5 rounded-md border border-slate-200 text-[11px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E4076]/40"
      />
      <YieldTable
        rows={data?.orders ?? []} cols={orderCols(stage, withFlags)} rowKey={(r) => r.po} loading={loading} maxHeight={maxHeight}
        defaultSort={{ key: "loss", dir: "desc" }}
        sort={{ key: query.sort, dir: query.dir }}
        onSort={(s: YieldSort) => onQuery({ ...query, sort: s.key, dir: s.dir, page: 0 })}
        emptyText={query.q ? `No orders match "${query.q}"` : "No orders for the selected filters"}
      />
      <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-[#667085]">
        <span className="tabular-nums">Showing {fmtInt(from)}–{fmtInt(to)} of {fmtInt(total)} orders · click a column to sort</span>
        <span className="flex items-center gap-1">
          <button type="button" className={`${btn} border-slate-200`} onClick={() => go(query.page - 1)} disabled={query.page === 0} aria-label="Previous page">‹</button>
          {pageButtons.map((p, i) => (
            <span key={p} className="flex items-center gap-1">
              {i > 0 && p - pageButtons[i - 1] > 1 && <span aria-hidden>…</span>}
              <button type="button" onClick={() => go(p)} aria-current={p === query.page ? "page" : undefined}
                className={`${btn} ${p === query.page ? "border-[#1E4076] bg-[#EEF4FB] text-[#16305C] font-bold" : "border-slate-200"}`}>
                {p + 1}
              </button>
            </span>
          ))}
          <button type="button" className={`${btn} border-slate-200`} onClick={() => go(query.page + 1)} disabled={query.page >= pages - 1} aria-label="Next page">›</button>
          <a href={csvUrl} download className={`${btn} ml-2 inline-flex items-center border-[#C3CEE3] bg-[#EEF4FB] text-[#16305C] font-semibold ${total ? "" : "pointer-events-none opacity-40"}`}>
            Export CSV
          </a>
        </span>
      </div>
    </div>
  );
}

// ── PO list drawer (View POs) ─────────────────────────────────────────────────

export function PoDrawer({ title, rule, code, stage, data, loading, query, onQuery, csvUrl, onClose }: {
  title: string; rule: string; code: string; stage: YieldStage; data: OrdersData | null; loading: boolean;
  query: OrdersQuery; onQuery: (q: OrdersQuery) => void; csvUrl: string; onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-slate-900/30 p-6 overflow-y-auto" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="yield-drawer-title" className="w-full max-w-[1280px] rounded-lg bg-white border border-[#EBEBEB] shadow-[0_16px_48px_rgba(16,24,40,0.18)] p-4" style={{ fontFamily: "Lato, sans-serif" }}>
        <div className="flex items-center gap-2 mb-2">
          <p id="yield-drawer-title" className="text-[11.5px] font-bold uppercase tracking-[0.06em] text-slate-500">{title}</p>
          <div className="flex-1" />
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close"
            className="w-7 h-7 rounded-md text-[16px] text-slate-500 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1E4076]">×</button>
        </div>
        <p className="text-[11.5px] text-[#475467] mb-1">{rule}</p>
        <code className="block text-[10.5px] text-[#667085] mb-3">{code}</code>
        <OrderTable stage={stage} data={data} loading={loading} query={query} onQuery={onQuery} csvUrl={csvUrl} withFlags maxHeight={520} />
      </div>
    </div>
  );
}

