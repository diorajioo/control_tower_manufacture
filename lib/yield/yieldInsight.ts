// Yield page AI — facts computed in code (CT Manufacturing Reference, 2026-12-14).
// Same pattern as the Lead Time note (lib/lead-time/leadTimeNote.ts): the code computes every number; the AI only
// turns the facts into the AI Summary and AI Risks & Recommendations of a tab, and every number it writes must be
// one of the facts (lib/yield/yieldInsightAI.ts). When the AI is unavailable or uses another number, the page shows
// the code-written fallback below. Card one-liners are code-written causes (like cardCauses() on the Overview):
// never the card's own value, target or % change.
// Two versions (2026-12-17), following the page's Unit toggle:
//   • weight — amounts in tonnes, rates = Σ loss weight ÷ Σ consumption weight (Tonnes and Kg share it, so the cache
//     key does not change between them);
//   • idr — amounts = loss value in Rupiah, rates = Σ loss value ÷ Σ consumption value (consumption × bulk price per gram).
// The idr version runs the same rules on a "value view" of the bundles; overfill g/pc and the high-loss share have no
// value equivalent, so they stay by weight and say so.

import { BULK_LOSS_TARGET_PCT } from "@/lib/kpi/alerts";
import { HIGH_LOSS_PCT, LOSS_REASONS, plantLabel, type YieldStage } from "@/lib/yield/yieldFilters";
import { fmtIdr } from "@/lib/yield/yieldFormat";
import type { YieldDownstreamBundle, YieldGroupRow, YieldUpstreamBundle } from "@/lib/queries/yield";

export type InsightTab = "overview" | "upstream" | "downstream";
/** weight = tonnes and weight rates; idr = loss value and value rates */
export type InsightBasis = "weight" | "idr";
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

/** Wording + amount format of a basis */
interface Ctx {
  basis: InsightBasis;
  /** Amount: tonnes, or Rupiah in the idr basis */
  A: (v: number) => string;
  /** " value" in the idr basis ("of packing loss value") */
  V: string;
}
const CTX: Record<InsightBasis, Ctx> = {
  weight: { basis: "weight", A: t1, V: "" },
  idr: { basis: "idr", A: fmtIdr, V: " value" },
};

// ── Value view: the same bundle with loss / consumption / reasons in Rupiah ──
type Parts = { lossKg: number; inKg: number; lossIdr?: number; inIdr?: number };
const toValue = <T extends Parts>(r: T): T => ({ ...r, lossKg: r.lossIdr ?? 0, inKg: r.inIdr ?? 0 });
function upValue(up: YieldUpstreamBundle): YieldUpstreamBundle {
  const t = toValue(up.totals);
  return { ...up, totals: { ...t, ratePct: rate(t.lossKg, t.inKg) }, reasons: up.reasonsIdr ?? {}, plants: up.plants.map(toValue) };
}
function dnValue(dn: YieldDownstreamBundle): YieldDownstreamBundle {
  const t = toValue(dn.totals);
  return {
    ...dn, totals: { ...t, ratePct: rate(t.lossKg, t.inKg) },
    flows: dn.flows.map((f) => ({ ...toValue(f), reasons: f.reasonsIdr ?? {} })),
    plants: dn.plants.map(toValue),
  };
}

/** Largest loss reason of a stage: label, amount, share of the stage loss */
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

/** view = weight bundle or its value view; orig = the weight bundle (high-loss share is by weight only) */
function upFacts(view: YieldUpstreamBundle, orig: YieldUpstreamBundle) {
  const t = view.totals, r = view.reasons;
  const qc = (r.prodReject ?? 0) + (r.adhocReject ?? 0);
  return {
    t, qc, top: topReason("upstream", r, t.lossKg), worst: worstPlant(view.plants),
    load: r.loadUnload ?? 0, loadShare: sh(r.loadUnload ?? 0, t.lossKg),
    highShare: sh(orig.checks.highLossKg, orig.totals.lossKg), fallbackShare: sh(orig.checks.fallback, orig.totals.orders),
  };
}
function dnFacts(view: YieldDownstreamBundle, orig: YieldDownstreamBundle) {
  const t = view.totals;
  const fl = (k: string) => view.flows.find((f) => f.key === k);
  const direct = fl("DIRECT"), refill = fl("REFILL");
  const directW = orig.flows.find((f) => f.key === "DIRECT");
  const reasons: Record<string, number> = {};
  for (const f of view.flows) for (const [k, v] of Object.entries(f.reasons)) reasons[k] = (reasons[k] ?? 0) + v;
  const dRate = direct ? rate(direct.lossKg, direct.inKg) : null, rRate = refill ? rate(refill.lossKg, refill.inKg) : null;
  const overfill = reasons.overfill ?? 0;
  const refillHigh = orig.buckets.filter((b) => b.flow === "REFILL" && b.key === "50+").reduce((a, b) => a + b.orders, 0);
  return {
    t, direct, refill, reasons, dRate, rRate, overfill, overfillShare: sh(overfill, t.lossKg),
    // grams per piece only exist by weight
    overfillGpc: directW && directW.deliveredPcs > 0 ? (directW.reasons.overfill ?? 0) * 1000 / directW.deliveredPcs : null,
    ratio: dRate && rRate ? rRate / dRate : null,
    directShare: sh(direct?.lossKg ?? 0, t.lossKg),
    top: topReason("downstream", reasons, t.lossKg),
    worst: worstPlant(view.plants),
    fallback: orig.flows.reduce((a, f) => a + f.checks.fallback, 0),
    nonetto: directW?.checks.nonetto ?? 0,
    high: orig.flows.reduce((a, f) => a + f.checks.high, 0),
    refillHigh,
  };
}

/** Facts, card one-liners and the code-written fallback for one tab and basis. Null until the tab's data is loaded. */
export function yieldFacts(tab: InsightTab, up: YieldUpstreamBundle | null, dn: YieldDownstreamBundle | null, basis: InsightBasis = "weight"): YieldFactSet | null {
  const c = CTX[basis];
  const uv = up && (basis === "idr" ? upValue(up) : up), dv = dn && (basis === "idr" ? dnValue(dn) : dn);
  if (tab === "upstream") return up && uv ? upstreamSet(uv, up, c) : null;
  if (tab === "downstream") return dn && dv ? downstreamSet(dv, dn, c) : null;
  return up && dn && uv && dv ? overviewSet(uv, dv, up, dn, c) : null;
}

/** First fact line: what the numbers are */
const basisLine = (c: Ctx) => (c.basis === "idr"
  ? "Basis: Rupiah. Amounts are loss value (loss quantity × bulk price per gram); loss rates are loss value divided by consumption value (consumption quantity × bulk price per gram). Say \"loss value\" and \"value rate\"."
  : "Basis: weight. Amounts are tonnes of bulk; loss rates are loss weight divided by consumption weight.");

function overviewSet(uv: YieldUpstreamBundle, dv: YieldDownstreamBundle, up: YieldUpstreamBundle, dn: YieldDownstreamBundle, c: Ctx): YieldFactSet {
  const { A, V } = c;
  const u = upFacts(uv, up), d = dnFacts(dv, dn);
  const total = u.t.lossKg + d.t.lossKg;
  const e2e = rate(total, u.t.inKg);
  const dnShare = sh(d.t.lossKg, total);
  const loadAll = u.load + (d.reasons.loadUnload ?? 0);
  const lines = [
    basisLine(c),
    `Target bulk loss rate: at most ${target}%`,
    `Total bulk loss${V}: ${A(total)}; end-to-end loss rate ${p(e2e)} (total loss${V} divided by upstream consumption${V}) — ${vsTarget(e2e)}`,
    `Upstream (processing): loss${V} ${A(u.t.lossKg)} of ${A(u.t.inKg)} consumed, loss rate ${p(u.t.ratePct)}`,
    `Downstream (packing): loss${V} ${A(d.t.lossKg)} of ${A(d.t.inKg)} consumed, loss rate ${p(d.t.ratePct)}; share of total bulk loss${V} ${p(dnShare, 0)}`,
    u.top ? `Largest upstream loss reason: ${u.top.label} ${A(u.top.kg)} (${p(u.top.share, 1)} of upstream loss${V})` : "",
    d.top ? `Largest downstream loss reason: ${d.top.label} ${A(d.top.kg)} (${p(d.top.share, 1)} of downstream loss${V})` : "",
    `Downstream overfill: ${A(d.overfill)} (${p(d.overfillShare, 1)} of downstream loss${V})`,
    d.ratio ? `Loss rate by packing type: DIRECT ${p(d.dRate, 1)}, REFILL ${p(d.rRate, 1)} (REFILL ${d.ratio.toFixed(1)} times DIRECT)` : "",
    d.worst ? `Highest downstream plant loss rate: ${d.worst.name} ${p(d.worst.rate, 1)}` : "",
    u.worst ? `Highest upstream plant loss rate: ${u.worst.name} ${p(u.worst.rate, 2)}` : "",
    `Orders with a consumption fallback (loss understated): ${int(up.checks.fallback)} upstream SFG orders, ${int(d.fallback)} downstream FG orders`,
    `DIRECT FG orders without actual netto (overfill not measured): ${int(d.nonetto)}`,
  ].filter(Boolean);
  const ids = YIELD_CARD_IDS.overview;
  const bigger = dnShare >= 50 ? `Packing carries ${dnShare.toFixed(0)}% of bulk loss${V}` : `Processing carries ${(100 - dnShare).toFixed(0)}% of bulk loss${V}`;
  const cards = {
    [ids.total]: bigger,
    [ids.rate]: `Loading unloading is ${sh(loadAll, total).toFixed(0)}% of all bulk loss${V}`,
    [ids.up]: u.top ? `${u.top.label} is ${u.top.share.toFixed(0)}% of upstream loss${V}` : "",
    [ids.dn]: `Overfill ${A(d.overfill)} is ${d.overfillShare.toFixed(0)}% of packing loss${V}`,
  };
  const risks: YieldRisk[] = [
    (d.t.ratePct ?? 0) > target
      ? { level: "warn", title: "Packing loss above target", desc: `Downstream ${p(d.t.ratePct)} vs ${target}% target; ${d.top ? `${d.top.label.toLowerCase()} (${A(d.top.kg)})` : ""} and overfill (${A(d.overfill)}) are the largest parts.` }
      : { level: "info", title: "Packing loss within target", desc: `Downstream ${p(d.t.ratePct)}; overfill is ${A(d.overfill)}.` },
    ...(d.ratio && d.ratio > 2 ? [{ level: "warn" as const, title: "REFILL loss", desc: `REFILL orders lose ${p(d.rRate, 1)}, ${d.ratio.toFixed(1)}× DIRECT.${d.worst ? ` ${d.worst.name} packing runs at ${p(d.worst.rate, 1)}.` : ""}` }] : []),
    { level: "info", title: "Data gaps hide loss", desc: `${int(up.checks.fallback)} SFG and ${int(d.fallback)} FG orders use a consumption fallback, so their loss is understated.` },
  ];
  const actions: YieldAction[] = [
    { title: "Tighten fill weight", desc: "Review fill targets on the products with the highest overfill per piece, starting from the downstream Loss Pareto." },
    ...(d.ratio && d.ratio > 2 ? [{ title: "Review REFILL", desc: `Walk the refill step and the ${d.worst?.name ?? "worst"} lines with Factory to find where the bulk is lost.` }] : []),
    { title: "Close consumption gaps", desc: "IT SAP and IT FRO to fix the orders on consumption fallback so their loss is measured." },
  ];
  const summary = `Bulk loss${V} is ${A(total)}, ${p(e2e)} of upstream consumption${V} end to end, ${vsTarget(e2e)}. `
    + `Packing (downstream) carries ${p(dnShare, 0)} of it at ${p(d.t.ratePct)}${d.top ? `, mostly ${d.top.label.toLowerCase()} (${p(d.top.share, 1)})` : ""} and overfill ${A(d.overfill)} (${p(d.overfillShare, 1)}). `
    + `Processing (upstream) stays at ${p(u.t.ratePct)}${u.top ? `, mostly ${u.top.label.toLowerCase()}` : ""}.`
    + (d.ratio ? ` REFILL orders lose ${p(d.rRate, 1)} vs ${p(d.dRate, 1)} for DIRECT.` : "");
  return { lines, cards, fallback: { summary, risks, actions } };
}

function upstreamSet(uv: YieldUpstreamBundle, up: YieldUpstreamBundle, c: Ctx): YieldFactSet {
  const { A, V } = c;
  const u = upFacts(uv, up);
  const byW = c.basis === "idr" ? " (by weight)" : "";
  const lines = [
    basisLine(c),
    `Target bulk loss rate: at most ${target}%`,
    `Upstream (processing): loss${V} ${A(u.t.lossKg)} of ${A(u.t.inKg)} consumed, loss rate ${p(u.t.ratePct)} — ${vsTarget(u.t.ratePct)}`,
    `Loading unloading: ${A(u.load)} (${p(u.loadShare, 1)} of upstream loss${V}); QC rejects (production + adhoc): ${A(u.qc)}`,
    u.worst ? `Highest plant loss rate: ${u.worst.name} ${p(u.worst.rate, 2)}` : "",
    `Orders above ${HIGH_LOSS_PCT.upstream}% loss: ${int(up.checks.high)}, carrying ${p(u.highShare, 1)} of upstream loss${byW}`,
    `Orders with a consumption fallback: ${int(up.checks.fallback)} (${p(u.fallbackShare, 1)} of SFG orders)`,
    `SFG orders: ${int(u.t.orders)}`,
  ].filter(Boolean);
  const ids = YIELD_CARD_IDS.upstream;
  const cards = {
    [ids.total]: `Loading unloading ${A(u.load)}; QC rejects ${A(u.qc)}`,
    [ids.rate]: u.worst ? `${u.worst.name} highest at ${p(u.worst.rate)}` : "",
  };
  const risks: YieldRisk[] = [
    { level: "warn", title: "Loading unloading", desc: `${A(u.load)}, ${p(u.loadShare, 1)} of upstream loss${V}: bulk left in mixers, transfer lines and tanks.` },
    { level: "warn", title: "High-loss orders", desc: `${int(up.checks.high)} orders lose more than ${HIGH_LOSS_PCT.upstream}% of their bulk and carry ${p(u.highShare, 1)} of upstream loss${byW}; often a unit or goods receipt issue, or a failed batch.` },
    ...(u.worst ? [{ level: "info" as const, title: u.worst.name, desc: `Highest plant loss rate at ${p(u.worst.rate)}.` }] : []),
  ];
  const actions: YieldAction[] = [
    { title: "Split loading unloading by line", desc: "Use the Loss Pareto (Line, Bulk code) to find the lines and bulks behind most of the loss." },
    { title: `Review the ${int(up.checks.high)} high-loss orders`, desc: "Go through them with Factory and IT: wrong unit, missing goods receipt or a real failed batch." },
    ...(u.worst ? [{ title: `Check ${u.worst.name} tank residue`, desc: "Compare transfer and tank cleaning practice with the lower-loss plants." }] : []),
  ];
  const summary = `Processing lost ${A(u.t.lossKg)} of ${A(u.t.inKg)} consumed (${p(u.t.ratePct)}), ${vsTarget(u.t.ratePct)}. `
    + `Loading unloading is ${p(u.loadShare, 1)} of it (${A(u.load)}); QC rejects add ${A(u.qc)}.`
    + (u.worst ? ` ${u.worst.name} has the highest rate at ${p(u.worst.rate)}.` : "")
    + ` ${int(up.checks.high)} orders above ${HIGH_LOSS_PCT.upstream}% loss carry ${p(u.highShare, 1)} of upstream loss${byW}, and ${int(up.checks.fallback)} orders (${p(u.fallbackShare, 1)}) use a consumption fallback.`;
  return { lines, cards, fallback: { summary, risks, actions } };
}

function downstreamSet(dv: YieldDownstreamBundle, dn: YieldDownstreamBundle, c: Ctx): YieldFactSet {
  const { A, V } = c;
  const d = dnFacts(dv, dn);
  const lines = [
    basisLine(c),
    `Target bulk loss rate: at most ${target}%`,
    `Downstream (packing): loss${V} ${A(d.t.lossKg)} of ${A(d.t.inKg)} consumed, loss rate ${p(d.t.ratePct)} — ${vsTarget(d.t.ratePct)}`,
    `DIRECT: loss${V} ${A(d.direct?.lossKg ?? 0)}, loss rate ${p(d.dRate, 2)}, ${p(d.directShare, 0)} of packing loss${V}, ${int(d.direct?.orders ?? 0)} orders`,
    d.refill ? `REFILL: loss${V} ${A(d.refill.lossKg)}, loss rate ${p(d.rRate, 2)}, ${int(d.refill.orders)} orders, ${int(d.refillHigh)} of them above 50% loss` : "",
    d.ratio ? `REFILL loss rate is ${d.ratio.toFixed(1)} times DIRECT` : "",
    `Overfill: ${A(d.overfill)} (${p(d.overfillShare, 1)} of packing loss${V})${d.overfillGpc != null ? `; average ${d.overfillGpc.toFixed(2)} g per piece on DIRECT` : ""}`,
    d.top ? `Largest loss reason: ${d.top.label} ${A(d.top.kg)} (${p(d.top.share, 1)} of packing loss${V})` : "",
    d.worst ? `Highest plant loss rate: ${d.worst.name} ${p(d.worst.rate, 1)}` : "",
    `DIRECT orders without actual netto (overfill not measured): ${int(d.nonetto)}`,
    `Orders with a consumption fallback: ${int(d.fallback)}; orders above ${HIGH_LOSS_PCT.downstream}% loss: ${int(d.high)}`,
  ].filter(Boolean);
  const ids = YIELD_CARD_IDS.downstream;
  const cards = {
    [ids.total]: `DIRECT carries ${d.directShare.toFixed(0)}% of packing loss${V}`,
    [ids.rate]: d.ratio ? `REFILL loses ${p(d.rRate, 1)}, ${d.ratio.toFixed(1)}× DIRECT` : "",
  };
  const risks: YieldRisk[] = [
    { level: "warn", title: "Overfill", desc: `${A(d.overfill)}, ${p(d.overfillShare, 1)} of packing loss${V}${d.overfillGpc != null ? `; pieces are filled ${d.overfillGpc.toFixed(2)} g above net weight on average` : ""}.` },
    ...(d.refill ? [{ level: "warn" as const, title: "REFILL orders", desc: `${p(d.rRate, 1)} loss; ${int(d.refillHigh)} of ${int(d.refill.orders)} orders lose more than 50%.` }] : []),
    { level: "info", title: "Overfill not measured", desc: `${int(d.nonetto)} DIRECT orders have no FRO netto weighing, so their overfill sits in loading unloading.` },
  ];
  const actions: YieldAction[] = [
    { title: "Tighten fill weight", desc: "Start with the products at the top of the Loss Pareto and the highest overfill per piece; align fill targets with net weight." },
    ...(d.refill ? [{ title: "Review the refill process", desc: `Check pressing and transfer on refill orders above ${HIGH_LOSS_PCT.downstream}% loss, and record unused refills that are destroyed.` }] : []),
    { title: "Complete FRO data", desc: "IT FRO to add netto weighing for the DIRECT orders without it, so overfill is measured." },
  ];
  const summary = `Packing lost ${A(d.t.lossKg)} of ${A(d.t.inKg)} consumed (${p(d.t.ratePct)}), ${vsTarget(d.t.ratePct)}. `
    + `DIRECT carries ${p(d.directShare, 0)} of it; overfill ${A(d.overfill)} is ${p(d.overfillShare, 1)} of packing loss${V}.`
    + (d.refill ? ` REFILL loses ${p(d.rRate, 1)}; ${int(d.refillHigh)} REFILL orders lose more than 50%.` : "")
    + ` ${int(d.nonetto)} DIRECT orders have no actual netto, so their overfill is not measured.`;
  return { lines, cards, fallback: { summary, risks, actions } };
}
