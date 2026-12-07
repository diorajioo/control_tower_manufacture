import { executeQuery } from "@/lib/db";
import { prodDate, PROD_TODAY_SQL } from "@/lib/productionDay";

export interface QueryFilters {
  plant?: string;
  startDate?: string;
  endDate?: string;
  period?: string;
  leadTimeType?: string;
  timeUnit?: string;
  /** Lead Time page filters (PO-level) — only read by lead time queries via ltWhere() / ltBinds() */
  lt?: import("@/lib/leadTimeFilters").LtDims;
}

export type TrendGrain = "week" | "month";
export const truncUnit = (grain?: string): TrendGrain => (grain === "month" ? "month" : "week");

export const hasPlant = (plant?: string): plant is string => !!plant && plant !== "All Plant";
export const plantWhere = (plant?: string, col = "PLANT") => (hasPlant(plant) ? `AND ${col} = ?` : "");
export const plantBinds = (plant?: string): unknown[] => (hasPlant(plant) ? [plant] : []);

const DATE_ONLY_COLS = new Set(["CORRECTION_DATE"]);
const dayOf = (col: string) => (DATE_ONLY_COLS.has(col.replace(/^\w+\./, "")) ? `${col}::DATE` : prodDate(col));

export function periodDateWhere(
  col: string,
  period?: string,
  start?: string,
  end?: string
): { sql: string; binds: unknown[] } {
  const d = dayOf(col);
  const t = PROD_TODAY_SQL;
  switch (period) {
    case "Today":
      return { sql: `${d} = ${t}`, binds: [] };
    case "This Week":
      return { sql: `DATEADD('day', 1-DAYOFWEEKISO(${d}), ${d}) = DATEADD('day', 1-DAYOFWEEKISO(${t}), ${t})`, binds: [] };
    case "Last Week":
      return { sql: `DATEADD('day', 1-DAYOFWEEKISO(${d}), ${d}) = DATEADD('day', 1-DAYOFWEEKISO(DATEADD('week',-1,${t})), DATEADD('week',-1,${t}))`, binds: [] };
    case "This Month":
      return { sql: `DATE_TRUNC('month', ${d}) = DATE_TRUNC('month', ${t})`, binds: [] };
    case "Last Month":
      return { sql: `DATE_TRUNC('month', ${d}) = DATE_TRUNC('month', DATEADD('month',-1,${t}))`, binds: [] };
    case "YTD":
      return { sql: `${d} BETWEEN DATE_TRUNC('year', ${t}) AND ${t}`, binds: [] };
    case "30D":
      return { sql: `${d} BETWEEN DATEADD('day',-30,${t}) AND ${t}`, binds: [] };
    case "90D":
      return { sql: `${d} BETWEEN DATEADD('day',-90,${t}) AND ${t}`, binds: [] };
    case "6M":
      return { sql: `${d} BETWEEN DATEADD('month',-6,${t}) AND ${t}`, binds: [] };
    default:
      return { sql: `${d} BETWEEN ?::DATE AND ?::DATE`, binds: [start, end] };
  }
}

export async function getPlantList() {
  const rows = await executeQuery<{ PLANT: string }>(`
    SELECT DISTINCT PLANT
    FROM MIGRATION.CONTROL_TOWER.CT_MANUF_TRENDS
    WHERE PLANT IS NOT NULL
    ORDER BY PLANT
  `);
  return rows.map((r) => r.PLANT);
}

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
