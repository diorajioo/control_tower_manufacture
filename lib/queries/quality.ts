// Right First Time, Yield (pack + bulk loss) and OEE.
import { executeQuery, executeSnowflakeQuery } from "@/lib/db";
import { bulkRows } from "./outputRows";
import { LT_TABLE, periodDateWhere, plantBinds, plantWhere, type QueryFilters } from "./shared";

// ── OEE plant-filter helper ────────────────────────────────────────────────────
// DETAIL_OEE_15_MINUTES uses FACTORY_ID (JTK1/JTK2/JTK4); our filter uses J1/J2/J4.
const PLANT_TO_FACTORY: Record<string, string> = { J1: "JTK1", J2: "JTK2", J4: "JTK4" };
const FACTORY_TO_PLANT = `CASE FACTORY_ID WHEN 'JTK1' THEN 'J1' WHEN 'JTK2' THEN 'J2' WHEN 'JTK4' THEN 'J4' ELSE FACTORY_ID END`;
function oeeFactoryWhere(plant?: string): { sql: string; binds: unknown[] } {
  if (!plant || plant === "All Plant") return { sql: "", binds: [] };
  const fid = PLANT_TO_FACTORY[plant];
  // A plant without AUK IoT machines (e.g. J6) has no OEE: return nothing rather than the network under its name
  return fid ? { sql: "AND FACTORY_ID = ?", binds: [fid] } : { sql: "AND 1 = 0", binds: [] };
}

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

// OEE → DATAMART.SMART_MANUFACTURE.DETAIL_OEE_15_MINUTES (Snowflake-only by choice — user rule 2026-12-18: OEE reads Snowflake, every other metric ClickHouse; real Availability).
// Source = IoT/AUK system with pre-computed OEE, Availability, Performance, Quality per 15-min interval per machine.
// OEE_SCORE_VALUE > 0 filters out idle intervals (machines off / no production).
// LEAST(..., 1.0) caps values that exceed 100% due to data anomalies in the AUK source.
// FACTORY_ID != '' excludes ~181k ghost rows with an empty string factory ID.
export async function getOEEByPlant(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("START_TIMESTAMP", filters.period, filters.startDate, filters.endDate);
  const { sql: plantSql, binds: plantBindsArr } = oeeFactoryWhere(filters.plant);
  return executeSnowflakeQuery<{ PLANT: string; OEE: number; AVAILABILITY: number; PERFORMANCE: number; QUALITY: number }>(`
    SELECT
      ${FACTORY_TO_PLANT} AS PLANT,
      LEAST(AVG(AVAILABILITY_SCORE_VALUE), 1.0) * 100 AS AVAILABILITY,
      LEAST(AVG(PERFORMANCE_SCORE_VALUE),  1.0) * 100 AS PERFORMANCE,
      LEAST(AVG(QUALITY_SCORE_VALUE),      1.0) * 100 AS QUALITY,
      LEAST(AVG(OEE_SCORE_VALUE),          1.0) * 100 AS OEE
    FROM DATAMART.SMART_MANUFACTURE.DETAIL_OEE_15_MINUTES
    WHERE ${datePred}
      AND OEE_SCORE_VALUE > 0
      AND COALESCE(FACTORY_ID, '') <> ''
      ${plantSql}
    GROUP BY FACTORY_ID
    ORDER BY PLANT
  `, [...dateBinds, ...plantBindsArr]);
}

// OEE Loss Anatomy → DATAMART.SMART_MANUFACTURE.DETAIL_LOSS_ANATOMY (Snowflake-only).
// OEE_COMPONENT: "Loading" = Availability loss causes, "Performance" = Performance loss causes.
// Returns top parent issues by hours for LossTree sub-category breakdown.
export type OEEAnatomyRow = { component: string; parentIssue: string; hours: number };

export async function getOEELossAnatomy(filters: QueryFilters): Promise<OEEAnatomyRow[]> {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("START_TIMESTAMP", filters.period, filters.startDate, filters.endDate);
  const { sql: plantSql, binds: plantBindsArr } = oeeFactoryWhere(filters.plant);
  const rows = await executeSnowflakeQuery<{ COMPONENT: string; PARENT_ISSUE: string; HOURS: number }>(`
    SELECT
      OEE_COMPONENT                    AS COMPONENT,
      PARENT_ISSUE_NAME                AS PARENT_ISSUE,
      SUM(INTERVAL_IN_SECOND) / 3600.0 AS HOURS
    FROM DATAMART.SMART_MANUFACTURE.DETAIL_LOSS_ANATOMY
    WHERE ${datePred}
      AND FACTORY_ID IS NOT NULL
      AND FACTORY_ID != ''
      ${plantSql}
    GROUP BY OEE_COMPONENT, PARENT_ISSUE_NAME
    ORDER BY OEE_COMPONENT, HOURS DESC
  `, [...dateBinds, ...plantBindsArr]);
  return rows.map((r) => ({ component: r.COMPONENT, parentIssue: r.PARENT_ISSUE, hours: Number(r.HOURS) }));
}
