// Yield page (bulk loss) — filters, cross-filter pick, loss reasons, checks and buckets.
// Shared by the client (components/yield/) and the queries (lib/queries/yield.ts): one definition, so a clicked
// bucket or check selects exactly the orders the chart counted. Layout and wording follow the "CT Manufacturing
// Reference" design (Yield page, 2026-12).
//
// Sources: DATAMART.MANUFACTURE.DETAIL_UPSTREAM_BULK_LOSS (one row per SFG process order) and
// DETAIL_DOWNSTREAM_BULK_LOSS (one row per FG order, or per FG × refill order for the REFILL packing type).

export type YieldStage = "upstream" | "downstream";
export type YieldGrain = "day" | "week" | "month" | "quarter" | "year";
export const GRAIN_CHOICES: { key: YieldGrain; label: string }[] = [
  { key: "day", label: "Daily" },
  { key: "week", label: "Weekly" },
  { key: "month", label: "Monthly" },
  { key: "quarter", label: "Quarterly" },
  { key: "year", label: "Yearly" },
];
export const isGrain = (v: string | null): v is YieldGrain => GRAIN_CHOICES.some((g) => g.key === v);

/**
 * Yield filter card. "" / undefined = all.
 * line = "up:<LINE_NAME>" (mixing line) or "dn:<FG_LINE_NAME>" (packing line) — it filters only its own stage.
 * mrp (MRP controller = brand) and packingType exist on FG orders only (downstream).
 */
export interface YieldDims {
  orderType?: string; source?: string; mrp?: string; line?: string; packingType?: string;
  /** Upstream only: SKU group of the bulk material */
  skuGroup?: string;
  /** Downstream only: product attributes of the FG order (DN_PRODUCT_DIMS) */
  brand?: string; category?: string; subcategory?: string; format?: string; subformat?: string; variant?: string;
  productCode?: string; productName?: string;
}
export const YIELD_DIM_KEYS = [
  "orderType", "source", "mrp", "line", "packingType", "skuGroup",
  "brand", "category", "subcategory", "format", "subformat", "variant", "productCode", "productName",
] as const;
export type YieldDimKey = (typeof YIELD_DIM_KEYS)[number];

/** Product attributes of the FG order (downstream only): filter card, Loss Pareto and Loss by product groups. */
export interface ProductDim { key: YieldDimKey; group: string; label: string; col: string; hint: string }
export const DN_PRODUCT_DIMS: ProductDim[] = [
  { key: "brand",       group: "brand",       label: "Brand",        col: "FG_BRAND_NAME",       hint: "Brand of the FG order (fg_brand_name). Downstream only." },
  { key: "category",    group: "category",    label: "Category",     col: "FG_CATEGORY_NAME",    hint: "Category of the FG order (fg_category_name). Downstream only." },
  { key: "subcategory", group: "subcategory", label: "Subcategory",  col: "FG_SUBCATEGORY_NAME", hint: "Subcategory of the FG order (fg_subcategory_name). Downstream only." },
  { key: "format",      group: "format",      label: "Format",       col: "FG_FORMAT_NAME",      hint: "Format of the FG order (fg_format_name). Downstream only." },
  { key: "subformat",   group: "subformat",   label: "Subformat",    col: "FG_SUBFORMAT_NAME",   hint: "Subformat of the FG order (fg_subformat_name). Downstream only." },
  { key: "variant",     group: "variant",     label: "Variant",      col: "FG_VARIANT_NAME",     hint: "Variant of the FG order (fg_variant_name). Downstream only." },
  { key: "productCode", group: "pcode",       label: "Product code", col: "FG_MATERIAL_NUMBER",  hint: "Product code of the FG order (fg_material_number). Downstream only." },
  { key: "productName", group: "pname",       label: "Product name", col: "FG_MATERIAL_NAME",    hint: "Product name of the FG order (fg_material_name). Downstream only." },
];
export const SKU_GROUP_HINT = "SKU group of the bulk material (sku_group_name, from raw.sdbs.mapping_sku_group_manufacture). Upstream only.";

/** Dims that apply to a stage: upstream has no MRP controller, packing type or FG product attributes; downstream no SKU group.
 *  Order type / consumption source of the other stage drop out; this stage's prefix is removed. */
export function stageDims(d: YieldDims, stage: YieldStage): YieldDims {
  if (stage === "upstream") {
    return { orderType: stageValue(d.orderType, stage), source: stageValue(d.source, stage), line: d.line, skuGroup: d.skuGroup };
  }
  return { ...d, orderType: stageValue(d.orderType, stage), source: stageValue(d.source, stage), skuGroup: undefined };
}
/** Canonical cache key of a set of dims (fixed key order, empty values dropped). */
export const dimsKey = (d: YieldDims) => JSON.stringify(Object.fromEntries(YIELD_DIM_KEYS.filter((k) => d[k]).map((k) => [k, d[k]])));
export const parseDimsKey = (k: string): YieldDims => { try { return JSON.parse(k) as YieldDims; } catch { return {}; } };

// ── Loss Pareto / Loss by product groups ──────────────────────────────────────
/** Group-by choices per stage; col = column of the order source (lib/queries/yield.ts). */
export interface YieldGroupDef { key: string; label: string; col: string }
export const PARETO_GROUPS: Record<YieldStage, YieldGroupDef[]> = {
  upstream: [
    { key: "sku", label: "SKU group", col: "SKU_KEY" },
    { key: "line", label: "Line", col: "LINE_KEY" },
    { key: "bcode", label: "Bulk code", col: "MAT_NO" },
    { key: "bname", label: "Bulk name", col: "MAT_NAME" },
  ],
  downstream: [
    ...DN_PRODUCT_DIMS.map((p) => ({ key: p.group, label: p.label, col: `P_${p.group.toUpperCase()}` })),
    { key: "line", label: "Line", col: "LINE_KEY" },
  ],
};
export const groupDef = (stage: YieldStage, key: string) => PARETO_GROUPS[stage]?.find((g) => g.key === key);
/** Loss Pareto: top N groups, the rest folded into "Others" */
export const PARETO_TOP = 10;
/** Loss by product table: largest groups by total loss */
export const PRODUCT_TABLE_TOP = 25;

export function parseYieldDims(sp: URLSearchParams): YieldDims {
  return Object.fromEntries(YIELD_DIM_KEYS.map((k) => [k, sp.get(k) ?? ""])) as YieldDims;
}
export function setYieldDimParams(p: URLSearchParams, d: YieldDims) {
  for (const k of YIELD_DIM_KEYS) if (d[k]) p.set(k, d[k]!);
}
/**
 * Stage-scoped filter value (line, order type, consumption source): "up:<v>" filters upstream only, "dn:<v>" downstream
 * only, a plain "<v>" (picked on the Overview tab) both stages. Returns the value for the stage, or "" when the value
 * belongs to the other stage.
 */
export function stageValue(v: string | undefined, stage: YieldStage): string {
  if (!v) return "";
  const m = v.match(/^(up|dn):(.*)$/);
  if (!m) return v;
  return m[1] === (stage === "upstream" ? "up" : "dn") ? m[2] : "";
}
/** Line value for a stage (lines are always stage-prefixed). */
export const stageLine = (line: string | undefined, stage: YieldStage) => (line && /^(up|dn):/.test(line) ? stageValue(line, stage) : "");
/** Value without its stage prefix (labels). */
export const unprefix = (v: string) => v.replace(/^(up|dn):/, "");

/** "Regular Order PTI Jatake" → "Regular" (SAP order type names carry the company suffix). */
export const orderTypeLabel = (v: string) => v.replace(/\s*Order\s+PTI\s+Jatake\s*$/i, "");

/** Plant label as the reference shows it. */
const PLANT_FORM: Record<string, string> = { J1: "J1 Powder", J2: "J2 Liquid", J4: "J4 Semisolid", J6: "J6" };
export const plantLabel = (p: string) => PLANT_FORM[p] ?? p;

/** Consumption source = where the order's consumption came from. Delivered / Target are fallbacks:
 *  SAP and FRO consumption are missing or below delivered, so consumption = max(delivered, target) — loss is understated. */
export const FALLBACK_SOURCES = ["Delivered", "Target"] as const;

/** Bulk loss rate target on the cards: lib/kpi/alerts.ts (BULK_LOSS_TARGET_PCT, bulkLossStatus). */

// ── Loss reasons (loss tree, in order of size) ───────────────────────────────
export interface LossReason { key: string; label: string; color: string; desc: string; formula: string }
export const LOSS_REASONS: Record<YieldStage, LossReason[]> = {
  upstream: [
    { key: "loadUnload", label: "Loading unloading", color: "#7A3E0C",
      desc: "Process loss left after rejects: bulk lost in mixing, transfer and tank residue.",
      formula: "total bulk loss − production reject − adhoc reject" },
    { key: "prodReject", label: "Production reject", color: "#a35a1f",
      desc: "Bulk blocked by QC on an inspection lot that belongs to the PO.",
      formula: "min(Σ blocked posted qty of the PO's inspection lots, total bulk loss)" },
    { key: "adhocReject", label: "Adhoc reject", color: "#d08a4a",
      desc: "Bulk blocked by QC on an adhoc inspection lot (no PO), assigned to one PO per batch: the regular PO, else the earliest finished.",
      formula: "min(Σ blocked qty of adhoc lots for the material + batch, total bulk loss − production reject)" },
  ],
  downstream: [
    { key: "loadUnload", label: "Loading unloading", color: "#b45309",
      desc: "Process loss left after the other reasons: residue in hoppers, lines and tanks, spills, and refills damaged in assembly.",
      formula: "total bulk loss − bulk sisa reject − FG reject − overfill − refill not consumed" },
    { key: "overfill", label: "Overfill", color: "#f59e0b",
      desc: "Extra bulk filled into each piece above its standard net weight, from FRO sample weighing. In REFILL it happens in step 1 (pressing).",
      formula: "delivered pcs × max(actual netto − net weight, 0)" },
    { key: "sisaReject", label: "Bulk sisa reject", color: "#7A3E0C",
      desc: "Bulk left over after the FG order that was rejected instead of reused. Reused and pending bulk sisa are not loss.",
      formula: "Σ bulk qty of remaining bulk with status Rejected" },
    { key: "fgReject", label: "FG reject", color: "#57534e",
      desc: "Pieces returned as reject tidak layak pakai in FRO. For REFILL this includes refill rejects (step 1) and FG rejects (step 2).",
      formula: "reject pcs × actual netto (fallback net weight)" },
    { key: "refillNotUsed", label: "Refill not consumed", color: "#94a3b8",
      desc: "Refills delivered but not used by their own FG order (between step 1 and step 2). All counted as loss.",
      formula: "max(refill delivered − FG consumption, 0)" },
  ],
};
export const reasonOf = (stage: YieldStage, key: string) => LOSS_REASONS[stage].find((r) => r.key === key);

// ── Colors (reference palette) ────────────────────────────────────────────────
export const NAVY = "#1E4076";
/** Rate lines and stage identity */
export const STAGE_COLORS: Record<YieldStage, string> = { upstream: NAVY, downstream: "#b45309" };
/** Loss (t) columns in the trend */
export const STAGE_BAR_COLORS: Record<YieldStage, string> = { upstream: "#9DBBD5", downstream: "#f0c58e" };
export const FLOW_COLORS: Record<string, string> = { DIRECT: "#b45309", REFILL: "#57534e" };
export const FLOW_BAR_COLORS: Record<string, string> = { DIRECT: "#f0c58e", REFILL: "#7A3E0C" };
export const STAGE_LOSS_COLORS: Record<YieldStage, string> = { upstream: "#7A3E0C", downstream: "#b45309" };
export const SAMPLES_COLOR = "#9DBBD5";
export const FALLBACK_COLOR = "#f59e0b";
export const flowLabel = (f: string) => f;

// ── Checks (orders needing a second look) ─────────────────────────────────────
export type YieldCheck = "fallback" | "nocons" | "negpack" | "high" | "nonetto";
export const HIGH_LOSS_PCT: Record<YieldStage, number> = { upstream: 50, downstream: 30 };
export interface CheckDef { key: YieldCheck; label: string; rule: string; code: string; owner: string }
export const CHECKS: Record<YieldStage, CheckDef[]> = {
  upstream: [
    { key: "fallback", label: "Consumption fallback", owner: "Handled",
      rule: "SAP and FRO consumption are both missing or below delivered, so consumption = max(delivered, target). Loss is understated.",
      code: "consumption_source_name in ('Delivered', 'Target')" },
    { key: "nocons", label: "No consumption at all", owner: "Review · IT SAP",
      rule: "Neither SAP nor FRO has any consumption for the PO.",
      code: "sap_ and fro_consumption_quantity_in_gram are null" },
    { key: "negpack", label: "More out than delivered", owner: "Review",
      rule: "Samples, adhoc inspection and rejects together exceed delivered, so ready for packing is negative.",
      code: "ready_for_packing_quantity_in_gram < 0" },
    { key: "high", label: `Loss rate above ${HIGH_LOSS_PCT.upstream}%`, owner: "Review · Factory",
      rule: "More than half of the consumed bulk did not come out as delivered bulk. Often a data issue (wrong unit, missing GR) or a failed batch.",
      code: `total_bulk_loss_rate > ${HIGH_LOSS_PCT.upstream / 100}` },
  ],
  downstream: [
    { key: "fallback", label: "Consumption fallback", owner: "Review · IT SAP",
      rule: "SAP and FRO consumption are missing or below delivered for the refill step or the FG step, so consumption = max(delivered, target).",
      code: "refill_ or fg_consumption_source_name in ('Delivered', 'Target')" },
    { key: "nonetto", label: "No actual netto", owner: "Review · IT FRO",
      rule: "No FRO sample weighing for the DIRECT order, so overfill is 0 and that loss sits in loading unloading.",
      code: "fg_avg_netto_in_gram is null (DIRECT)" },
    { key: "high", label: `Loss rate above ${HIGH_LOSS_PCT.downstream}%`, owner: "Review · Factory",
      rule: `Loss is more than ${HIGH_LOSS_PCT.downstream}% of consumption (threshold still to agree with Factory). Check overfill, rejects and refills not consumed.`,
      code: `total_bulk_loss_rate > ${HIGH_LOSS_PCT.downstream / 100}` },
  ],
};

// ── Loss rate buckets (distribution) ──────────────────────────────────────────
// lo inclusive, hi exclusive, in %. The last bucket is open-ended.
export interface RateBucket { key: string; label: string; lo: number; hi: number | null; color: string }
export const RATE_BUCKETS: Record<YieldStage, RateBucket[]> = {
  upstream: [
    { key: "0-1",   label: "0–1%",   lo: 0,  hi: 1,    color: NAVY },
    { key: "1-2",   label: "1–2%",   lo: 1,  hi: 2,    color: "#6E9CC0" },
    { key: "2-5",   label: "2–5%",   lo: 2,  hi: 5,    color: "#9DBBD5" },
    { key: "5-10",  label: "5–10%",  lo: 5,  hi: 10,   color: "#f59e0b" },
    { key: "10-50", label: "10–50%", lo: 10, hi: 50,   color: "#b45309" },
    { key: "50+",   label: ">50%",   lo: 50, hi: null, color: "#7A3E0C" },
  ],
  downstream: [
    { key: "0-5",   label: "0–5%",   lo: 0,  hi: 5,    color: NAVY },
    { key: "5-10",  label: "5–10%",  lo: 5,  hi: 10,   color: "#6E9CC0" },
    { key: "10-30", label: "10–30%", lo: 10, hi: 30,   color: "#f59e0b" },
    { key: "30-50", label: "30–50%", lo: 30, hi: 50,   color: "#b45309" },
    { key: "50+",   label: ">50%",   lo: 50, hi: null, color: "#7A3E0C" },
  ],
};

// ── Cross-filter pick (CLAUDE.md → Chart cross-filter) ────────────────────────
// A click on a chart narrows the order list of the same tab.
export type YieldPickDim = "period" | "bucket" | "source" | "check" | "plant" | "flow" | "reason" | "group";
/** group = a Loss Pareto column: `group` is the PARETO_GROUPS key (e.g. "brand"), value the group's value */
/** flow = DIRECT / REFILL when the click came from a per-packing-type view (Downstream), so the order list keeps it */
export interface YieldPick { dim: YieldPickDim; value: string; label: string; start?: string; end?: string; group?: string; flow?: string }

const PICK_DIMS: YieldPickDim[] = ["period", "bucket", "source", "check", "plant", "flow", "reason", "group"];

export function setPickParams(p: URLSearchParams, pick: YieldPick | null) {
  if (!pick) return;
  p.set("pdim", pick.dim);
  p.set("pval", pick.value);
  if (pick.start) p.set("pstart", pick.start);
  if (pick.end) p.set("pend", pick.end);
  if (pick.group) p.set("pgroup", pick.group);
  if (pick.flow) p.set("pflow", pick.flow);
}
export function parsePick(sp: URLSearchParams): YieldPick | null {
  const dim = sp.get("pdim") as YieldPickDim | null;
  const value = sp.get("pval") ?? "";
  if (!dim || !PICK_DIMS.includes(dim) || !value) return null;
  const flow = sp.get("pflow");
  return { dim, value, label: "", start: sp.get("pstart") || undefined, end: sp.get("pend") || undefined, group: sp.get("pgroup") || undefined,
    flow: flow === "DIRECT" || flow === "REFILL" ? flow : undefined };
}
/** Same click again clears it. */
export const togglePick = (cur: YieldPick | null, next: YieldPick) =>
  cur && cur.dim === next.dim && cur.value === next.value && cur.group === next.group && cur.flow === next.flow ? null : next;
/** Dim every other item of the chart that owns the pick. */
export const pickOpacity = (pick: YieldPick | null, dim: YieldPickDim, value: string) =>
  !pick || pick.dim !== dim || pick.value === value ? 1 : 0.3;

/** Last day of the period that starts on `date` (YYYY-MM-DD). */
export function bucketEnd(date: string, grain: YieldGrain): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (grain === "day") return date;
  if (grain === "week") d.setUTCDate(d.getUTCDate() + 6);
  else {
    const months = grain === "month" ? 1 : grain === "quarter" ? 3 : 12;
    d.setUTCMonth(d.getUTCMonth() + months);
    d.setUTCDate(0);
  }
  return d.toISOString().slice(0, 10);
}

/** Axis label for a period start. */
export function periodLabel(date: string, grain: YieldGrain, multiYear: boolean): string {
  const d = new Date(`${date}T00:00:00Z`);
  const mon = d.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  const yy = date.slice(2, 4);
  if (grain === "day") return `${d.getUTCDate()} ${mon}`;
  if (grain === "month") return multiYear ? `${mon} ${yy}` : mon;
  if (grain === "quarter") return `Q${Math.floor(d.getUTCMonth() / 3) + 1}${multiYear ? ` ${yy}` : ""}`;
  if (grain === "year") return date.slice(0, 4);
  // week: ISO week of the Monday's Thursday
  const t = new Date(d); t.setUTCDate(t.getUTCDate() + 3);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const w = Math.ceil(((t.getTime() - y0.getTime()) / 86400000 + 1) / 7);
  return multiYear ? `W${w} ${yy}` : `W${w}`;
}
