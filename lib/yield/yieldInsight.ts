// Yield page AI — facts computed in code (CT Manufacturing Reference, 2026-12-14).
// Same pattern as the Lead Time note (lib/lead-time/leadTimeNote.ts): the code computes every number; the AI only
// turns the facts into the AI Summary and AI Risks & Recommendations of a tab, and every number it writes must be
// one of the facts (lib/yield/yieldInsightAI.ts). When the AI is unavailable or uses another number, the page shows
// the code-written fallback below. Card one-liners are code-written causes (like cardCauses() on the Overview):
// never the card's own value, target or % change.
// Weights are always tonnes here (independent of the page's Tonnes / Kg toggle), so the cache key does not change
// with the unit.

import { BULK_LOSS_TARGET_PCT } from "@/lib/kpi/alerts";
import { HIGH_LOSS_PCT, LOSS_REASONS, plantLabel, type YieldStage } from "@/lib/yield/yieldFilters";
import type { YieldDownstreamBundle, YieldGroupRow, YieldUpstreamBundle } from "@/lib/queries/yield";

export type InsightTab = "overview" | "upstream" | "downstream";
export interface YieldRisk { title: string; desc: string; level: "warn" | "info" }
export interface YieldAction { title: string; desc: string }
export interface YieldInsight { summary: string; risks: YieldRisk[]; actions: YieldAction[] }
export interface YieldFactSet {
  /** "Label: value" lines sent to the AI; the only numbers it may use */
  lines: string[];
  /** Card one-liners (code-written causes), keyed by YIELD_CARD_IDS */
  cards: Record<string, string>;
  /** Shown when the AI is unavailable or fails the number guard */
  fallback: YieldInsight;
}

/** One-liner ids per tab (KpiOneLiner store) */
export const YIELD_CARD_IDS = {
  overview: { total: "yield-ov-total", rate: "yield-ov-rate", up: "yield-ov-up", dn: "yield-ov-dn" },
  upstream: { total: "yield-up-total", rate: "yield-up-rate" },
  downstream: { total: "yield-dn-total", rate: "yield-dn-rate" },
} as const;

const t1 = (kg: number) => `${(kg / 1000).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} t`;
const p = (v: number | null | undefined, d = 2) => (v == null || !isFinite(v) ? "n/a" : `${v.toFixed(d)}%`);
const sh = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);
const rate = (loss: number, inKg: number) => (inKg > 0 ? (loss / inKg) * 100 : null);
const int = (n: number) => Math.round(n).toLocaleString("en-US");
const target = BULK_LOSS_TARGET_PCT;

/** Largest loss reason of a stage: label, kg, share of the stage loss */
function topReason(stage: YieldStage, reasons: Record<string, number>, lossKg: number) {
  const r = LOSS_REASONS[stage].map((x) => ({ label: x.label, kg: reasons[x.key] ?? 0 })).sort((a, b) => b.kg - a.kg)[0];
  return r ? { ...r, share: sh(r.kg, lossKg) } : null;
}
/** Plant with the highest loss rate (orders ≥ 20, "(Not set)" left out) */
function worstPlant(rows: YieldGroupRow[]) {
  const ok = rows.filter((r) => r.key !== "(Not set)" && r.orders >= 20 && r.inKg > 0)
    .map((r) => ({ name: plantLabel(r.key), rate: rate(r.lossKg, r.inKg) ?? 0 }))
    .sort((a, b) => b.rate - a.rate);
  return ok[0] ?? null;
}
const vsTarget = (r: number | null) => (r == null ? "" : r > target ? `above the ${target}% target` : `within the ${target}% target`);

function upFacts(up: YieldUpstreamBundle) {
  const t = up.totals, r = up.reasons;
  const qc = (r.prodReject ?? 0) + (r.adhocReject ?? 0);
  return {
    t, qc, top: topReason("upstream", r, t.lossKg), worst: worstPlant(up.plants),
    load: r.loadUnload ?? 0, loadShare: sh(r.loadUnload ?? 0, t.lossKg),
    highShare: sh(up.checks.highLossKg, t.lossKg), fallbackShare: sh(up.checks.fallback, t.orders),
  };
}
function dnFacts(dn: YieldDownstreamBundle) {
  const t = dn.totals;
  const fl = (k: string) => dn.flows.find((f) => f.key === k);
  const direct = fl("DIRECT"), refill = fl("REFILL");
  const reasons: Record<string, number> = {};
  for (const f of dn.flows) for (const [k, v] of Object.entries(f.reasons)) reasons[k] = (reasons[k] ?? 0) + v;
  const dRate = direct ? rate(direct.lossKg, direct.inKg) : null, rRate = refill ? rate(refill.lossKg, refill.inKg) : null;
  const overfill = reasons.overfill ?? 0;
  const refillHigh = dn.buckets.filter((b) => b.flow === "REFILL" && b.key === "50+").reduce((a, b) => a + b.orders, 0);
  return {
    t, direct, refill, reasons, dRate, rRate, overfill, overfillShare: sh(overfill, t.lossKg),
    overfillGpc: direct && direct.deliveredPcs > 0 ? (direct.reasons.overfill ?? 0) * 1000 / direct.deliveredPcs : null,
    ratio: dRate && rRate ? rRate / dRate : null,
    directShare: sh(direct?.lossKg ?? 0, t.lossKg),
    top: topReason("downstream", reasons, t.lossKg),
    worst: worstPlant(dn.plants),
    fallback: dn.flows.reduce((a, f) => a + f.checks.fallback, 0),
    nonetto: direct?.checks.nonetto ?? 0,
    high: dn.flows.reduce((a, f) => a + f.checks.high, 0),
    refillHigh,
  };
}

/** Facts, card one-liners and the code-written fallback for one tab. Null until the tab's data is loaded. */
export function yieldFacts(tab: InsightTab, up: YieldUpstreamBundle | null, dn: YieldDownstreamBundle | null): YieldFactSet | null {
  if (tab === "upstream") return up ? upstreamSet(up) : null;
  if (tab === "downstream") return dn ? downstreamSet(dn) : null;
  return up && dn ? overviewSet(up, dn) : null;
}

function overviewSet(up: YieldUpstreamBundle, dn: YieldDownstreamBundle): YieldFactSet {
  const u = upFacts(up), d = dnFacts(dn);
  const total = u.t.lossKg + d.t.lossKg;
  const e2e = rate(total, u.t.inKg);
  const dnShare = sh(d.t.lossKg, total);
  const loadAll = u.load + (d.reasons.loadUnload ?? 0);
  const lines = [
    `Target bulk loss rate: at most ${target}%`,
    `Total bulk loss: ${t1(total)}; end-to-end loss rate ${p(e2e)} (total loss divided by upstream consumption) — ${vsTarget(e2e)}`,
    `Upstream (processing): loss ${t1(u.t.lossKg)} of ${t1(u.t.inKg)} consumed, loss rate ${p(u.t.ratePct)}`,
    `Downstream (packing): loss ${t1(d.t.lossKg)} of ${t1(d.t.inKg)} consumed, loss rate ${p(d.t.ratePct)}; share of total bulk loss ${p(dnShare, 0)}`,
    u.top ? `Largest upstream loss reason: ${u.top.label} ${t1(u.top.kg)} (${p(u.top.share, 1)} of upstream loss)` : "",
    d.top ? `Largest downstream loss reason: ${d.top.label} ${t1(d.top.kg)} (${p(d.top.share, 1)} of downstream loss)` : "",
    `Downstream overfill: ${t1(d.overfill)} (${p(d.overfillShare, 1)} of downstream loss)`,
    d.ratio ? `Loss rate by packing type: DIRECT ${p(d.dRate, 1)}, REFILL ${p(d.rRate, 1)} (REFILL ${d.ratio.toFixed(1)} times DIRECT)` : "",
    d.worst ? `Highest downstream plant loss rate: ${d.worst.name} ${p(d.worst.rate, 1)}` : "",
    u.worst ? `Highest upstream plant loss rate: ${u.worst.name} ${p(u.worst.rate, 2)}` : "",
    `Orders with a consumption fallback (loss understated): ${int(up.checks.fallback)} upstream SFG orders, ${int(d.fallback)} downstream FG orders`,
    `DIRECT FG orders without actual netto (overfill not measured): ${int(d.nonetto)}`,
  ].filter(Boolean);
  const ids = YIELD_CARD_IDS.overview;
  const bigger = dnShare >= 50 ? `Packing carries ${dnShare.toFixed(0)}% of bulk loss` : `Processing carries ${(100 - dnShare).toFixed(0)}% of bulk loss`;
  const cards = {
    [ids.total]: bigger,
    [ids.rate]: `Loading unloading is ${sh(loadAll, total).toFixed(0)}% of all bulk loss`,
    [ids.up]: u.top ? `${u.top.label} is ${u.top.share.toFixed(0)}% of upstream loss` : "",
    [ids.dn]: `Overfill ${t1(d.overfill)} is ${d.overfillShare.toFixed(0)}% of packing loss`,
  };
  const risks: YieldRisk[] = [
    (d.t.ratePct ?? 0) > target
      ? { level: "warn", title: "Packing loss above target", desc: `Downstream ${p(d.t.ratePct)} vs ${target}% target; ${d.top ? `${d.top.label.toLowerCase()} (${t1(d.top.kg)})` : ""} and overfill (${t1(d.overfill)}) are the largest parts.` }
      : { level: "info", title: "Packing loss within target", desc: `Downstream ${p(d.t.ratePct)}; overfill is ${t1(d.overfill)}.` },
    ...(d.ratio && d.ratio > 2 ? [{ level: "warn" as const, title: "REFILL loss", desc: `REFILL orders lose ${p(d.rRate, 1)}, ${d.ratio.toFixed(1)}× DIRECT.${d.worst ? ` ${d.worst.name} packing runs at ${p(d.worst.rate, 1)}.` : ""}` }] : []),
    { level: "info", title: "Data gaps hide loss", desc: `${int(up.checks.fallback)} SFG and ${int(d.fallback)} FG orders use a consumption fallback, so their loss is understated.` },
  ];
  const actions: YieldAction[] = [
    { title: "Tighten fill weight", desc: "Review fill targets on the products with the highest overfill per piece, starting from the downstream Loss Pareto." },
    ...(d.ratio && d.ratio > 2 ? [{ title: "Review REFILL", desc: `Walk the refill step and the ${d.worst?.name ?? "worst"} lines with Factory to find where the bulk is lost.` }] : []),
    { title: "Close consumption gaps", desc: "IT SAP and IT FRO to fix the orders on consumption fallback so their loss is measured." },
  ];
  const summary = `Bulk loss is ${t1(total)}, ${p(e2e)} of upstream consumption end to end, ${vsTarget(e2e)}. `
    + `Packing (downstream) carries ${p(dnShare, 0)} of it at ${p(d.t.ratePct)}${d.top ? `, mostly ${d.top.label.toLowerCase()} (${p(d.top.share, 1)})` : ""} and overfill ${t1(d.overfill)} (${p(d.overfillShare, 1)}). `
    + `Processing (upstream) stays at ${p(u.t.ratePct)}${u.top ? `, mostly ${u.top.label.toLowerCase()}` : ""}.`
    + (d.ratio ? ` REFILL orders lose ${p(d.rRate, 1)} vs ${p(d.dRate, 1)} for DIRECT.` : "");
  return { lines, cards, fallback: { summary, risks, actions } };
}

function upstreamSet(up: YieldUpstreamBundle): YieldFactSet {
  const u = upFacts(up);
  const lines = [
    `Target bulk loss rate: at most ${target}%`,
    `Upstream (processing): loss ${t1(u.t.lossKg)} of ${t1(u.t.inKg)} consumed, loss rate ${p(u.t.ratePct)} — ${vsTarget(u.t.ratePct)}`,
    `Loading unloading: ${t1(u.load)} (${p(u.loadShare, 1)} of upstream loss); QC rejects (production + adhoc): ${t1(u.qc)}`,
    u.worst ? `Highest plant loss rate: ${u.worst.name} ${p(u.worst.rate, 2)}` : "",
    `Orders above ${HIGH_LOSS_PCT.upstream}% loss: ${int(up.checks.high)}, carrying ${p(u.highShare, 1)} of upstream loss`,
    `Orders with a consumption fallback: ${int(up.checks.fallback)} (${p(u.fallbackShare, 1)} of SFG orders)`,
    `SFG orders: ${int(u.t.orders)}`,
  ].filter(Boolean);
  const ids = YIELD_CARD_IDS.upstream;
  const cards = {
    [ids.total]: `Loading unloading ${t1(u.load)}; QC rejects ${t1(u.qc)}`,
    [ids.rate]: u.worst ? `${u.worst.name} highest at ${p(u.worst.rate)}` : "",
  };
  const risks: YieldRisk[] = [
    { level: "warn", title: "Loading unloading", desc: `${t1(u.load)}, ${p(u.loadShare, 1)} of upstream loss: bulk left in mixers, transfer lines and tanks.` },
    { level: "warn", title: "High-loss orders", desc: `${int(up.checks.high)} orders lose more than ${HIGH_LOSS_PCT.upstream}% of their bulk and carry ${p(u.highShare, 1)} of upstream loss; often a unit or goods receipt issue, or a failed batch.` },
    ...(u.worst ? [{ level: "info" as const, title: u.worst.name, desc: `Highest plant loss rate at ${p(u.worst.rate)}.` }] : []),
  ];
  const actions: YieldAction[] = [
    { title: "Split loading unloading by line", desc: "Use the Loss Pareto (Line, Bulk code) to find the lines and bulks behind most of the loss." },
    { title: `Review the ${int(up.checks.high)} high-loss orders`, desc: "Go through them with Factory and IT: wrong unit, missing goods receipt or a real failed batch." },
    ...(u.worst ? [{ title: `Check ${u.worst.name} tank residue`, desc: "Compare transfer and tank cleaning practice with the lower-loss plants." }] : []),
  ];
  const summary = `Processing lost ${t1(u.t.lossKg)} of ${t1(u.t.inKg)} consumed (${p(u.t.ratePct)}), ${vsTarget(u.t.ratePct)}. `
    + `Loading unloading is ${p(u.loadShare, 1)} of it (${t1(u.load)}); QC rejects add ${t1(u.qc)}.`
    + (u.worst ? ` ${u.worst.name} has the highest rate at ${p(u.worst.rate)}.` : "")
    + ` ${int(up.checks.high)} orders above ${HIGH_LOSS_PCT.upstream}% loss carry ${p(u.highShare, 1)} of upstream loss, and ${int(up.checks.fallback)} orders (${p(u.fallbackShare, 1)}) use a consumption fallback.`;
  return { lines, cards, fallback: { summary, risks, actions } };
}

function downstreamSet(dn: YieldDownstreamBundle): YieldFactSet {
  const d = dnFacts(dn);
  const lines = [
    `Target bulk loss rate: at most ${target}%`,
    `Downstream (packing): loss ${t1(d.t.lossKg)} of ${t1(d.t.inKg)} consumed, loss rate ${p(d.t.ratePct)} — ${vsTarget(d.t.ratePct)}`,
    `DIRECT: loss ${t1(d.direct?.lossKg ?? 0)}, loss rate ${p(d.dRate, 2)}, ${p(d.directShare, 0)} of packing loss, ${int(d.direct?.orders ?? 0)} orders`,
    d.refill ? `REFILL: loss ${t1(d.refill.lossKg)}, loss rate ${p(d.rRate, 2)}, ${int(d.refill.orders)} orders, ${int(d.refillHigh)} of them above 50% loss` : "",
    d.ratio ? `REFILL loss rate is ${d.ratio.toFixed(1)} times DIRECT` : "",
    `Overfill: ${t1(d.overfill)} (${p(d.overfillShare, 1)} of packing loss)${d.overfillGpc != null ? `; average ${d.overfillGpc.toFixed(2)} g per piece on DIRECT` : ""}`,
    d.top ? `Largest loss reason: ${d.top.label} ${t1(d.top.kg)} (${p(d.top.share, 1)} of packing loss)` : "",
    d.worst ? `Highest plant loss rate: ${d.worst.name} ${p(d.worst.rate, 1)}` : "",
    `DIRECT orders without actual netto (overfill not measured): ${int(d.nonetto)}`,
    `Orders with a consumption fallback: ${int(d.fallback)}; orders above ${HIGH_LOSS_PCT.downstream}% loss: ${int(d.high)}`,
  ].filter(Boolean);
  const ids = YIELD_CARD_IDS.downstream;
  const cards = {
    [ids.total]: `DIRECT carries ${d.directShare.toFixed(0)}% of packing loss`,
    [ids.rate]: d.ratio ? `REFILL loses ${p(d.rRate, 1)}, ${d.ratio.toFixed(1)}× DIRECT` : "",
  };
  const risks: YieldRisk[] = [
    { level: "warn", title: "Overfill", desc: `${t1(d.overfill)}, ${p(d.overfillShare, 1)} of packing loss${d.overfillGpc != null ? `; pieces are filled ${d.overfillGpc.toFixed(2)} g above net weight on average` : ""}.` },
    ...(d.refill ? [{ level: "warn" as const, title: "REFILL orders", desc: `${p(d.rRate, 1)} loss; ${int(d.refillHigh)} of ${int(d.refill.orders)} orders lose more than 50%.` }] : []),
    { level: "info", title: "Overfill not measured", desc: `${int(d.nonetto)} DIRECT orders have no FRO netto weighing, so their overfill sits in loading unloading.` },
  ];
  const actions: YieldAction[] = [
    { title: "Tighten fill weight", desc: "Start with the products at the top of the Loss Pareto and the highest overfill per piece; align fill targets with net weight." },
    ...(d.refill ? [{ title: "Review the refill process", desc: `Check pressing and transfer on refill orders above ${HIGH_LOSS_PCT.downstream}% loss, and record unused refills that are destroyed.` }] : []),
    { title: "Complete FRO data", desc: "IT FRO to add netto weighing for the DIRECT orders without it, so overfill is measured." },
  ];
  const summary = `Packing lost ${t1(d.t.lossKg)} of ${t1(d.t.inKg)} consumed (${p(d.t.ratePct)}), ${vsTarget(d.t.ratePct)}. `
    + `DIRECT carries ${p(d.directShare, 0)} of it; overfill ${t1(d.overfill)} is ${p(d.overfillShare, 1)} of packing loss.`
    + (d.refill ? ` REFILL loses ${p(d.rRate, 1)}; ${int(d.refillHigh)} REFILL orders lose more than 50%.` : "")
    + ` ${int(d.nonetto)} DIRECT orders have no actual netto, so their overfill is not measured.`;
  return { lines, cards, fallback: { summary, risks, actions } };
}
