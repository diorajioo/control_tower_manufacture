// Filtered Output rows (FG + Bulk datamarts) as an SQL source + binds. Internal: shared by output.ts and trends.ts.
import type { OutputSel, OutputSelDim } from "@/lib/output/outputSel";
import { dimsSql, type OutputDims } from "@/lib/output/outputDims";
import { OUTPUT_PLANT_SQL, outputPlantWhere, periodDateWhere, plantBinds, type QueryFilters } from "./shared";

// ── Output — FG (Tactical → Output and the Output trend) ─────────────────────────────────────────────────────
// One source for every FG chart: PRODUCTION_OUTPUT_FG_SAP, pcs, dated by CORRECTION_DATE — the same rows as the
// FG KPI card, so every breakdown adds up to the card (before 2026-11-02 the breakdowns read RELEASE_QTY per PO from
// the lead time data on PO_FG_DONE_DATE, and the line chart counted a PO on every line it passed). A row = one FG
// release: SNFG_NAME = FG process order, COITEM_CODE / FINISHED_GOOD_NAME = SKU, LINE_NAME = filling / packing line.
// Plant = the plant of the row's form (OUTPUT_PLANT_SQL). SKU group is not in the datamart — it comes from the PO's
// lead time rows.


export const OUTPUT_NOT_SET = "(Not set)";
export const FG_SEL_COL: Record<OutputSelDim, string> = {
  brand: "PRODUCT_BRAND_NAME", variant: "VARIANT_NAME", su_group: "SKU_GROUP", line: "LINE_NAME", form: "MATERIAL_FORM_NAME",
};

/** Filtered FG rows (with SKU_GROUP and PLANT) as an SQL source + its binds. */
export function fgRows(filters: QueryFilters, sel?: OutputSel | null, dims?: OutputDims): { sql: string; binds: unknown[] } {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("b.CORRECTION_DATE", filters.period, filters.startDate, filters.endDate);
  const col = sel ? FG_SEL_COL[sel.dim] : undefined;
  const selSql = !col ? "" : sel!.value === OUTPUT_NOT_SET ? `AND ${col} IS NULL` : `AND ${col} = ?`;
  const selBinds = !col || sel!.value === OUTPUT_NOT_SET ? [] : [sel!.value];
  const { sql: dimSql, binds: dimBinds } = dimsSql(dims, false);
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
      WHERE 1 = 1 ${selSql}
      ${dimSql}`,
    binds: [...dateBinds, ...plantBinds(filters.plant), ...selBinds, ...dimBinds],
  };
}

/** FG per filling / packing line: process orders, released pcs, share of the total. */

// ── Output — Bulk (Tactical → Output, FG / Bulk toggle = Bulk) ────────────────────────────────────────────────
// One source for every Bulk chart: PRODUCTION_OUTPUT_OLAH_SAP, kg, dated by CORRECTION_DATE (same as the
// Bulk KPI card). A row = one bulk batch: NOMO_NAME = bulk process order, COITEM_BULK_CODE / BULK_NAME = bulk SKU.
// Cross-filter (OutputSel) reads the batch's own columns; SKU group does not exist for bulk.
export const BULK_SEL_COL: Partial<Record<OutputSelDim, string>> = {
  brand: "PRODUCT_BRAND_NAME", variant: "VARIANT_NAME", line: "LINE_NAME", form: "MATERIAL_FORM_NAME",
};


/** Filtered bulk rows (with PLANT) as an SQL source + its binds. */
export function bulkRows(filters: QueryFilters, sel?: OutputSel | null, dims?: OutputDims): { sql: string; binds: unknown[] } {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("b.CORRECTION_DATE", filters.period, filters.startDate, filters.endDate);
  const col = sel ? BULK_SEL_COL[sel.dim] : undefined;
  const selSql = !col ? "" : sel!.value === OUTPUT_NOT_SET ? `AND b.${col} IS NULL` : `AND b.${col} = ?`;
  const selBinds = !col || sel!.value === OUTPUT_NOT_SET ? [] : [sel!.value];
  const { sql: dimSql, binds: dimBinds } = dimsSql(dims, true);
  return {
    sql: `
      SELECT b.*, ${OUTPUT_PLANT_SQL} AS PLANT
      FROM DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_OLAH_SAP b
      WHERE ${datePred}
        ${outputPlantWhere(filters.plant)}
        ${selSql}
        ${dimSql}`,
    binds: [...dateBinds, ...plantBinds(filters.plant), ...selBinds, ...dimBinds],
  };
}

/** Bulk per mixing line: batches, realized vs theoretical kg, share of the total. */
