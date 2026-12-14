// Yield page — bulk loss per order, upstream (SFG bulk processing) and downstream (FG packing).
// Sources (ClickHouse datamart__manufacture; Snowflake DATAMART.MANUFACTURE if it ever carries them):
//   DETAIL_UPSTREAM_BULK_LOSS   — one row per SFG process order.
//   DETAIL_DOWNSTREAM_BULK_LOSS — one row per FG order (DIRECT), or per FG × refill order (REFILL).
// Rules (verified against the data 2026-12-09):
//   • Loss rate = Σ loss ÷ Σ consumption — never an average of the per-order TOTAL_BULK_LOSS_RATE.
//   • Upstream: consumption = CONSUMPTION_QUANTITY (after fallback); loading unloading = consumption − delivered;
//     delivered = ready for packing + samples + adhoc inspection + rejects (residual 0).
//   • Downstream: rows are summed per FG order. Consumption = refill consumption on REFILL rows, FG consumption on
//     DIRECT rows (FG-level columns repeat on every refill row, so they are never summed across rows; FG pcs = MAX).
//   • The reason columns add up to TOTAL_BULK_LOSS_QUANTITY on both tables.
//   • Plant = FACTORY_NAME / FG_FACTORY_NAME. Dates are Date32 (no 07:00 production-day cutoff).
import { executeQuery } from "@/lib/db";
import { periodDateWhere, plantBinds, plantWhere, type QueryFilters } from "./shared";
import {
  DN_PRODUCT_DIMS, FALLBACK_SOURCES, HIGH_LOSS_PCT, LOSS_REASONS, PARETO_TOP, PRODUCT_TABLE_TOP, RATE_BUCKETS, groupDef, isGrain, stageLine, stageValue,
  type YieldDims, type YieldGrain, type YieldPick, type YieldStage,
} from "@/lib/yield/yieldFilters";

const UP_TABLE = "DATAMART.MANUFACTURE.DETAIL_UPSTREAM_BULK_LOSS";
const DN_TABLE = "DATAMART.MANUFACTURE.DETAIL_DOWNSTREAM_BULK_LOSS";

const z = (col: string) => `COALESCE(${col}, 0)`;
const FALLBACK_IN = FALLBACK_SOURCES.map((s) => `'${s}'`).join(", ");

/** Order-level reason columns (aliases in the order source), keyed like LOSS_REASONS. */
const REASON_COLS: Record<YieldStage, Record<string, string>> = {
  upstream:   { prodReject: "R_PRODREJECT", adhocReject: "R_ADHOCREJECT", loadUnload: "R_LOADUNLOAD" },
  downstream: { overfill: "R_OVERFILL", fgReject: "R_FGREJECT", loadUnload: "R_LOADUNLOAD", sisaReject: "R_SISAREJECT", refillNotUsed: "R_REFILLNOTUSED" },
};
const reasonSums = (stage: YieldStage) =>
  LOSS_REASONS[stage].map((r) => `SUM(${REASON_COLS[stage][r.key]}) AS S_${REASON_COLS[stage][r.key]}`).join(",\n      ");
const reasonsOf = (stage: YieldStage, row: Record<string, unknown>) =>
  Object.fromEntries(LOSS_REASONS[stage].map((r) => [r.key, kg(row[`S_${REASON_COLS[stage][r.key]}`])]));

const kg = (grams: unknown) => Number(grams ?? 0) / 1000;
const num = (v: unknown) => Number(v ?? 0);
const ymd = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").slice(0, 10));
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const grainOf = (g?: string): YieldGrain => (g && isGrain(g) ? g : "month");

/** "AND col = ?" for every dim that is set, with its binds in the same order. */
function dimPreds(conds: [string | undefined, string][]) {
  const set = conds.filter(([v]) => !!v) as [string, string][];
  return { sql: set.map(([, col]) => `AND ${col} = ?`).join(" "), binds: set.map(([v]) => v) };
}

/** Bucket key for a rate expression (lo inclusive, hi exclusive) — same edges as RATE_BUCKETS for the UI. */
function bucketCase(stage: YieldStage, rate: string) {
  const whens = RATE_BUCKETS[stage].filter((b) => b.hi != null).map((b) => `WHEN ${rate} < ${b.hi} THEN '${b.key}'`).join(" ");
  const last = RATE_BUCKETS[stage][RATE_BUCKETS[stage].length - 1].key;
  return `CASE WHEN ${rate} IS NULL THEN NULL ${whens} ELSE '${last}' END`;
}

// ── Order sources ─────────────────────────────────────────────────────────────
// One row per order with the header filters (period, plant) and the Yield filter card applied.
// Columns: PO_NO, MAT_NO, MAT_NAME, BATCH_NO, LINE_KEY, PLANT_KEY, ORDER_TYPE, SRC, FINISH_DAY, IN_G, DELIV_G, LOSS_G, R_*,
// FALLBACK, RATE_PCT, BUCKET_KEY; upstream PACK_G, SAMPLE_G, NOCONS, NEGPACK; downstream FLOW, BRAND, DELIV_PCS, REJ_PCS,
// SISA_REUSED_G, SISA_PENDING_G, NONETTO, OVERFILL_GPC.

function upOrders(f: QueryFilters, d: YieldDims) {
  const { sql: datePred, binds } = periodDateWhere("ACTUAL_FINISH_DATE", f.period, f.startDate, f.endDate);
  const line = stageLine(d.line, "upstream");
  const dims = dimPreds([
    [stageValue(d.orderType, "upstream"), "ORDER_TYPE_NAME"], [stageValue(d.source, "upstream"), "CONSUMPTION_SOURCE_NAME"],
    [line, "LINE_NAME"], [d.skuGroup, "SKU_GROUP_NAME"],
  ]);
  const inner = `
    SELECT
      PROCESS_ORDER_NUMBER AS PO_NO,
      MATERIAL_NUMBER AS MAT_NO, MATERIAL_NAME AS MAT_NAME, BATCH_NUMBER AS BATCH_NO, LINE_NAME AS LINE_KEY,
      FACTORY_NAME AS PLANT_KEY, ORDER_TYPE_NAME AS ORDER_TYPE, CONSUMPTION_SOURCE_NAME AS SRC, SKU_GROUP_NAME AS SKU_KEY,
      ACTUAL_FINISH_DATE AS FINISH_DAY,
      ${z("CONSUMPTION_QUANTITY_IN_GRAM")} AS IN_G,
      ${z("DELIVERED_QUANTITY_IN_GRAM")} AS DELIV_G,
      ${z("READY_FOR_PACKING_QUANTITY_IN_GRAM")} AS PACK_G,
      ${z("SAMPLE_RETAIN_STAB_QUANTITY_IN_GRAM")} + ${z("SAMPLE_RND_QUANTITY_IN_GRAM")} + ${z("ADHOC_INSPECTION_QUANTITY_IN_GRAM")} AS SAMPLE_G,
      ${z("BULK_LOSS_PRODUCTION_REJECT_IN_GRAM")} AS R_PRODREJECT,
      ${z("BULK_LOSS_ADHOC_REJECT_IN_GRAM")} AS R_ADHOCREJECT,
      ${z("BULK_LOSS_LOADING_UNLOADING_IN_GRAM")} AS R_LOADUNLOAD,
      ${z("TOTAL_BULK_LOSS_QUANTITY_IN_GRAM")} AS LOSS_G,
      IFF(CONSUMPTION_SOURCE_NAME IN (${FALLBACK_IN}), 1, 0) AS FALLBACK,
      IFF(SAP_CONSUMPTION_QUANTITY_IN_GRAM IS NULL AND FRO_CONSUMPTION_QUANTITY_IN_GRAM IS NULL, 1, 0) AS NOCONS,
      IFF(READY_FOR_PACKING_QUANTITY_IN_GRAM < 0, 1, 0) AS NEGPACK
    FROM ${UP_TABLE}
    WHERE ${datePred} ${plantWhere(f.plant, "FACTORY_NAME")} ${dims.sql}`;
  return { inner, binds: [...binds, ...plantBinds(f.plant), ...dims.binds] };
}

function dnOrders(f: QueryFilters, d: YieldDims) {
  const { sql: datePred, binds } = periodDateWhere("FG_ACTUAL_FINISH_DATE", f.period, f.startDate, f.endDate);
  const line = stageLine(d.line, "downstream");
  const dims = dimPreds([
    [stageValue(d.orderType, "downstream"), "FG_ORDER_TYPE_NAME"], [stageValue(d.source, "downstream"), "FG_CONSUMPTION_SOURCE_NAME"],
    [d.mrp, "FG_MRP_CONTROLLER_NAME"],
    [line, "FG_LINE_NAME"], [d.packingType, "PACKING_TYPE_NAME"],
    ...DN_PRODUCT_DIMS.map((p) => [d[p.key], p.col] as [string | undefined, string]),
  ]);
  // FG product attributes repeat on every refill row of the order, so MAX() is the order's value
  const productCols = DN_PRODUCT_DIMS.map((p) => `MAX(${p.col}) AS P_${p.group.toUpperCase()}`).join(", ");
  const inner = `
    SELECT
      FG_PROCESS_ORDER_NUMBER AS PO_NO,
      MAX(PACKING_TYPE_NAME) AS FLOW,
      MAX(FG_MATERIAL_NUMBER) AS MAT_NO, MAX(FG_MATERIAL_NAME) AS MAT_NAME, MAX(FG_BATCH_NUMBER) AS BATCH_NO,
      MAX(FG_LINE_NAME) AS LINE_KEY,
      MAX(FG_FACTORY_NAME) AS PLANT_KEY, MAX(FG_MRP_CONTROLLER_NAME) AS BRAND, MAX(FG_ORDER_TYPE_NAME) AS ORDER_TYPE,
      MAX(FG_CONSUMPTION_SOURCE_NAME) AS SRC, MAX(FG_ACTUAL_FINISH_DATE) AS FINISH_DAY, ${productCols},
      SUM(IFF(PACKING_TYPE_NAME = 'REFILL', ${z("REFILL_CONSUMPTION_QUANTITY_IN_GRAM")}, ${z("FG_CONSUMPTION_QUANTITY_IN_GRAM")})) AS IN_G,
      MAX(${z("FG_DELIVERED_QUANTITY_IN_GRAM")}) AS DELIV_G,
      SUM(${z("TOTAL_BULK_LOSS_QUANTITY_IN_GRAM")}) AS LOSS_G,
      SUM(${z("BULK_LOSS_OVERFILL_IN_GRAM")}) AS R_OVERFILL,
      SUM(${z("BULK_LOSS_FG_REJECT_IN_GRAM")}) AS R_FGREJECT,
      SUM(${z("BULK_LOSS_LOADING_UNLOADING_IN_GRAM")}) AS R_LOADUNLOAD,
      SUM(${z("BULK_LOSS_BULK_SISA_REJECT_IN_GRAM")}) AS R_SISAREJECT,
      SUM(${z("BULK_LOSS_REFILL_NOT_CONSUMED_IN_GRAM")}) AS R_REFILLNOTUSED,
      SUM(${z("BULK_SISA_REUSED_IN_GRAM")}) AS SISA_REUSED_G,
      SUM(${z("BULK_SISA_PENDING_IN_GRAM")}) AS SISA_PENDING_G,
      MAX(${z("FG_DELIVERED_QUANTITY_IN_PCS")}) AS DELIV_PCS,
      MAX(${z("FG_REJECT_QUANTITY_IN_PCS")}) + SUM(${z("REFILL_REJECT_QUANTITY_IN_PCS")}) AS REJ_PCS,
      MAX(IFF(FG_CONSUMPTION_SOURCE_NAME IN (${FALLBACK_IN}) OR REFILL_CONSUMPTION_SOURCE_NAME IN (${FALLBACK_IN}), 1, 0)) AS FALLBACK,
      IFF(MAX(PACKING_TYPE_NAME) = 'DIRECT' AND MAX(FG_AVG_NETTO_IN_GRAM) IS NULL, 1, 0) AS NONETTO
    FROM ${DN_TABLE}
    WHERE ${datePred} ${plantWhere(f.plant, "FG_FACTORY_NAME")} ${dims.sql}
    GROUP BY FG_PROCESS_ORDER_NUMBER`;
  return { inner, binds: [...binds, ...plantBinds(f.plant), ...dims.binds] };
}

/** Order source with RATE_PCT and BUCKET_KEY (+ OVERFILL_GPC downstream). Bound once per use. */
function orders(stage: YieldStage, f: QueryFilters, d: YieldDims = {}) {
  const { inner, binds } = stage === "upstream" ? upOrders(f, d) : dnOrders(f, d);
  const rate = "o.LOSS_G * 100.0 / NULLIF(o.IN_G, 0)";
  const extra = stage === "downstream" ? ", o.R_OVERFILL / NULLIF(o.DELIV_PCS, 0) AS OVERFILL_GPC" : "";
  return {
    sql: `SELECT o.*, ${rate} AS RATE_PCT, ${bucketCase(stage, rate)} AS BUCKET_KEY${extra} FROM (${inner}) o`,
    binds,
  };
}

/** Cross-filter predicate on the order source columns. Unknown values select nothing rather than everything. */
function pickWhere(stage: YieldStage, pick: YieldPick | null): { sql: string; binds: unknown[] } {
  if (!pick) return { sql: "", binds: [] };
  switch (pick.dim) {
    case "period":
      return pick.start && pick.end && DATE_RE.test(pick.start) && DATE_RE.test(pick.end)
        ? { sql: "AND FINISH_DAY BETWEEN ?::DATE AND ?::DATE", binds: [pick.start, pick.end] }
        : { sql: "AND 1 = 0", binds: [] };
    case "bucket": return { sql: "AND BUCKET_KEY = ?", binds: [pick.value] };
    case "source": return { sql: "AND SRC = ?", binds: [pick.value] };
    case "plant":  return { sql: "AND PLANT_KEY = ?", binds: [pick.value] };
    case "flow":   return stage === "downstream" ? { sql: "AND FLOW = ?", binds: [pick.value] } : { sql: "", binds: [] };
    case "check": {
      const flags: Record<string, string> = stage === "upstream"
        ? { fallback: "FALLBACK = 1", nocons: "NOCONS = 1", negpack: "NEGPACK = 1", high: `RATE_PCT > ${HIGH_LOSS_PCT.upstream}` }
        : { fallback: "FALLBACK = 1", nonetto: "NONETTO = 1", high: `RATE_PCT > ${HIGH_LOSS_PCT.downstream}` };
      return flags[pick.value] ? { sql: `AND ${flags[pick.value]}`, binds: [] } : { sql: "AND 1 = 0", binds: [] };
    }
    case "reason": {
      const col = REASON_COLS[stage][pick.value];
      return col ? { sql: `AND ${col} > 0`, binds: [] } : { sql: "AND 1 = 0", binds: [] };
    }
    case "group": {
      const g = groupDef(stage, pick.group ?? "");
      if (!g) return { sql: "AND 1 = 0", binds: [] };
      return pick.value === "(Not set)"
        ? { sql: `AND (${g.col} IS NULL OR ${g.col} = '')`, binds: [] }
        : { sql: `AND ${g.col} = ?`, binds: [pick.value] };
    }
    default:
      return { sql: "", binds: [] };
  }
}

// ── Types ─────────────────────────────────────────────────────────────────────

export interface YieldTotals {
  orders: number; materials: number; inKg: number; lossKg: number; ratePct: number | null; deliveredKg: number;
  /** upstream: ready for packing */
  packKg?: number;
}
export interface YieldPoint { date: string; inKg: number; lossKg: number; flow?: string }
export interface YieldBucketRow { key: string; orders: number; lossKg: number; flow?: string }
export interface YieldGroupRow { key: string; orders: number; inKg: number; lossKg: number; flow?: string }
/** Last 10 weeks: week start, loss rate, loss and consumption (so two stages can be combined week by week). */
export interface YieldSpark { weeks: string[]; rates: number[]; lossKg: number[]; inKg: number[] }

export interface YieldUpstreamBundle {
  totals: YieldTotals;
  sampleKg: number;
  reasons: Record<string, number>;
  checks: { fallback: number; nocons: number; negpack: number; high: number; highLossKg: number };
  trend: YieldPoint[];
  spark: YieldSpark;
  buckets: YieldBucketRow[];
  sources: YieldGroupRow[];
  plants: YieldGroupRow[];
}

export interface YieldFlowRow extends YieldGroupRow {
  materials: number;
  reasons: Record<string, number>;
  deliveredKg: number; deliveredPcs: number; rejectPcs: number; reusedKg: number; pendingKg: number; refillNotUsedOrders: number;
  checks: { fallback: number; nonetto: number; high: number };
}
export interface YieldDownstreamBundle {
  totals: YieldTotals & { deliveredPcs: number; rejectPcs: number };
  flows: YieldFlowRow[];
  trend: YieldPoint[];
  spark: YieldSpark;
  buckets: YieldBucketRow[];
  sources: YieldGroupRow[];
  plants: YieldGroupRow[];
}

const rateOf = (lossKg: number, inKg: number) => (inKg > 0 ? (lossKg / inKg) * 100 : null);

/** Weekly loss rate + loss of the last 10 weeks in the period (card sparklines; independent of the page grain). */
async function sparkOf(src: { sql: string; binds: unknown[] }): Promise<YieldSpark> {
  const rows = await executeQuery<Record<string, unknown>>(`
    SELECT DATE_TRUNC('week', FINISH_DAY) AS BUCKET_DATE, SUM(IN_G) AS IN_SUM, SUM(LOSS_G) AS LOSS_SUM
    FROM (${src.sql}) uo WHERE FINISH_DAY IS NOT NULL
    GROUP BY DATE_TRUNC('week', FINISH_DAY)
    ORDER BY BUCKET_DATE DESC
    LIMIT 10
  `, src.binds);
  const pts = rows.reverse().map((r) => ({ week: ymd(r.BUCKET_DATE), inKg: kg(r.IN_SUM), lossKg: kg(r.LOSS_SUM) }));
  return {
    weeks: pts.map((p) => p.week),
    rates: pts.map((p) => Number((rateOf(p.lossKg, p.inKg) ?? 0).toFixed(2))),
    lossKg: pts.map((p) => p.lossKg),
    inKg: pts.map((p) => p.inKg),
  };
}

async function groupRows(src: { sql: string; binds: unknown[] }, col: string, byFlow = false): Promise<YieldGroupRow[]> {
  const flowSel = byFlow ? ", COALESCE(FLOW, '(Not set)') AS FLOW_KEY" : "";
  const flowGrp = byFlow ? ", COALESCE(FLOW, '(Not set)')" : "";
  const rows = await executeQuery<Record<string, unknown>>(`
    SELECT COALESCE(${col}, '(Not set)') AS GROUP_KEY${flowSel}, COUNT(*) AS ORDERS, SUM(IN_G) AS IN_SUM, SUM(LOSS_G) AS LOSS_SUM
    FROM (${src.sql}) uo
    GROUP BY COALESCE(${col}, '(Not set)')${flowGrp}
    ORDER BY ORDERS DESC
  `, src.binds);
  return rows.map((r) => ({
    key: String(r.GROUP_KEY ?? "(Not set)"), orders: num(r.ORDERS), inKg: kg(r.IN_SUM), lossKg: kg(r.LOSS_SUM),
    ...(byFlow ? { flow: String(r.FLOW_KEY) } : {}),
  }));
}

async function trendRows(src: { sql: string; binds: unknown[] }, grain: YieldGrain, byFlow = false): Promise<YieldPoint[]> {
  const flowSel = byFlow ? ", COALESCE(FLOW, '(Not set)') AS FLOW_KEY" : "";
  const flowGrp = byFlow ? ", COALESCE(FLOW, '(Not set)')" : "";
  const rows = await executeQuery<Record<string, unknown>>(`
    SELECT DATE_TRUNC('${grain}', FINISH_DAY) AS BUCKET_DATE${flowSel}, SUM(IN_G) AS IN_SUM, SUM(LOSS_G) AS LOSS_SUM
    FROM (${src.sql}) uo WHERE FINISH_DAY IS NOT NULL
    GROUP BY DATE_TRUNC('${grain}', FINISH_DAY)${flowGrp}
    ORDER BY BUCKET_DATE
  `, src.binds);
  return rows.map((r) => ({ date: ymd(r.BUCKET_DATE), inKg: kg(r.IN_SUM), lossKg: kg(r.LOSS_SUM), ...(byFlow ? { flow: String(r.FLOW_KEY) } : {}) }));
}

// ── Queries ───────────────────────────────────────────────────────────────────

/** Card totals only — the prior-period comparison. */
export async function getYieldTotals(f: QueryFilters, stage: YieldStage = "upstream", d: YieldDims = {}): Promise<YieldTotals> {
  const src = orders(stage, f, d);
  const r = (await executeQuery<Record<string, unknown>>(`
    SELECT COUNT(*) AS ORDERS, COUNT(DISTINCT MAT_NO) AS MATS, SUM(IN_G) AS IN_SUM, SUM(LOSS_G) AS LOSS_SUM, SUM(DELIV_G) AS DELIV_SUM
      ${stage === "upstream" ? ", SUM(PACK_G) AS PACK_SUM" : ""}
    FROM (${src.sql}) uo
  `, src.binds))[0] ?? {};
  const inKg = kg(r.IN_SUM), lossKg = kg(r.LOSS_SUM);
  return {
    orders: num(r.ORDERS), materials: num(r.MATS), inKg, lossKg, ratePct: rateOf(lossKg, inKg), deliveredKg: kg(r.DELIV_SUM),
    ...(stage === "upstream" ? { packKg: kg(r.PACK_SUM) } : {}),
  };
}

/** Upstream tab bundle (+ the upstream half of the Overview tab). */
export async function getYieldUpstream(f: QueryFilters, d: YieldDims = {}, grain?: string): Promise<YieldUpstreamBundle> {
  const stage: YieldStage = "upstream";
  const src = orders(stage, f, d);
  const [kpiRows, trend, spark, bucketRows, sources, plants] = await Promise.all([
    executeQuery<Record<string, unknown>>(`
      SELECT COUNT(*) AS ORDERS, COUNT(DISTINCT MAT_NO) AS MATS, SUM(IN_G) AS IN_SUM, SUM(LOSS_G) AS LOSS_SUM,
        SUM(DELIV_G) AS DELIV_SUM, SUM(PACK_G) AS PACK_SUM, SUM(SAMPLE_G) AS SAMPLE_SUM,
        ${reasonSums(stage)},
        SUM(FALLBACK) AS FALLBACK_N, SUM(NOCONS) AS NOCONS_N, SUM(NEGPACK) AS NEGPACK_N,
        COUNT_IF(RATE_PCT > ${HIGH_LOSS_PCT.upstream}) AS HIGH_N,
        SUM(IFF(RATE_PCT > ${HIGH_LOSS_PCT.upstream}, LOSS_G, 0)) AS HIGH_LOSS_SUM
      FROM (${src.sql}) uo
    `, src.binds),
    trendRows(src, grainOf(grain)),
    sparkOf(src),
    executeQuery<Record<string, unknown>>(`
      SELECT BUCKET_KEY AS GROUP_KEY, COUNT(*) AS ORDERS, SUM(LOSS_G) AS LOSS_SUM
      FROM (${src.sql}) uo WHERE BUCKET_KEY IS NOT NULL GROUP BY BUCKET_KEY
    `, src.binds),
    groupRows(src, "SRC"),
    groupRows(src, "PLANT_KEY"),
  ]);
  const k = kpiRows[0] ?? {};
  const inKg = kg(k.IN_SUM), lossKg = kg(k.LOSS_SUM);
  return {
    totals: { orders: num(k.ORDERS), materials: num(k.MATS), inKg, lossKg, ratePct: rateOf(lossKg, inKg), deliveredKg: kg(k.DELIV_SUM), packKg: kg(k.PACK_SUM) },
    sampleKg: kg(k.SAMPLE_SUM),
    reasons: reasonsOf(stage, k),
    checks: { fallback: num(k.FALLBACK_N), nocons: num(k.NOCONS_N), negpack: num(k.NEGPACK_N), high: num(k.HIGH_N), highLossKg: kg(k.HIGH_LOSS_SUM) },
    trend,
    spark,
    buckets: bucketRows.map((r) => ({ key: String(r.GROUP_KEY), orders: num(r.ORDERS), lossKg: kg(r.LOSS_SUM) })),
    sources,
    plants,
  };
}

/** Downstream tab bundle (+ the downstream half of the Overview tab). Split by packing type (DIRECT / REFILL). */
export async function getYieldDownstream(f: QueryFilters, d: YieldDims = {}, grain?: string): Promise<YieldDownstreamBundle> {
  const stage: YieldStage = "downstream";
  const src = orders(stage, f, d);
  const [flowRows, matRows, trend, spark, bucketRows, sources, plants] = await Promise.all([
    executeQuery<Record<string, unknown>>(`
      SELECT COALESCE(FLOW, '(Not set)') AS GROUP_KEY, COUNT(*) AS ORDERS, COUNT(DISTINCT MAT_NO) AS MATS,
        SUM(IN_G) AS IN_SUM, SUM(LOSS_G) AS LOSS_SUM, SUM(DELIV_G) AS DELIV_SUM,
        ${reasonSums(stage)},
        SUM(SISA_REUSED_G) AS REUSED_SUM, SUM(SISA_PENDING_G) AS PENDING_SUM,
        SUM(DELIV_PCS) AS PCS_SUM, SUM(REJ_PCS) AS REJ_PCS_SUM, COUNT_IF(R_REFILLNOTUSED > 0) AS REFILL_NC_N,
        SUM(FALLBACK) AS FALLBACK_N, SUM(NONETTO) AS NONETTO_N, COUNT_IF(RATE_PCT > ${HIGH_LOSS_PCT.downstream}) AS HIGH_N
      FROM (${src.sql}) uo
      GROUP BY COALESCE(FLOW, '(Not set)')
      ORDER BY GROUP_KEY
    `, src.binds),
    executeQuery<Record<string, unknown>>(`SELECT COUNT(DISTINCT MAT_NO) AS MATS FROM (${src.sql}) uo`, src.binds),
    trendRows(src, grainOf(grain), true),
    sparkOf(src),
    executeQuery<Record<string, unknown>>(`
      SELECT BUCKET_KEY AS GROUP_KEY, COALESCE(FLOW, '(Not set)') AS FLOW_KEY, COUNT(*) AS ORDERS, SUM(LOSS_G) AS LOSS_SUM
      FROM (${src.sql}) uo WHERE BUCKET_KEY IS NOT NULL
      GROUP BY BUCKET_KEY, COALESCE(FLOW, '(Not set)')
    `, src.binds),
    groupRows(src, "SRC"),
    groupRows(src, "PLANT_KEY", true),
  ]);
  const flows: YieldFlowRow[] = flowRows.map((r) => ({
    key: String(r.GROUP_KEY), orders: num(r.ORDERS), materials: num(r.MATS), inKg: kg(r.IN_SUM), lossKg: kg(r.LOSS_SUM),
    reasons: reasonsOf(stage, r),
    deliveredKg: kg(r.DELIV_SUM), deliveredPcs: num(r.PCS_SUM), rejectPcs: num(r.REJ_PCS_SUM),
    reusedKg: kg(r.REUSED_SUM), pendingKg: kg(r.PENDING_SUM), refillNotUsedOrders: num(r.REFILL_NC_N),
    checks: { fallback: num(r.FALLBACK_N), nonetto: num(r.NONETTO_N), high: num(r.HIGH_N) },
  }));
  const sum = (fn: (r: YieldFlowRow) => number) => flows.reduce((a, r) => a + fn(r), 0);
  const inKg = sum((r) => r.inKg), lossKg = sum((r) => r.lossKg);
  return {
    totals: {
      orders: sum((r) => r.orders), materials: num(matRows[0]?.MATS), inKg, lossKg, ratePct: rateOf(lossKg, inKg),
      deliveredKg: sum((r) => r.deliveredKg), deliveredPcs: sum((r) => r.deliveredPcs), rejectPcs: sum((r) => r.rejectPcs),
    },
    flows,
    trend,
    spark,
    buckets: bucketRows.map((r) => ({ key: String(r.GROUP_KEY), flow: String(r.FLOW_KEY), orders: num(r.ORDERS), lossKg: kg(r.LOSS_SUM) })),
    sources,
    plants,
  };
}

// ── Loss Pareto / Loss by product ─────────────────────────────────────────────

export interface YieldParetoRow { key: string; orders: number; inKg: number; lossKg: number; others?: number }
export interface YieldPareto { rows: YieldParetoRow[]; groups: number; lossKg: number; inKg: number }

/** Σ loss per group of the order source, optionally one packing type ("" = all). Unknown group → empty. */
async function lossByGroup(f: QueryFilters, stage: YieldStage, d: YieldDims, group: string, flow: string, byFlow: boolean) {
  const g = groupDef(stage, group);
  if (!g) return [];
  const src = orders(stage, f, d);
  const flowPred = stage === "downstream" && flow ? "AND FLOW = ?" : "";
  const rows = await executeQuery<Record<string, unknown>>(`
    SELECT COALESCE(NULLIF(${g.col}, ''), '(Not set)') AS GROUP_KEY${byFlow ? ", COALESCE(FLOW, '(Not set)') AS FLOW_KEY" : ""},
      COUNT(*) AS ORDERS, SUM(IN_G) AS IN_SUM, SUM(LOSS_G) AS LOSS_SUM
    FROM (${src.sql}) uo
    WHERE 1 = 1 ${flowPred}
    GROUP BY COALESCE(NULLIF(${g.col}, ''), '(Not set)')${byFlow ? ", COALESCE(FLOW, '(Not set)')" : ""}
  `, [...src.binds, ...(flowPred ? [flow] : [])]);
  return rows.map((r) => ({
    key: String(r.GROUP_KEY), flow: byFlow ? String(r.FLOW_KEY) : undefined,
    orders: num(r.ORDERS), inKg: kg(r.IN_SUM), lossKg: kg(r.LOSS_SUM),
  }));
}

/** Loss Pareto: groups by loss, largest first; the top PARETO_TOP and one "Others" row with the rest. */
export async function getYieldPareto(f: QueryFilters, stage: YieldStage = "upstream", d: YieldDims = {}, group = "sku", flow = ""): Promise<YieldPareto> {
  const all = (await lossByGroup(f, stage, d, group, flow, false)).sort((a, b) => b.lossKg - a.lossKg);
  const top: YieldParetoRow[] = all.slice(0, PARETO_TOP).map(({ key, orders, inKg, lossKg }) => ({ key, orders, inKg, lossKg }));
  const rest = all.slice(PARETO_TOP);
  if (rest.length) {
    top.push({
      key: `Others (${rest.length})`, others: rest.length,
      orders: rest.reduce((a, r) => a + r.orders, 0), inKg: rest.reduce((a, r) => a + r.inKg, 0), lossKg: rest.reduce((a, r) => a + r.lossKg, 0),
    });
  }
  return {
    rows: top, groups: all.length,
    lossKg: all.reduce((a, r) => a + r.lossKg, 0), inKg: all.reduce((a, r) => a + r.inKg, 0),
  };
}

export interface YieldProductCell { orders: number; inKg: number; lossKg: number }
export interface YieldProductRow { key: string; direct: YieldProductCell; refill: YieldProductCell; total: YieldProductCell }
export interface YieldProductTable { rows: YieldProductRow[]; groups: number; total: YieldProductRow }

/** Loss by product (downstream): DIRECT, REFILL and total per product attribute, largest total loss first. */
export async function getYieldProducts(f: QueryFilters, d: YieldDims = {}, group = "brand"): Promise<YieldProductTable> {
  const cells = await lossByGroup(f, "downstream", d, group, "", true);
  const zero = (): YieldProductCell => ({ orders: 0, inKg: 0, lossKg: 0 });
  const add = (c: YieldProductCell, x: YieldProductCell) => { c.orders += x.orders; c.inKg += x.inKg; c.lossKg += x.lossKg; };
  const byKey = new Map<string, YieldProductRow>();
  const total: YieldProductRow = { key: "All", direct: zero(), refill: zero(), total: zero() };
  for (const c of cells) {
    const row = byKey.get(c.key) ?? { key: c.key, direct: zero(), refill: zero(), total: zero() };
    byKey.set(c.key, row);
    const part = c.flow === "REFILL" ? "refill" : "direct";
    add(row[part], c); add(row.total, c); add(total[part], c); add(total.total, c);
  }
  const rows = [...byKey.values()].sort((a, b) => b.total.lossKg - a.total.lossKg);
  return { rows: rows.slice(0, PRODUCT_TABLE_TOP), groups: rows.length, total };
}

// ── Order list ────────────────────────────────────────────────────────────────

export interface YieldOrderRow {
  po: string; matNo: string; matName: string; batch: string; line: string; plant: string; orderType: string; source: string;
  finish: string; inKg: number; deliveredKg: number; lossKg: number; ratePct: number | null; reasons: Record<string, number>;
  flags: string[];
  flow?: string; brand?: string; deliveredPcs?: number; rejectPcs?: number; overfillGPerPc?: number | null;
}

/** Sortable columns (UI key → order-source column). Anything else sorts by loss. */
const SORT_COLS: Record<YieldStage, Record<string, string>> = {
  upstream: {
    po: "PO_NO", material: "MAT_NAME", batch: "BATCH_NO", line: "LINE_KEY", finish: "FINISH_DAY", source: "SRC",
    plant: "PLANT_KEY", type: "ORDER_TYPE", in: "IN_G", deliv: "DELIV_G", loss: "LOSS_G", rate: "RATE_PCT",
  },
  downstream: {
    po: "PO_NO", material: "MAT_NAME", flow: "FLOW", line: "LINE_KEY", finish: "FINISH_DAY", source: "SRC",
    plant: "PLANT_KEY", in: "IN_G", pcs: "DELIV_PCS", rejpcs: "REJ_PCS", overfill: "OVERFILL_GPC", loss: "LOSS_G", rate: "RATE_PCT",
  },
};
export const YIELD_ORDERS_PAGE = 50;
export const YIELD_ORDERS_EXPORT_MAX = 50000;

/**
 * One page of the order list (or the whole list for CSV, up to YIELD_ORDERS_EXPORT_MAX), largest loss first by default.
 * Follows the header filters, the Yield filter card, the tab's cross-filter pick and the search box
 * (PO, material, batch, line — case-insensitive).
 */
export async function getYieldOrders(
  f: QueryFilters, stage: YieldStage = "upstream", d: YieldDims = {}, pick: YieldPick | null = null,
  opts: { page?: number; size?: number; q?: string; sort?: string; dir?: "asc" | "desc" } = {},
) {
  const src = orders(stage, f, d);
  const pw = pickWhere(stage, pick);
  const q = (opts.q ?? "").trim().toLowerCase().replace(/[%_\\]/g, "").slice(0, 60);
  const searchCols = ["PO_NO", "MAT_NAME", "MAT_NO", "BATCH_NO", "LINE_KEY"];
  const qw = q
    ? { sql: `AND (${searchCols.map((c) => `LOWER(COALESCE(${c}, '')) LIKE ?`).join(" OR ")})`, binds: searchCols.map(() => `%${q}%`) }
    : { sql: "", binds: [] as unknown[] };
  const sortCol = SORT_COLS[stage][opts.sort ?? ""] ?? "LOSS_G";
  const dir = opts.dir === "asc" ? "ASC" : "DESC";
  const size = Math.min(Math.max(1, Math.floor(opts.size ?? YIELD_ORDERS_PAGE)), YIELD_ORDERS_EXPORT_MAX);
  const page = Math.max(0, Math.floor(opts.page ?? 0));
  const where = `WHERE 1 = 1 ${pw.sql} ${qw.sql}`;
  const binds = [...src.binds, ...pw.binds, ...qw.binds];
  const [rows, countRows] = await Promise.all([
    executeQuery<Record<string, unknown>>(`
      SELECT * FROM (${src.sql}) uo ${where}
      ORDER BY ${sortCol} ${dir} NULLS LAST, PO_NO
      LIMIT ${size} OFFSET ${page * size}
    `, binds),
    executeQuery<{ N: number }>(`SELECT COUNT(*) AS N FROM (${src.sql}) uo ${where}`, binds),
  ]);
  const high = HIGH_LOSS_PCT[stage];
  const out: YieldOrderRow[] = rows.map((r) => {
    const ratePct = r.RATE_PCT == null ? null : num(r.RATE_PCT);
    const flags = [
      num(r.FALLBACK) === 1 ? "Consumption fallback" : "",
      num(r.NOCONS) === 1 ? "No consumption in SAP or FRO" : "",
      num(r.NEGPACK) === 1 ? "Rejects + samples above delivered" : "",
      num(r.NONETTO) === 1 ? "No FRO sample weighing" : "",
      ratePct != null && ratePct > high ? `Loss above ${high}%` : "",
    ].filter(Boolean);
    return {
      po: String(r.PO_NO ?? ""), matNo: String(r.MAT_NO ?? ""), matName: String(r.MAT_NAME ?? ""), batch: String(r.BATCH_NO ?? ""),
      line: String(r.LINE_KEY ?? ""), plant: String(r.PLANT_KEY ?? ""), orderType: String(r.ORDER_TYPE ?? ""), source: String(r.SRC ?? ""),
      finish: ymd(r.FINISH_DAY), inKg: kg(r.IN_G), deliveredKg: kg(r.DELIV_G), lossKg: kg(r.LOSS_G), ratePct,
      reasons: Object.fromEntries(LOSS_REASONS[stage].map((x) => [x.key, kg(r[REASON_COLS[stage][x.key]])])),
      flags,
      ...(stage === "downstream" ? {
        flow: String(r.FLOW ?? ""), brand: String(r.BRAND ?? ""), deliveredPcs: num(r.DELIV_PCS), rejectPcs: num(r.REJ_PCS),
        overfillGPerPc: r.OVERFILL_GPC == null ? null : num(r.OVERFILL_GPC),
      } : {}),
    };
  });
  return { orders: out, total: num(countRows[0]?.N), page, size };
}

/** Values for the Yield filter card. Lines are prefixed by stage ("up:" mixing, "dn:" packing). */
export async function getYieldOptions() {
  const distinct = (table: string, col: string) => executeQuery<{ VAL: string }>(
    `SELECT DISTINCT ${col} AS VAL FROM ${table} WHERE ${col} IS NOT NULL ORDER BY VAL`, [],
  ).then((r) => r.map((x) => String(x.VAL)));
  const [upTypes, dnTypes, upSrc, dnSrc, mrps, upLines, dnLines, packingTypes, skuGroups, ...productLists] = await Promise.all([
    distinct(UP_TABLE, "ORDER_TYPE_NAME"), distinct(DN_TABLE, "FG_ORDER_TYPE_NAME"),
    distinct(UP_TABLE, "CONSUMPTION_SOURCE_NAME"), distinct(DN_TABLE, "FG_CONSUMPTION_SOURCE_NAME"),
    distinct(DN_TABLE, "FG_MRP_CONTROLLER_NAME"),
    distinct(UP_TABLE, "LINE_NAME"), distinct(DN_TABLE, "FG_LINE_NAME"),
    distinct(DN_TABLE, "PACKING_TYPE_NAME"),
    distinct(UP_TABLE, "SKU_GROUP_NAME"),
    ...DN_PRODUCT_DIMS.map((p) => distinct(DN_TABLE, p.col)),
  ]);
  const merge = (a: string[], b: string[]) => [...new Set([...a, ...b])].sort();
  return {
    orderTypes: merge(upTypes, dnTypes), sources: merge(upSrc, dnSrc), mrps,
    /** Per stage, for the Upstream / Downstream tabs (only the values that exist in that stage) */
    upOrderTypes: upTypes, dnOrderTypes: dnTypes, upSources: upSrc, dnSources: dnSrc,
    lines: [...upLines.map((l) => `up:${l}`), ...dnLines.map((l) => `dn:${l}`)],
    packingTypes,
    skuGroups: skuGroups.filter((v) => v !== ""),
    /** FG product attribute values per dim key (DN_PRODUCT_DIMS) */
    products: Object.fromEntries(DN_PRODUCT_DIMS.map((p, i) => [p.key, productLists[i].filter((v) => v !== "")])) as Record<string, string[]>,
  };
}
