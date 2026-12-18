// Weekly / monthly series: sparklines, Overview trends and Metric Trend per plant (getTrendKPIByPlant).
import { executeQuery, executeSnowflakeQuery } from "@/lib/db";
import { prodDate } from "@/lib/kpi/productionDay";
import { LEAD_TIME_START_SQL, LEAD_TIME_TARGET_DAYS, NDC_RECEIVED_AT_SQL } from "@/lib/lead-time/leadTimeDefinition";
import type { OutputSel } from "@/lib/output/outputSel";
import type { OutputDims } from "@/lib/output/outputDims";
import { bulkRows, fgRows } from "./outputRows";
import { E2E_ROW_SQL, E2E_VALID_SQL } from "./productivity";
import { LT_TABLE, ltBinds, ltWhere, outputPlantWhere, periodDateWhere, plantBinds, plantWhere, type QueryFilters, type TrendGrain, truncUnit } from "./shared";

// OEE plant-filter helper (mirrors quality.ts — duplicated to avoid a cross-file dep on a private fn)
const _PLANT_TO_FACTORY: Record<string, string> = { J1: "JTK1", J2: "JTK2", J4: "JTK4" };
function _oeeFactoryWhere(plant?: string): { sql: string; binds: unknown[] } {
  if (!plant || plant === "All Plant") return { sql: "", binds: [] };
  const fid = _PLANT_TO_FACTORY[plant];
  return fid ? { sql: "AND FACTORY_ID = ?", binds: [fid] } : { sql: "", binds: [] };
}

// OEE weekly series → sparklines in dashboard cards. Snowflake-only by choice (DETAIL_OEE_15_MINUTES; OEE reads Snowflake — user rule 2026-12-18).
export async function getOEEWeekly(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("START_TIMESTAMP", filters.period, filters.startDate, filters.endDate);
  const { sql: plantSql, binds: plantBindsArr } = _oeeFactoryWhere(filters.plant);
  return executeSnowflakeQuery<{ WEEK: string; OEE: number }>(`
    SELECT
      DATE_TRUNC('week', ${prodDate("START_TIMESTAMP")}::DATE) AS WEEK,
      AVG(OEE_SCORE_VALUE) * 100 AS OEE
    FROM DATAMART.SMART_MANUFACTURE.DETAIL_OEE_15_MINUTES
    WHERE ${datePred}
      AND OEE_SCORE_VALUE > 0
      AND COALESCE(FACTORY_ID, '') <> ''  -- ClickHouse stores a missing factory as '', Snowflake as NULL
      ${plantSql}
    GROUP BY 1
    ORDER BY 1
  `, [...dateBinds, ...plantBindsArr]);
}

// E2E Productivity weekly series → sparkline on dashboard card. Same formula as getE2EProductivity.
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

// Lead Time weekly series → sparkline for dashboard card
export async function getLeadTimeWeekly(filters: QueryFilters, grain?: TrendGrain) {
  const unit = truncUnit(grain);
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  return executeQuery<{ WEEK: string; AVG_DAYS: number }>(`
    SELECT WEEK, AVG(DAYS) AS AVG_DAYS
    FROM (
      SELECT
        DATE_TRUNC('${unit}', ${prodDate("PO_FG_DONE_DATE")}) AS WEEK,
        DATEDIFF('minute',
          ${LEAD_TIME_START_SQL},
          ${NDC_RECEIVED_AT_SQL}
        ) / 1440.0 AS DAYS
      FROM ${LT_TABLE}
      WHERE ${datePred}
        ${ltWhere(filters)}
      GROUP BY 1, PROCESS_ORDER_FG
      HAVING ${LEAD_TIME_START_SQL} IS NOT NULL
        AND ${NDC_RECEIVED_AT_SQL} IS NOT NULL
    )
    GROUP BY 1
    ORDER BY 1
  `, [...dateBinds, ...ltBinds(filters)]);
}

// Output FG weekly series → sparkline for dashboard card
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

// Output Bulk weekly series → sparkline for dashboard card (plant through the form, outputPlantWhere)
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

// Bulk Loss % weekly series → sparkline for dashboard card (no PLANT col)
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

// RFT weekly series → sparkline for dashboard card
export async function getRFTWeekly(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  return executeQuery<{ WEEK: string; RFT_PCT: number }>(`
    SELECT
      DATE_TRUNC('week', ${prodDate("PO_FG_DONE_DATE")}) AS WEEK,
      COUNT(CASE WHEN ACTIVITY <> 'ADJUST' THEN 1 END) * 100.0
        / NULLIF(COUNT(*), 0) AS RFT_PCT
    FROM ${LT_TABLE}
    WHERE ${datePred}
      ${plantWhere(filters.plant)}
    GROUP BY 1
    ORDER BY 1
  `, [...dateBinds, ...plantBinds(filters.plant)]);
}

// Trend Line → CT_MANUF_TRENDS for charting (weekly aggregated)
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

// SPC Trend Chart — per-plant weekly KPI matching Tableau LOD expressions:
//   Lead Time:   AVG({FIXED [Process Order Fg]: AVG([Leadtime In Day])})
//   Upstream:    AVG({FIXED [Process Order Fg]: avg([Upstream Productivity])})
//   Downstream:  AVG({FIXED [Process Order Fg]: avg([Downstream Productivity])})
//   E2E:         AVG({FIXED [Process Order Fg]: avg([E2E Productivity])})
//   Output:      SUM({FIXED [Process Order Fg]: sum([Release Fg])})
//   Batch:       SUM({FIXED [Process Order Fg]: MAX([Release Bulk])})
// Every trend KPI also returns an "All plants" row per period (GROUPING SETS), computed from the raw rows —
// the Overview TrendChart Overall view uses it, so sums / ratios are exact, not averages of plant values.
// Output trend rows: one series per plant (the form's plant, OUTPUT_PLANT_SQL) + the "All plants" total.
function outputTrendByPlant(src: { sql: string; binds: unknown[] }, qty: string, unit: TrendGrain) {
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

export async function getTrendKPIByPlant(
  filters: QueryFilters & { kpiType?: string; grain?: TrendGrain; outputSel?: OutputSel | null; outputDims?: OutputDims }
) {
  const { startDate, endDate, plant, kpiType = "leadtime" } = filters;
  const unit = truncUnit(filters.grain); // WEEK column = start of the week or month
  const dateRange = "?::DATE AND ?::DATE";
  const pf = plantWhere(plant);

  switch (kpiType) {
    case "leadtime":
      // {FIXED [Process Order Fg]: AVG([Leadtime In Day])} — gross lead time
      // Same DATEDIFF logic as getLeadTimeKPI: ACTIVITY='PO' start → ACTIVITY='RECEIVE NDC' stop
      // N + LATE (POs above the Lead Time target) feed the Laney P′ chart on the Overview (% PO > target).
      // "All plants" is computed per PO over all its rows: a PO made in one plant and packed in another
      // (bulk J2 → packing J4) has no start or no end inside either plant, so a per-plant split would drop it.
      // Plant lines keep the per-plant rows (cross-plant POs are not attributed to a plant yet — docs/KNOWN_ISSUES.md).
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
      // Mixing (kg/manhour) / Filpac (pcs/manhour) — the same units and rule as the Productivity card's toggle
      // (getStageProductivity): Σ qty / Σ manhour per week / month, so the trend's last point matches the card.
      // Each unit (SFG for Mixing, activity for Filpac) counts in its own plant; "All plants" sums every unit
      // (empty grouping-set PLANT, same detection as OEE — ClickHouse has no GROUPING()).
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
      // Released FG pcs per week / month from the FG datamart (CORRECTION_DATE) — the same rows as the Output card
      // and every Tactical FG chart. By plant = the form's plant (outputTrendByPlant).
      return outputTrendByPlant(fgRows({ plant, startDate, endDate }, filters.outputSel, filters.outputDims), "QUANTITY", unit);

    case "oee": {
      // Real OEE from DETAIL_OEE_15_MINUTES (AUK IoT) — Snowflake-only by choice (user rule 2026-12-18)
      const { sql: oeeDatePred, binds: oeeDateBinds } = periodDateWhere("START_TIMESTAMP", undefined, startDate, endDate);
      const oeeFactoryId = plant && plant !== "All Plant" ? _PLANT_TO_FACTORY[plant] : null;
      const oeePlantSql  = oeeFactoryId ? "AND FACTORY_ID = ?" : "";
      const oeePlantBinds = oeeFactoryId ? [oeeFactoryId] : [];
      const factoryToPlant = `CASE FACTORY_ID WHEN 'JTK1' THEN 'J1' WHEN 'JTK2' THEN 'J2' WHEN 'JTK4' THEN 'J4' END`;
      return executeSnowflakeQuery<{ WEEK: string; PLANT: string; KPI_VALUE: number }>(`
        SELECT
          DATE_TRUNC('${unit}', ${prodDate("START_TIMESTAMP")}::DATE) AS WEEK,
          COALESCE(${factoryToPlant}, 'All plants') AS PLANT,
          AVG(OEE_SCORE_VALUE) * 100 AS KPI_VALUE
        FROM DATAMART.SMART_MANUFACTURE.DETAIL_OEE_15_MINUTES
        WHERE ${oeeDatePred}
          AND OEE_SCORE_VALUE > 0
          AND COALESCE(FACTORY_ID, '') <> ''  -- ClickHouse stores a missing factory as '', Snowflake as NULL
          ${oeePlantSql}
        GROUP BY GROUPING SETS ((DATE_TRUNC('${unit}', ${prodDate("START_TIMESTAMP")}::DATE), FACTORY_ID),
                                (DATE_TRUNC('${unit}', ${prodDate("START_TIMESTAMP")}::DATE)))
        ORDER BY WEEK
      `, [...oeeDateBinds, ...oeePlantBinds]);
    }

    case "rft":
      // N + LATE (here: activities without ADJUST) feed the Laney P′ chart, same as lead time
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
      // E2E productivity — same rule as the Overview card (getE2EProductivity): AVG(E2E_ROW_SQL)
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
      // No PLANT column in this table — only the "All plants" series (By plant view is locked)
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
      // Output trend when the Output card is on Bulk: kg per week / month (CORRECTION_DATE, same as the card).
      return outputTrendByPlant(bulkRows({ plant, startDate, endDate }), "REALIZATION_QUANTITY", unit);

    default:
      return [] as { WEEK: string; PLANT: string; KPI_VALUE: number }[];
  }
}
