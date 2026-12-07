// Right First Time, Yield (pack + bulk loss) and OEE.
import { executeQuery } from "@/lib/db";
import { bulkRows } from "./outputRows";
import { LT_TABLE, periodDateWhere, plantBinds, plantWhere, type QueryFilters } from "./shared";

// Right First Time → CT_MANUF_LEADTIME: non-ADJUST activities / total activities
// Matches Tableau: SUM(IF ACTIVITY <> "ADJUST" THEN 1 ELSE 0 END) / COUNT(ACTIVITY)
export async function getRightFirstTime(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const rows = await executeQuery<{ RFT_PCT: number }>(`
    SELECT
      COUNT(CASE WHEN ACTIVITY <> 'ADJUST' THEN 1 END) * 100.0
        / NULLIF(COUNT(ACTIVITY), 0) AS RFT_PCT
    FROM ${LT_TABLE}
    WHERE ${datePred}
    ${plantWhere(filters.plant)}
  `, [...dateBinds, ...plantBinds(filters.plant)]);
  return { rftPct: Number((rows[0]?.RFT_PCT ?? 0).toFixed(1)) };
}

// Yield (Pack Loss) → CT_MANUF_KEMAS: QTY_FG_RETUR / QTY_TOTAL
// Yield (Bulk Loss) → PRODUCTION_OUTPUT_OLAH_SAP: (THEORETICAL - REALIZATION) / THEORETICAL
export async function getYieldKPI(filters: QueryFilters) {
  const { sql: kemasDatePred, binds: dateBinds } = periodDateWhere("KEMAS_COMPLETED_AT", filters.period, filters.startDate, filters.endDate);
  const { sql: corrDatePred } = periodDateWhere("CORRECTION_DATE", filters.period, filters.startDate, filters.endDate);
  const [packRows, bulkRows] = await Promise.all([
    executeQuery<{ TOTAL_GOOD: number; TOTAL_RETUR: number; TOTAL_QTY: number }>(`
      SELECT
        SUM(QTY_FG_GOOD)  AS TOTAL_GOOD,
        SUM(QTY_FG_RETUR) AS TOTAL_RETUR,
        SUM(QTY_TOTAL)    AS TOTAL_QTY
      FROM MIGRATION.CONTROL_TOWER.CT_MANUF_KEMAS
      WHERE ${kemasDatePred}
      ${plantWhere(filters.plant)}
    `, [...dateBinds, ...plantBinds(filters.plant)]),
    executeQuery<{ TOTAL_REALIZATION: number; TOTAL_THEORETICAL: number }>(`
      SELECT
        SUM(REALIZATION_QUANTITY) AS TOTAL_REALIZATION,
        SUM(THEORETICAL_QUANTITY) AS TOTAL_THEORETICAL
      FROM DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_OLAH_SAP
      WHERE ${corrDatePred}
    `, dateBinds),
  ]);

  const pack = packRows[0];
  const packLossPct = pack?.TOTAL_QTY > 0
    ? (pack.TOTAL_RETUR / pack.TOTAL_QTY) * 100
    : 0;

  const bulk = bulkRows[0];
  const bulkLossPct = bulk?.TOTAL_THEORETICAL > 0
    ? Math.abs(((bulk.TOTAL_THEORETICAL - bulk.TOTAL_REALIZATION) / bulk.TOTAL_THEORETICAL) * 100)
    : 0;
  const bulkLossKg = (bulk?.TOTAL_THEORETICAL ?? 0) > (bulk?.TOTAL_REALIZATION ?? 0)
    ? bulk.TOTAL_THEORETICAL - bulk.TOTAL_REALIZATION
    : 0;

  return {
    bulkLossPct: Number(bulkLossPct.toFixed(1)),
    packLossPct: Number(packLossPct.toFixed(1)),
    bulkLossKg: Math.round(bulkLossKg),
  };
}

// OEE → CT_MANUF_KEMAS: Quality × Performance per plant + component breakdown
export async function getOEEByPlant(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("KEMAS_COMPLETED_AT", filters.period, filters.startDate, filters.endDate);
  return executeQuery<{ PLANT: string; OEE: number; QUALITY: number; PERFORMANCE: number }>(`
    SELECT
      PLANT,
      AVG(CASE WHEN QTY_TOTAL > 0 THEN QTY_FG_GOOD::FLOAT / QTY_TOTAL ELSE 0 END) * 100 AS QUALITY,
      AVG(CASE WHEN ACTIVITY_PRODUCTIVITY_STD > 0
              THEN LEAST(PRODUCTIVITY::FLOAT / ACTIVITY_PRODUCTIVITY_STD, 1.0)
              ELSE 0 END) * 100 AS PERFORMANCE,
      AVG(
        (CASE WHEN QTY_TOTAL > 0 THEN QTY_FG_GOOD::FLOAT / QTY_TOTAL ELSE 0 END) *
        (CASE WHEN ACTIVITY_PRODUCTIVITY_STD > 0
              THEN LEAST(PRODUCTIVITY::FLOAT / ACTIVITY_PRODUCTIVITY_STD, 1.0)
              ELSE 0 END)
      ) * 100 AS OEE
    FROM MIGRATION.CONTROL_TOWER.CT_MANUF_KEMAS
    WHERE ${datePred}
    ${plantWhere(filters.plant)}
    GROUP BY PLANT
  `, [...dateBinds, ...plantBinds(filters.plant)]);
}
