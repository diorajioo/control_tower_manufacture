import { executeQuery } from "@/lib/db";
import { prodDate } from "@/lib/productionDay";
import { type QueryFilters, plantWhere, plantBinds, periodDateWhere } from "./shared";
import { OUTPUT_PLANT_SQL } from "./output";

export const E2E_MH_SQL    = `(UPSTREAM_LEADTIME_IN_HOUR * UPSTREAM_OPERATOR) + (DOWNSTREAM_LEADTIME_IN_HOUR * DOWNSTREAM_OPERATOR)`;
export const E2E_ROW_SQL   = `QTY_KEMAS / NULLIF(${E2E_MH_SQL}, 0)`;
export const E2E_VALID_SQL = `QTY_KEMAS > 0 AND ${E2E_MH_SQL} > 0`;

export async function getE2EProductivity(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("KEMAS_COMPLETED_AT", filters.period, filters.startDate, filters.endDate);
  const rows = await executeQuery<{ AVG_E2E_PROD: number }>(`
    SELECT AVG(${E2E_ROW_SQL}) AS AVG_E2E_PROD
    FROM MIGRATION.CONTROL_TOWER.CT_MANUF_E2E
    WHERE ${datePred} ${plantWhere(filters.plant)}
      AND ${E2E_VALID_SQL}
  `, [...dateBinds, ...plantBinds(filters.plant)]);
  return { avgE2EProd: Number((rows[0]?.AVG_E2E_PROD ?? 0).toFixed(1)) };
}

export async function getPlantDrivers(filters: QueryFilters) {
  const fgDate  = periodDateWhere("CORRECTION_DATE",    filters.period, filters.startDate, filters.endDate);
  const e2eDate = periodDateWhere("KEMAS_COMPLETED_AT", filters.period, filters.startDate, filters.endDate);
  const [fgRows, e2eRows] = await Promise.all([
    executeQuery<{ PLANT: string; FG: number }>(`
      SELECT ${OUTPUT_PLANT_SQL} AS PLANT, SUM(QUANTITY) AS FG
      FROM DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_FG_SAP
      WHERE ${fgDate.sql}
      GROUP BY 1
    `, fgDate.binds),
    executeQuery<{ PLANT: string; E2E_SUM: number; E2E_N: number }>(`
      SELECT PLANT, SUM(${E2E_ROW_SQL}) AS E2E_SUM, COUNT(*) AS E2E_N
      FROM MIGRATION.CONTROL_TOWER.CT_MANUF_E2E
      WHERE ${e2eDate.sql} AND ${E2E_VALID_SQL}
      GROUP BY PLANT
    `, e2eDate.binds),
  ]);
  return {
    fg:  fgRows.filter((r) => r.PLANT).map((r) => ({ plant: r.PLANT, fg: Number(r.FG ?? 0) })),
    e2e: e2eRows.filter((r) => r.PLANT).map((r) => ({ plant: r.PLANT, sum: Number(r.E2E_SUM ?? 0), n: Number(r.E2E_N ?? 0) })),
  };
}

export async function getUpstreamProductivity(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("OLAH_COMPLETED_AT", filters.period, filters.startDate, filters.endDate);
  const rows = await executeQuery<{ AVG_UPSTREAM_PROD: number }>(`
    WITH activity_lvl AS (
      SELECT
        PROCESS_ORDER_SFG,
        POSITION,
        ACTIVITY_ID,
        MAX(CASE WHEN RELEASE_BULK IS NOT NULL THEN RELEASE_BULK END)       AS release_bulk_sfg,
        MAX(CASE WHEN RELEASE_BULK IS NOT NULL THEN LEADTIME_IN_MINUTE END) AS leadtime_per_act,
        MAX(CASE WHEN RELEASE_BULK IS NOT NULL THEN OPERATOR_COUNT END)     AS operator_per_act
      FROM MIGRATION.CONTROL_TOWER.CT_MANUF_OLAH
      WHERE ${datePred}
      ${plantWhere(filters.plant)}
      GROUP BY PROCESS_ORDER_SFG, POSITION, ACTIVITY, ACTIVITY_ID
    ),
    position_lvl AS (
      SELECT
        PROCESS_ORDER_SFG,
        MAX(release_bulk_sfg)  AS release_bulk_sfg,
        SUM(leadtime_per_act)  AS leadtime_sum,
        SUM(operator_per_act)  AS operator_per_position
      FROM activity_lvl
      GROUP BY PROCESS_ORDER_SFG, POSITION
    ),
    sfg_lvl AS (
      SELECT
        PROCESS_ORDER_SFG,
        MAX(release_bulk_sfg)      AS max_release_bulk,
        SUM(leadtime_sum)          AS total_leadtime_min,
        SUM(operator_per_position) AS total_operators
      FROM position_lvl
      GROUP BY PROCESS_ORDER_SFG
    )
    SELECT AVG(
      CASE WHEN total_leadtime_min > 0 AND total_operators > 0
        THEN max_release_bulk / (total_leadtime_min / 60.0) / total_operators
      END
    ) AS AVG_UPSTREAM_PROD
    FROM sfg_lvl
    WHERE max_release_bulk > 0
  `, [...dateBinds, ...plantBinds(filters.plant)]);
  return { avgUpstreamProd: Number((rows[0]?.AVG_UPSTREAM_PROD ?? 0).toFixed(1)) };
}

export async function getDownstreamProductivity(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("KEMAS_COMPLETED_AT", filters.period, filters.startDate, filters.endDate);
  const rows = await executeQuery<{ AVG_DOWNSTREAM_PROD: number }>(`
    SELECT AVG(PO_PROD) AS AVG_DOWNSTREAM_PROD
    FROM (
      SELECT PROCESS_ORDER_FG,
        SUM(QTY) / NULLIF(SUM(MH), 0) AS PO_PROD
      FROM (
        SELECT PROCESS_ORDER_FG, ACTIVITY_ID,
          MAX(QTY_FG_GOOD) AS QTY,
          MAX(LEADTIME_IN_MINUTE) / 60.0 * MAX(OPERATOR_COUNT) AS MH
        FROM MIGRATION.CONTROL_TOWER.CT_MANUF_KEMAS
        WHERE ${datePred}
          AND LEADTIME_IN_MINUTE > 0 AND OPERATOR_COUNT > 0
        ${plantWhere(filters.plant)}
        GROUP BY PROCESS_ORDER_FG, ACTIVITY_ID
      ) act
      WHERE QTY > 0 AND MH > 0
      GROUP BY PROCESS_ORDER_FG
    ) po
  `, [...dateBinds, ...plantBinds(filters.plant)]);
  return { avgDownstreamProd: Number((rows[0]?.AVG_DOWNSTREAM_PROD ?? 0).toFixed(1)) };
}

export type StageProductivity = "mixing" | "filpac";
export async function getStageProductivity(filters: QueryFilters, stage: StageProductivity, grain?: "week") {
  const dateCol = stage === "mixing" ? "OLAH_COMPLETED_AT" : "KEMAS_COMPLETED_AT";
  const { sql: datePred, binds: dateBinds } = periodDateWhere(dateCol, filters.period, filters.startDate, filters.endDate);
  const binds = [...dateBinds, ...plantBinds(filters.plant)];
  const week = grain === "week" ? `DATE_TRUNC('week', ${prodDate("DONE_AT")})` : "NULL";
  const unitSql = stage === "mixing"
    ? `SELECT PROCESS_ORDER_SFG, MAX(RELEASE_BULK) AS QTY, SUM(MANHOUR) AS MH, MAX(OLAH_COMPLETED_AT) AS DONE_AT
       FROM MIGRATION.CONTROL_TOWER.CT_MANUF_OLAH
       WHERE ACTIVITY = 'MIXING' AND ${datePred} ${plantWhere(filters.plant)}
       GROUP BY PROCESS_ORDER_SFG`
    : `SELECT ACTIVITY_ID, MAX(QTY_FG_GOOD) AS QTY, MAX(LEADTIME_IN_MINUTE) / 60.0 * MAX(OPERATOR_COUNT) AS MH, MAX(KEMAS_COMPLETED_AT) AS DONE_AT
       FROM MIGRATION.CONTROL_TOWER.CT_MANUF_KEMAS
       WHERE ACTIVITY = 'FILPAC' AND ${datePred} ${plantWhere(filters.plant)}
       GROUP BY ACTIVITY_ID`;
  return executeQuery<{ WEEK: string | null; PROD: number | null }>(`
    SELECT ${week} AS WEEK, SUM(QTY) / NULLIF(SUM(MH), 0) AS PROD
    FROM (${unitSql}) u
    WHERE QTY > 0 AND MH > 0
    GROUP BY 1
    ORDER BY 1
  `, binds);
}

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

export async function getProductivityDetails(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("KEMAS_COMPLETED_AT", filters.period, filters.startDate, filters.endDate);
  const rows = await executeQuery<{ TOTAL_MANHOURS: number; AVG_OPERATORS: number }>(`
    SELECT
      ROUND(SUM(LEADTIME_IN_MINUTE / 60.0 * OPERATOR_COUNT)) AS TOTAL_MANHOURS,
      ROUND(AVG(OPERATOR_COUNT))                              AS AVG_OPERATORS
    FROM MIGRATION.CONTROL_TOWER.CT_MANUF_KEMAS
    WHERE ${datePred}
      AND LEADTIME_IN_MINUTE > 0 AND OPERATOR_COUNT > 0
    ${plantWhere(filters.plant)}
  `, [...dateBinds, ...plantBinds(filters.plant)]);
  return {
    totalManhours: Math.round(rows[0]?.TOTAL_MANHOURS ?? 0),
    avgOperators:  Math.round(rows[0]?.AVG_OPERATORS  ?? 0),
  };
}

export async function getOEEWeekly(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("KEMAS_COMPLETED_AT", filters.period, filters.startDate, filters.endDate);
  return executeQuery<{ WEEK: string; OEE: number }>(`
    SELECT
      DATE_TRUNC('week', ${prodDate("KEMAS_COMPLETED_AT")}) AS WEEK,
      AVG(
        (CASE WHEN QTY_TOTAL > 0 THEN QTY_FG_GOOD::FLOAT / QTY_TOTAL ELSE 0 END) *
        (CASE WHEN ACTIVITY_PRODUCTIVITY_STD > 0
              THEN LEAST(PRODUCTIVITY::FLOAT / ACTIVITY_PRODUCTIVITY_STD, 1.0)
              ELSE 0 END)
      ) * 100 AS OEE
    FROM MIGRATION.CONTROL_TOWER.CT_MANUF_KEMAS
    WHERE ${datePred}
    ${plantWhere(filters.plant)}
    GROUP BY 1
    ORDER BY 1
  `, [...dateBinds, ...plantBinds(filters.plant)]);
}

export async function getE2EWeekly(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("KEMAS_COMPLETED_AT", filters.period, filters.startDate, filters.endDate);
  return executeQuery<{ WEEK: string; AVG_PROD: number }>(`
    SELECT DATE_TRUNC('week', ${prodDate("KEMAS_COMPLETED_AT")}) AS WEEK,
      AVG(${E2E_ROW_SQL}) AS AVG_PROD
    FROM MIGRATION.CONTROL_TOWER.CT_MANUF_E2E
    WHERE ${datePred} ${plantWhere(filters.plant)}
      AND ${E2E_VALID_SQL}
    GROUP BY 1 ORDER BY 1
  `, [...dateBinds, ...plantBinds(filters.plant)]);
}
