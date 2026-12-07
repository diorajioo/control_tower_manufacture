import type { OutputSel, OutputSelDim } from "@/lib/outputSel";
import { executeQuery } from "@/lib/db";
import { type QueryFilters, type TrendGrain, truncUnit, hasPlant, plantBinds, periodDateWhere } from "./shared";
import { LT_TABLE } from "./leadtime";

export type OutputGroupDim = "brand" | "variant" | "su_group";
export type BulkGroupDim = "brand" | "variant";
export type { OutputSel, OutputSelDim } from "@/lib/outputSel";

// Output's plant = the plant of its form (user decision 2026-11-02): LIQUID→J2, SEMISOLID→J4, POWDER→J1, J6→J6.
const OUTPUT_FORM_PLANT: Record<string, string> = { LIQUID: "J2", SEMISOLID: "J4", POWDER: "J1", J6: "J6" };
export const OUTPUT_PLANT_SQL = `CASE MATERIAL_FORM_NAME ${Object.entries(OUTPUT_FORM_PLANT).map(([f, p]) => `WHEN '${f}' THEN '${p}'`).join(" ")} ELSE '${"(Not set)"}' END`;
export const outputPlantWhere = (plant?: string) => (hasPlant(plant) ? `AND ${OUTPUT_PLANT_SQL} = ?` : "");

const OUTPUT_NOT_SET = "(Not set)";
const FG_SEL_COL: Record<OutputSelDim, string> = {
  brand: "PRODUCT_BRAND_NAME", variant: "VARIANT_NAME", su_group: "SKU_GROUP", line: "LINE_NAME", form: "MATERIAL_FORM_NAME",
};
const BULK_SEL_COL: Partial<Record<OutputSelDim, string>> = {
  brand: "PRODUCT_BRAND_NAME", variant: "VARIANT_NAME", line: "LINE_NAME", form: "MATERIAL_FORM_NAME",
};

/** Filtered FG rows (with SKU_GROUP and PLANT) as an SQL source + its binds. */
export function fgRows(filters: QueryFilters, sel?: OutputSel | null): { sql: string; binds: unknown[] } {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("b.CORRECTION_DATE", filters.period, filters.startDate, filters.endDate);
  const col = sel ? FG_SEL_COL[sel.dim] : undefined;
  const selSql = !col ? "" : sel!.value === OUTPUT_NOT_SET ? `AND ${col} IS NULL` : `AND ${col} = ?`;
  const selBinds = !col || sel!.value === OUTPUT_NOT_SET ? [] : [sel!.value];
  return {
    sql: `
      SELECT * FROM (
        SELECT b.*, g.SKU_GROUP, ${OUTPUT_PLANT_SQL} AS PLANT
        FROM DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_FG_SAP b
        LEFT JOIN (SELECT PROCESS_ORDER_FG, MAX(SKU_GROUP) AS SKU_GROUP FROM MIGRATION.CONTROL_TOWER.CT_MANUF_LEADTIME GROUP BY PROCESS_ORDER_FG) g
          ON g.PROCESS_ORDER_FG = b.SNFG_NAME
        WHERE ${datePred}
          ${outputPlantWhere(filters.plant)}
      ) f
      WHERE 1 = 1 ${selSql}`,
    binds: [...dateBinds, ...plantBinds(filters.plant), ...selBinds],
  };
}

/** Filtered bulk rows (with PLANT) as an SQL source + its binds. */
export function bulkRows(filters: QueryFilters, sel?: OutputSel | null): { sql: string; binds: unknown[] } {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("b.CORRECTION_DATE", filters.period, filters.startDate, filters.endDate);
  const col = sel ? BULK_SEL_COL[sel.dim] : undefined;
  const selSql = !col ? "" : sel!.value === OUTPUT_NOT_SET ? `AND b.${col} IS NULL` : `AND b.${col} = ?`;
  const selBinds = !col || sel!.value === OUTPUT_NOT_SET ? [] : [sel!.value];
  return {
    sql: `
      SELECT b.*, ${OUTPUT_PLANT_SQL} AS PLANT
      FROM DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_OLAH_SAP b
      WHERE ${datePred}
        ${outputPlantWhere(filters.plant)}
        ${selSql}`,
    binds: [...dateBinds, ...plantBinds(filters.plant), ...selBinds],
  };
}

/** Output trend per plant from a source (FG or Bulk). */
export function outputTrendByPlant(src: { sql: string; binds: unknown[] }, qty: string, unit: TrendGrain) {
  return executeQuery<{ WEEK: string; PLANT: string; KPI_VALUE: number }>(`
    SELECT WEEK, PLANT_KEY AS PLANT, SUM(QTY) AS KPI_VALUE
    FROM (SELECT DATE_TRUNC('${unit}', CORRECTION_DATE::DATE) AS WEEK, PLANT AS PLANT_KEY, ${qty} AS QTY FROM (${src.sql}) x) f
    GROUP BY WEEK, PLANT_KEY
    UNION ALL
    SELECT DATE_TRUNC('${unit}', CORRECTION_DATE::DATE) AS WEEK, 'All plants' AS PLANT, SUM(${qty}) AS KPI_VALUE
    FROM (${src.sql}) x
    GROUP BY 1
    ORDER BY WEEK
  `, [...src.binds, ...src.binds]);
}

export async function getOutputByLine(filters: QueryFilters, sel?: OutputSel | null) {
  const src = fgRows(filters, sel);
  return executeQuery<{ LINE_NAME: string; QTY_PO: number; QTY_REAL: number; PCT_CONTRIBUTION: number }>(`
    WITH b AS (SELECT COALESCE(x.LINE_NAME, '(Not set)') AS LINE_KEY, x.* FROM (${src.sql}) x),
    totals AS (SELECT NULLIF(SUM(QUANTITY), 0) AS grand_total FROM b)
    SELECT b.LINE_KEY AS LINE_NAME,
      COUNT(DISTINCT b.SNFG_NAME)                      AS QTY_PO,
      SUM(b.QUANTITY)                                  AS QTY_REAL,
      SUM(b.QUANTITY) * 100.0 / MAX(t.grand_total)     AS PCT_CONTRIBUTION
    FROM b CROSS JOIN totals t
    GROUP BY b.LINE_KEY
    ORDER BY QTY_REAL DESC
  `, src.binds);
}

export async function getOutputMix(filters: QueryFilters, dim: OutputGroupDim = "brand", sel?: OutputSel | null, part: "all" | "groups" | "skus" = "all") {
  const src = fgRows(filters, sel);
  const col = FG_SEL_COL[dim];
  const [groups, skus] = await Promise.all([
    part === "skus" ? Promise.resolve([]) : executeQuery<{ GRP: string; QTY_PO: number; QTY_REAL: number }>(`
      SELECT COALESCE(GRP_RAW, '(Not set)') AS GRP, COUNT(DISTINCT SNFG_NAME) AS QTY_PO, SUM(QUANTITY) AS QTY_REAL
      FROM (SELECT ${col} AS GRP_RAW, SNFG_NAME, QUANTITY FROM (${src.sql}) x) g
      GROUP BY COALESCE(GRP_RAW, '(Not set)')
      ORDER BY QTY_REAL DESC
    `, src.binds),
    part === "groups" ? Promise.resolve([]) : executeQuery<{ PRODUCT_CODE: string; PRODUCT_NAME: string; QTY_PO: number; QTY_REAL: number; PCT_CONTRIBUTION: number }>(`
      WITH b AS (${src.sql}),
      totals AS (SELECT NULLIF(SUM(QUANTITY), 0) AS GRAND_TOTAL FROM b)
      SELECT b.COITEM_CODE AS PRODUCT_CODE, MAX(b.FINISHED_GOOD_NAME) AS PRODUCT_NAME,
        COUNT(DISTINCT b.SNFG_NAME) AS QTY_PO, SUM(b.QUANTITY) AS QTY_REAL,
        SUM(b.QUANTITY) * 100.0 / MAX(t.GRAND_TOTAL) AS PCT_CONTRIBUTION
      FROM b CROSS JOIN totals t
      WHERE b.COITEM_CODE IS NOT NULL
      GROUP BY b.COITEM_CODE
      ORDER BY QTY_REAL DESC
      LIMIT 10
    `, src.binds),
  ]);
  return { groups, skus };
}

export async function getOutputDetailStats(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const pb = plantBinds(filters.plant);
  const pw = hasPlant(filters.plant) ? `AND PLANT = ?` : "";
  const [countRows, formRows] = await Promise.all([
    executeQuery<{ SKU_COUNT: number; PO_COUNT: number }>(`
      SELECT
        COUNT(DISTINCT PRODUCT_CODE)    AS SKU_COUNT,
        COUNT(DISTINCT PROCESS_ORDER_FG) AS PO_COUNT
      FROM ${LT_TABLE}
      WHERE ${datePred}
        AND PRODUCT_CODE IS NOT NULL
        ${pw}
    `, [...dateBinds, ...pb]),
    executeQuery<{ FORM: string; TOTAL_QTY: number }>(`
      WITH per_po AS (
        SELECT PROCESS_ORDER_FG,
          MAX(SEDIAAN)     AS sediaan_val,
          MAX(RELEASE_QTY) AS qty
        FROM ${LT_TABLE}
        WHERE ${datePred}
          AND SEDIAAN IS NOT NULL
          AND RELEASE_QTY IS NOT NULL
          ${pw}
        GROUP BY PROCESS_ORDER_FG
      )
      SELECT sediaan_val AS FORM, SUM(qty) AS TOTAL_QTY
      FROM per_po
      GROUP BY sediaan_val
      ORDER BY TOTAL_QTY DESC
    `, [...dateBinds, ...pb]),
  ]);
  return {
    skuCount: Number(countRows[0]?.SKU_COUNT ?? 0),
    poCount:  Number(countRows[0]?.PO_COUNT  ?? 0),
    byForm: formRows.map((r) => ({ form: r.FORM ?? "Other", qty: Number(r.TOTAL_QTY ?? 0) })),
  };
}

export async function getBulkOutputByLine(filters: QueryFilters, sel?: OutputSel | null) {
  const src = bulkRows(filters, sel);
  return executeQuery<{ LINE_NAME: string; QTY_PO: number; QTY_REAL: number; QTY_THEO: number; PCT_CONTRIBUTION: number }>(`
    WITH b AS (SELECT COALESCE(x.LINE_NAME, '(Not set)') AS LINE_KEY, x.* FROM (${src.sql}) x),
    totals AS (SELECT NULLIF(SUM(REALIZATION_QUANTITY), 0) AS grand_total FROM b)
    SELECT b.LINE_KEY AS LINE_NAME,
      COUNT(DISTINCT b.NOMO_NAME)                                  AS QTY_PO,
      SUM(b.REALIZATION_QUANTITY)                                  AS QTY_REAL,
      SUM(b.THEORETICAL_QUANTITY)                                  AS QTY_THEO,
      SUM(b.REALIZATION_QUANTITY) * 100.0 / MAX(t.grand_total)     AS PCT_CONTRIBUTION
    FROM b CROSS JOIN totals t
    GROUP BY b.LINE_KEY
    ORDER BY QTY_REAL DESC
  `, src.binds);
}

export async function getBulkOutputMix(filters: QueryFilters, dim: BulkGroupDim = "brand", sel?: OutputSel | null, part: "all" | "groups" | "skus" = "all") {
  const src = bulkRows(filters, sel);
  const col = dim === "variant" ? "VARIANT_NAME" : "PRODUCT_BRAND_NAME";
  const [groups, skus] = await Promise.all([
    part === "skus" ? Promise.resolve([]) : executeQuery<{ GRP: string; QTY_PO: number; QTY_REAL: number }>(`
      SELECT COALESCE(GRP_RAW, '(Not set)') AS GRP, COUNT(DISTINCT NOMO_NAME) AS QTY_PO, SUM(REALIZATION_QUANTITY) AS QTY_REAL
      FROM (SELECT ${col} AS GRP_RAW, NOMO_NAME, REALIZATION_QUANTITY FROM (${src.sql}) x) g
      GROUP BY COALESCE(GRP_RAW, '(Not set)')
      ORDER BY QTY_REAL DESC
    `, src.binds),
    part === "groups" ? Promise.resolve([]) : executeQuery<{ PRODUCT_CODE: string; PRODUCT_NAME: string; QTY_PO: number; QTY_REAL: number; PCT_CONTRIBUTION: number }>(`
      WITH b AS (${src.sql}),
      totals AS (SELECT NULLIF(SUM(REALIZATION_QUANTITY), 0) AS GRAND_TOTAL FROM b)
      SELECT b.COITEM_BULK_CODE AS PRODUCT_CODE, MAX(b.BULK_NAME) AS PRODUCT_NAME,
        COUNT(DISTINCT b.NOMO_NAME) AS QTY_PO, SUM(b.REALIZATION_QUANTITY) AS QTY_REAL,
        SUM(b.REALIZATION_QUANTITY) * 100.0 / MAX(t.GRAND_TOTAL) AS PCT_CONTRIBUTION
      FROM b CROSS JOIN totals t
      WHERE b.COITEM_BULK_CODE IS NOT NULL
      GROUP BY b.COITEM_BULK_CODE
      ORDER BY QTY_REAL DESC
      LIMIT 10
    `, src.binds),
  ]);
  return { groups, skus };
}

export async function getBulkOutputTrend(filters: QueryFilters, grain?: TrendGrain, sel?: OutputSel | null) {
  const src = bulkRows(filters, sel);
  return executeQuery<{ BUCKET: string; QTY_REAL: number; QTY_THEO: number }>(`
    SELECT DATE_TRUNC('${truncUnit(grain)}', CORRECTION_DATE::DATE) AS BUCKET,
      SUM(REALIZATION_QUANTITY) AS QTY_REAL, SUM(THEORETICAL_QUANTITY) AS QTY_THEO
    FROM (${src.sql}) x
    GROUP BY 1
    ORDER BY 1
  `, src.binds);
}

export async function getOutputStats(filters: QueryFilters, metric: "fg" | "bulk", sel?: OutputSel | null) {
  const bulk = metric === "bulk";
  const src = bulk ? bulkRows(filters, sel) : fgRows(filters, sel);
  const c = bulk
    ? { qty: "REALIZATION_QUANTITY", theo: "SUM(THEORETICAL_QUANTITY)", sku: "COITEM_BULK_CODE", po: "NOMO_NAME" }
    : { qty: "QUANTITY", theo: "NULL", sku: "COITEM_CODE", po: "SNFG_NAME" };
  const [tot, byPlant] = await Promise.all([
    executeQuery<{ TOTAL: number; THEO: number | null; SKU_COUNT: number; PO_COUNT: number }>(`
      SELECT SUM(${c.qty}) AS TOTAL, ${c.theo} AS THEO, COUNT(DISTINCT ${c.sku}) AS SKU_COUNT, COUNT(DISTINCT ${c.po}) AS PO_COUNT
      FROM (${src.sql}) x`, src.binds),
    executeQuery<{ GRP: string; QTY: number }>(`
      SELECT PLANT AS GRP, SUM(${c.qty}) AS QTY FROM (${src.sql}) x GROUP BY 1 ORDER BY QTY DESC`, src.binds),
  ]);
  return { total: Number(tot[0]?.TOTAL ?? 0), theoretical: tot[0]?.THEO == null ? null : Number(tot[0].THEO),
    skuCount: Number(tot[0]?.SKU_COUNT ?? 0), poCount: Number(tot[0]?.PO_COUNT ?? 0),
    byPlant: byPlant.map((r) => ({ name: r.GRP, qty: Number(r.QTY ?? 0) })) };
}

export async function getOutputPoList(filters: QueryFilters, metric: "fg" | "bulk", sel?: OutputSel | null) {
  const bulk = metric === "bulk";
  const src = bulk ? bulkRows(filters, sel) : fgRows(filters, sel);
  if (bulk) {
    const rows = await executeQuery<{ PO: string; SKU_CODE: string; SKU_NAME: string; PLANT: string; QTY: number; THEO_QTY: number; RELEASE_DATE: string; LINE_NAME: string }>(`
      SELECT
        NOMO_NAME        AS PO,
        COITEM_BULK_CODE AS SKU_CODE,
        MAX(BULK_NAME)   AS SKU_NAME,
        PLANT,
        SUM(REALIZATION_QUANTITY)  AS QTY,
        SUM(THEORETICAL_QUANTITY)  AS THEO_QTY,
        MAX(CORRECTION_DATE)       AS RELEASE_DATE,
        MAX(LINE_NAME)             AS LINE_NAME
      FROM (${src.sql}) b
      GROUP BY NOMO_NAME, COITEM_BULK_CODE, PLANT
      ORDER BY MAX(CORRECTION_DATE) DESC, SUM(REALIZATION_QUANTITY) DESC
      LIMIT 300
    `, src.binds);
    return rows.map((r) => ({
      po:       String(r.PO       ?? ""),
      skuCode:  String(r.SKU_CODE ?? ""),
      skuName:  String(r.SKU_NAME ?? ""),
      plant:    String(r.PLANT    ?? ""),
      qty:      Number(r.QTY      ?? 0),
      theoQty:  r.THEO_QTY == null ? null : Number(r.THEO_QTY),
      date:     r.RELEASE_DATE ? new Date(r.RELEASE_DATE).toISOString().slice(0, 10) : "",
      line:     String(r.LINE_NAME ?? ""),
    }));
  }
  const rows = await executeQuery<{ PO: string; SKU_CODE: string; SKU_NAME: string; PLANT: string; QTY: number; RELEASE_DATE: string; LINE_NAME: string }>(`
    SELECT
      SNFG_NAME              AS PO,
      COITEM_CODE            AS SKU_CODE,
      MAX(FINISHED_GOOD_NAME) AS SKU_NAME,
      PLANT,
      SUM(QUANTITY)          AS QTY,
      MAX(CORRECTION_DATE)   AS RELEASE_DATE,
      MAX(LINE_NAME)         AS LINE_NAME
    FROM (${src.sql}) b
    GROUP BY SNFG_NAME, COITEM_CODE, PLANT
    ORDER BY MAX(CORRECTION_DATE) DESC, SUM(QUANTITY) DESC
    LIMIT 300
  `, src.binds);
  return rows.map((r) => ({
    po:       String(r.PO       ?? ""),
    skuCode:  String(r.SKU_CODE ?? ""),
    skuName:  String(r.SKU_NAME ?? ""),
    plant:    String(r.PLANT    ?? ""),
    qty:      Number(r.QTY      ?? 0),
    theoQty:  null as null,
    date:     r.RELEASE_DATE ? new Date(r.RELEASE_DATE).toISOString().slice(0, 10) : "",
    line:     String(r.LINE_NAME ?? ""),
  }));
}

export async function getOutputKPI(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("CORRECTION_DATE", filters.period, filters.startDate, filters.endDate);
  const binds = [...dateBinds, ...plantBinds(filters.plant)];
  const [bulk, fg] = await Promise.all([
    executeQuery<{ TOTAL_BULK: number }>(`
      SELECT SUM(REALIZATION_QUANTITY) AS TOTAL_BULK
      FROM DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_OLAH_SAP
      WHERE ${datePred}
        ${outputPlantWhere(filters.plant)}
    `, binds),
    executeQuery<{ TOTAL_FG: number }>(`
      SELECT SUM(QUANTITY) AS TOTAL_FG
      FROM DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_FG_SAP
      WHERE ${datePred}
        ${outputPlantWhere(filters.plant)}
    `, binds),
  ]);

  return {
    acceptedBulkKg: bulk[0]?.TOTAL_BULK ?? 0,
    releasedFgPcs: fg[0]?.TOTAL_FG ?? 0,
  };
}

export async function getOutputWeekly(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("CORRECTION_DATE", filters.period, filters.startDate, filters.endDate);
  return executeQuery<{ WEEK: string; TOTAL_FG: number }>(`
    SELECT
      DATE_TRUNC('week', CORRECTION_DATE::DATE) AS WEEK,
      SUM(QUANTITY) AS TOTAL_FG
    FROM DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_FG_SAP
    WHERE ${datePred}
      ${outputPlantWhere(filters.plant)}
    GROUP BY 1
    ORDER BY 1
  `, [...dateBinds, ...plantBinds(filters.plant)]);
}

export async function getBulkOutputWeekly(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("CORRECTION_DATE", filters.period, filters.startDate, filters.endDate);
  return executeQuery<{ WEEK: string; TOTAL_BULK: number }>(`
    SELECT
      DATE_TRUNC('week', CORRECTION_DATE::DATE) AS WEEK,
      SUM(REALIZATION_QUANTITY) AS TOTAL_BULK
    FROM DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_OLAH_SAP
    WHERE ${datePred}
      ${outputPlantWhere(filters.plant)}
    GROUP BY 1
    ORDER BY 1
  `, [...dateBinds, ...plantBinds(filters.plant)]);
}

export async function getYieldWeekly(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("CORRECTION_DATE", filters.period, filters.startDate, filters.endDate);
  return executeQuery<{ WEEK: string; BULK_LOSS_PCT: number }>(`
    SELECT
      DATE_TRUNC('week', CORRECTION_DATE::DATE) AS WEEK,
      ABS(SUM(THEORETICAL_QUANTITY) - SUM(REALIZATION_QUANTITY)) / NULLIF(SUM(THEORETICAL_QUANTITY), 0) * 100 AS BULK_LOSS_PCT
    FROM DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_OLAH_SAP
    WHERE ${datePred}
    GROUP BY 1
    ORDER BY 1
  `, dateBinds);
}
