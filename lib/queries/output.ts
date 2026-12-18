// Output FG (pcs) and Bulk (kg): card, per line, mix, stats, PO list.
import { executeQuery } from "@/lib/db";
import type { OutputSel, OutputSelDim } from "@/lib/output/outputSel";
import type { OutputDims } from "@/lib/output/outputDims";
import { bulkRows, FG_SEL_COL, fgRows } from "./outputRows";
import { LT_TABLE, outputPlantWhere, periodDateWhere, plantBinds, plantWhere, type QueryFilters, type TrendGrain, truncUnit } from "./shared";

export type OutputGroupDim = "brand" | "variant" | "su_group";
export type { OutputSel, OutputSelDim } from "@/lib/output/outputSel";

export type BulkGroupDim = "brand" | "variant";

export async function getOutputByLine(filters: QueryFilters, sel?: OutputSel | null, dims?: OutputDims) {
  const src = fgRows(filters, sel, dims);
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

/** FG per brand / variant / SKU group (treemap) and the top 10 SKUs. */
export async function getOutputMix(filters: QueryFilters, dim: OutputGroupDim = "brand", sel?: OutputSel | null, part: "all" | "groups" | "skus" = "all", dims?: OutputDims) {
  const src = fgRows(filters, sel, dims);
  const col = FG_SEL_COL[dim];
  // GRP_RAW, not GRP: with COALESCE(GRP, …) AS GRP, ClickHouse reads GRP in GROUP BY as the alias
  // (Code 215 "not under aggregate function"); Snowflake reads the column.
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

// Output detail stats: distinct SKU + PO counts, and output quantity split by SEDIAAN (pharmaceutical form).
// Uses LT_TABLE date column (PO_FG_DONE_DATE) — slightly different population than getOutputKPI's CORRECTION_DATE;
// counts are approximate but consistent with the Lead Time page's PO population.
export async function getOutputDetailStats(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const pb = plantBinds(filters.plant);
  const pw = plantWhere(filters.plant);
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

export async function getBulkOutputByLine(filters: QueryFilters, sel?: OutputSel | null, dims?: OutputDims) {
  const src = bulkRows(filters, sel, dims);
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

/** Bulk per brand / variant (treemap) and the top 10 bulk SKUs. */
export async function getBulkOutputMix(filters: QueryFilters, dim: BulkGroupDim = "brand", sel?: OutputSel | null, part: "all" | "groups" | "skus" = "all", dims?: OutputDims) {
  const src = bulkRows(filters, sel, dims);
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

/** Bulk realized vs theoretical kg per week / month (Output trend bars, Bulk). */
export async function getBulkOutputTrend(filters: QueryFilters, grain?: TrendGrain, sel?: OutputSel | null, dims?: OutputDims) {
  const src = bulkRows(filters, sel, dims);
  return executeQuery<{ BUCKET: string; QTY_REAL: number; QTY_THEO: number }>(`
    SELECT DATE_TRUNC('${truncUnit(grain)}', CORRECTION_DATE::DATE) AS BUCKET,
      SUM(REALIZATION_QUANTITY) AS QTY_REAL, SUM(THEORETICAL_QUANTITY) AS QTY_THEO
    FROM (${src.sql}) x
    GROUP BY 1
    ORDER BY 1
  `, src.binds);
}

/** Output section mini cards + plant donut, following the plant filter and the Output cross-filter. FG and Bulk
 *  each read their own datamart (fgRows / bulkRows), so the total is the KPI card's; plant = the form's plant. */
export async function getOutputStats(filters: QueryFilters, metric: "fg" | "bulk", sel?: OutputSel | null, dims?: OutputDims) {
  const bulk = metric === "bulk";
  const src = bulk ? bulkRows(filters, sel, dims) : fgRows(filters, sel, dims);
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

/** Per-PO output list for the Output page table. Groups FG by SNFG_NAME, Bulk by NOMO_NAME. Max 300 rows, newest first. */
export async function getOutputPoList(filters: QueryFilters, metric: "fg" | "bulk", sel?: OutputSel | null, dims?: OutputDims) {
  const bulk = metric === "bulk";
  const src = bulk ? bulkRows(filters, sel, dims) : fgRows(filters, sel, dims);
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

/** Distinct dim values for the Output filter card, filtered by header filters and metric. */
export async function getOutputFilterOptions(filters: QueryFilters, metric: "fg" | "bulk") {
  const bulk = metric === "bulk";
  const src = bulk ? bulkRows(filters) : fgRows(filters);
  type Opt = { value: string; label: string };
  const distinct = (col: string, nameCol?: string): Promise<Opt[]> =>
    executeQuery<{ V: string; L: string | null }>(
      `SELECT ${col} AS V, ${nameCol ? `MAX(${nameCol})` : "NULL"} AS L FROM (${src.sql}) x WHERE ${col} IS NOT NULL GROUP BY ${col} ORDER BY V LIMIT 30000`,
      src.binds,
    ).then((rows) => rows.map((r) => ({ value: String(r.V), label: r.L ? `${r.V} · ${r.L}` : String(r.V) })));
  // FG only: values from the lead time rows of the FG POs in range (Activity, Line category)
  const viaLt = (col: string): Promise<Opt[]> => bulk ? Promise.resolve([]) :
    executeQuery<{ V: string }>(
      `SELECT DISTINCT ${col} AS V FROM MIGRATION.CONTROL_TOWER.CT_MANUF_LEADTIME
       WHERE ${col} IS NOT NULL AND PROCESS_ORDER_FG IN (SELECT SNFG_NAME FROM (${src.sql}) x)
       ORDER BY V`,
      src.binds,
    ).then((rows) => rows.map((r) => ({ value: String(r.V), label: String(r.V) })));
  const [po, activity, lineCategory, line, su_group, sku, variant, brand, form] = await Promise.all([
    distinct(bulk ? "NOMO_NAME" : "SNFG_NAME"),
    viaLt("ACTIVITY"),
    viaLt("LINE_CATEGORY"),
    distinct("LINE_NAME"),
    bulk ? Promise.resolve([]) : distinct("SKU_GROUP"),
    bulk ? distinct("COITEM_BULK_CODE", "BULK_NAME") : distinct("COITEM_CODE", "FINISHED_GOOD_NAME"),
    distinct("VARIANT_NAME"),
    distinct("PRODUCT_BRAND_NAME"),
    distinct("MATERIAL_FORM_NAME"),
  ]);
  return { po, activity, lineCategory, line, su_group, sku, variant, brand, form };
}

// Output (Bulk) → PRODUCTION_OUTPUT_OLAH_SAP.REALIZATION_QUANTITY filtered on CORRECTION_DATE
// Output (FG)   → PRODUCTION_OUTPUT_FG_SAP.QUANTITY filtered on CORRECTION_DATE
// Plant filter through the row's form (outputPlantWhere).
export async function getOutputKPI(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("CORRECTION_DATE", filters.period, filters.startDate, filters.endDate);
  const binds = [...dateBinds, ...plantBinds(filters.plant)];
  const [bulk, fgRows] = await Promise.all([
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
    releasedFgPcs: fgRows[0]?.TOTAL_FG ?? 0,
  };
}
