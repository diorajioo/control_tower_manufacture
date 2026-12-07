import type { OutputSel } from "@/lib/outputSel";
import { executeQuery } from "@/lib/db";
import { LEAD_TIME_START_SQL, NDC_RECEIVED_AT_SQL, LEAD_TIME_TARGET_DAYS } from "@/lib/leadTimeDefinition";
import { prodDate } from "@/lib/productionDay";
import { type QueryFilters, type TrendGrain, truncUnit, plantWhere, plantBinds } from "./shared";
import { LT_TABLE } from "./leadtime";
import { fgRows, bulkRows, outputTrendByPlant } from "./output";
import { E2E_MH_SQL, E2E_ROW_SQL, E2E_VALID_SQL } from "./productivity";

export async function getTrendsData(filters: QueryFilters) {
  return executeQuery<{
    WEEK: string;
    PLANT: string;
    AVG_LEADTIME: number;
    RELEASE_BULK: number;
    RELEASE_FG: number;
  }>(`
    SELECT
      DATE_TRUNC('week', ${prodDate("PO_FG_DONE_DATE")}) AS WEEK,
      PLANT,
      AVG(LEADTIME_IN_DAY)  AS AVG_LEADTIME,
      SUM(RELEASE_BULK)     AS RELEASE_BULK,
      SUM(RELEASE_FG)       AS RELEASE_FG
    FROM MIGRATION.CONTROL_TOWER.CT_MANUF_TRENDS
    WHERE ${prodDate("PO_FG_DONE_DATE")} BETWEEN ?::DATE AND ?::DATE
    ${plantWhere(filters.plant)}
    GROUP BY 1, 2
    ORDER BY 1
  `, [filters.startDate, filters.endDate, ...plantBinds(filters.plant)]);
}

export async function getTrendKPIByPlant(
  filters: QueryFilters & { kpiType?: string; grain?: TrendGrain; outputSel?: OutputSel | null }
) {
  const { startDate, endDate, plant, kpiType = "leadtime" } = filters;
  const unit = truncUnit(filters.grain);
  const dateRange = "?::DATE AND ?::DATE";
  const pf = plantWhere(plant);

  switch (kpiType) {
    case "leadtime":
      return executeQuery<{ WEEK: string; PLANT: string; KPI_VALUE: number; N: number; LATE: number }>(`
        WITH base AS (
          SELECT PROCESS_ORDER_FG, PLANT, ACTIVITY, ACTIVITY_START, ACTIVITY_STOP,
            DATE_TRUNC('${unit}', ${prodDate("PO_FG_DONE_DATE")}) AS WEEK
          FROM ${LT_TABLE}
          WHERE ${prodDate("PO_FG_DONE_DATE")} BETWEEN ${dateRange}
            ${pf}
        ),
        by_plant AS (
          SELECT PROCESS_ORDER_FG, WEEK, PLANT,
            DATEDIFF('minute', ${LEAD_TIME_START_SQL}, ${NDC_RECEIVED_AT_SQL}) / 1440.0 AS po_days
          FROM base
          GROUP BY PROCESS_ORDER_FG, WEEK, PLANT
          HAVING ${LEAD_TIME_START_SQL} IS NOT NULL AND ${NDC_RECEIVED_AT_SQL} IS NOT NULL
        ),
        by_po AS (
          SELECT PROCESS_ORDER_FG, WEEK,
            DATEDIFF('minute', ${LEAD_TIME_START_SQL}, ${NDC_RECEIVED_AT_SQL}) / 1440.0 AS po_days
          FROM base
          GROUP BY PROCESS_ORDER_FG, WEEK
          HAVING ${LEAD_TIME_START_SQL} IS NOT NULL AND ${NDC_RECEIVED_AT_SQL} IS NOT NULL
        )
        SELECT WEEK, PLANT, AVG(po_days) AS KPI_VALUE, COUNT(*) AS N, COUNT_IF(po_days > ?) AS LATE
        FROM by_plant GROUP BY WEEK, PLANT
        UNION ALL
        SELECT WEEK, 'All plants' AS PLANT, AVG(po_days) AS KPI_VALUE, COUNT(*) AS N, COUNT_IF(po_days > ?) AS LATE
        FROM by_po GROUP BY WEEK
        ORDER BY WEEK
      `, [startDate, endDate, ...plantBinds(plant), LEAD_TIME_TARGET_DAYS, LEAD_TIME_TARGET_DAYS]);

    case "upstream":
    case "downstream": {
      const mixing = kpiType === "upstream";
      const doneCol = mixing ? "OLAH_COMPLETED_AT" : "KEMAS_COMPLETED_AT";
      const unitSql = mixing
        ? `SELECT PROCESS_ORDER_SFG, MAX(PLANT) AS UNIT_PLANT, MAX(RELEASE_BULK) AS QTY, SUM(MANHOUR) AS MH, MAX(OLAH_COMPLETED_AT) AS DONE_AT
           FROM MIGRATION.CONTROL_TOWER.CT_MANUF_OLAH
           WHERE ACTIVITY = 'MIXING' AND ${prodDate(doneCol)} BETWEEN ${dateRange} ${pf}
           GROUP BY PROCESS_ORDER_SFG`
        : `SELECT ACTIVITY_ID, MAX(PLANT) AS UNIT_PLANT, MAX(QTY_FG_GOOD) AS QTY, MAX(LEADTIME_IN_MINUTE) / 60.0 * MAX(OPERATOR_COUNT) AS MH, MAX(KEMAS_COMPLETED_AT) AS DONE_AT
           FROM MIGRATION.CONTROL_TOWER.CT_MANUF_KEMAS
           WHERE ACTIVITY = 'FILPAC' AND ${prodDate(doneCol)} BETWEEN ${dateRange} ${pf}
           GROUP BY ACTIVITY_ID`;
      return executeQuery<{ WEEK: string; PLANT: string; KPI_VALUE: number }>(`
        SELECT WK AS WEEK, CASE WHEN COALESCE(UNIT_PLANT, '') = '' THEN 'All plants' ELSE UNIT_PLANT END AS PLANT,
          SUM(QTY) / NULLIF(SUM(MH), 0) AS KPI_VALUE
        FROM (
          SELECT DATE_TRUNC('${unit}', ${prodDate("DONE_AT")}) AS WK, COALESCE(UNIT_PLANT, '(Not set)') AS UNIT_PLANT, QTY, MH
          FROM (${unitSql}) u
          WHERE QTY > 0 AND MH > 0
        ) w
        GROUP BY GROUPING SETS ((WK, UNIT_PLANT), (WK))
        ORDER BY WK
      `, [startDate, endDate, ...plantBinds(plant)]);
    }

    case "e2e":
      return executeQuery<{ WEEK: string; PLANT: string; KPI_VALUE: number }>(`
        SELECT DATE_TRUNC('${unit}', ${prodDate("KEMAS_COMPLETED_AT")}) AS WEEK,
          CASE WHEN COALESCE(PLANT, '') = '' THEN 'All plants' ELSE PLANT END AS PLANT,
          AVG(${E2E_ROW_SQL}) AS KPI_VALUE
        FROM MIGRATION.CONTROL_TOWER.CT_MANUF_E2E
        WHERE ${prodDate("KEMAS_COMPLETED_AT")} BETWEEN ${dateRange} ${pf}
          AND ${E2E_VALID_SQL}
        GROUP BY GROUPING SETS ((WEEK, PLANT), (WEEK))
        ORDER BY WEEK
      `, [startDate, endDate, ...plantBinds(plant)]);

    case "output":
      return outputTrendByPlant(fgRows({ plant, startDate, endDate }, filters.outputSel), "QUANTITY", unit);

    case "oee":
      return executeQuery<{ WEEK: string; PLANT: string; KPI_VALUE: number }>(`
        SELECT DATE_TRUNC('${unit}', ${prodDate("KEMAS_COMPLETED_AT")}) AS WEEK, CASE WHEN COALESCE(PLANT, '') = '' THEN 'All plants' ELSE PLANT END AS PLANT,
          AVG(
            (CASE WHEN QTY_TOTAL > 0 THEN QTY_FG_GOOD::FLOAT / QTY_TOTAL ELSE 0 END) *
            (CASE WHEN ACTIVITY_PRODUCTIVITY_STD > 0
              THEN LEAST(PRODUCTIVITY::FLOAT / ACTIVITY_PRODUCTIVITY_STD, 1.0) ELSE 0 END)
          ) * 100 AS KPI_VALUE
        FROM MIGRATION.CONTROL_TOWER.CT_MANUF_KEMAS
        WHERE ${prodDate("KEMAS_COMPLETED_AT")} BETWEEN ${dateRange}
          ${pf}
        GROUP BY GROUPING SETS ((WEEK, PLANT), (WEEK))
        ORDER BY WEEK
      `, [startDate, endDate, ...plantBinds(plant)]);

    case "rft":
      return executeQuery<{ WEEK: string; PLANT: string; KPI_VALUE: number; N: number; LATE: number }>(`
        SELECT DATE_TRUNC('${unit}', ${prodDate("PO_FG_DONE_DATE")}) AS WEEK, CASE WHEN COALESCE(PLANT, '') = '' THEN 'All plants' ELSE PLANT END AS PLANT,
          COUNT(CASE WHEN ACTIVITY <> 'ADJUST' THEN 1 END) * 100.0
            / NULLIF(COUNT(*), 0) AS KPI_VALUE,
          COUNT(*) AS N,
          COUNT(CASE WHEN ACTIVITY <> 'ADJUST' THEN 1 END) AS LATE
        FROM ${LT_TABLE}
        WHERE ${prodDate("PO_FG_DONE_DATE")} BETWEEN ${dateRange}
          ${pf}
        GROUP BY GROUPING SETS ((WEEK, PLANT), (WEEK))
        ORDER BY WEEK
      `, [startDate, endDate, ...plantBinds(plant)]);

    case "productivity":
      return executeQuery<{ WEEK: string; PLANT: string; KPI_VALUE: number }>(`
        SELECT DATE_TRUNC('${unit}', ${prodDate("KEMAS_COMPLETED_AT")}) AS WEEK, CASE WHEN COALESCE(PLANT, '') = '' THEN 'All plants' ELSE PLANT END AS PLANT,
          AVG(${E2E_ROW_SQL}) AS KPI_VALUE
        FROM MIGRATION.CONTROL_TOWER.CT_MANUF_E2E
        WHERE ${prodDate("KEMAS_COMPLETED_AT")} BETWEEN ${dateRange}
          ${pf} AND ${E2E_VALID_SQL}
        GROUP BY GROUPING SETS ((WEEK, PLANT), (WEEK))
        ORDER BY WEEK
      `, [startDate, endDate, ...plantBinds(plant)]);

    case "bulkloss":
      return executeQuery<{ WEEK: string; PLANT: string; KPI_VALUE: number }>(`
        SELECT DATE_TRUNC('${unit}', CORRECTION_DATE::DATE) AS WEEK,
          'All plants' AS PLANT,
          ABS(SUM(THEORETICAL_QUANTITY) - SUM(REALIZATION_QUANTITY)) / NULLIF(SUM(THEORETICAL_QUANTITY), 0) * 100 AS KPI_VALUE
        FROM DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_OLAH_SAP
        WHERE CORRECTION_DATE::DATE BETWEEN ${dateRange}
        GROUP BY WEEK
        ORDER BY WEEK
      `, [startDate, endDate]);

    case "output_bulk":
      return outputTrendByPlant(bulkRows({ plant, startDate, endDate }), "REALIZATION_QUANTITY", unit);

    default:
      return [] as { WEEK: string; PLANT: string; KPI_VALUE: number }[];
  }
}
