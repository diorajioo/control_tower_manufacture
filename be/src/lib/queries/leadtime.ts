import type { LtDims } from "@/lib/leadTimeFilters";
import { activeDims } from "@/lib/leadTimeFilters";
import { executeQuery } from "@/lib/db";
import { LEAD_TIME_START_SQL, NDC_RECEIVED_AT_SQL, NETT_ROW_SQL, NETT_START_AT_SQL, PO_CREATED_AT_SQL, PO_RELEASED_AT_SQL, LEAD_TIME_TARGET_DAYS } from "@/lib/leadTimeDefinition";
import { prodDate } from "@/lib/productionDay";
import { type QueryFilters, type TrendGrain, truncUnit, hasPlant, plantWhere, plantBinds, periodDateWhere } from "./shared";

// Lead time rows with PLANT = the PO's LAST plant (the row with the highest ACTIVITY_SEQUENCE, latest stop on ties).
export const LT_TABLE = `(
  SELECT t.* EXCLUDE (PLANT),
    FIRST_VALUE(t.PLANT) OVER (PARTITION BY t.PROCESS_ORDER_FG ORDER BY t.ACTIVITY_SEQUENCE DESC NULLS LAST, t.ACTIVITY_STOP DESC NULLS LAST) AS PLANT
  FROM MIGRATION.CONTROL_TOWER.CT_MANUF_LEADTIME t
)`;

const ltWhere = (f: QueryFilters) => {
  const dims = activeDims(f.lt);
  return plantWhere(f.plant) + (dims.length === 0 ? "" : `
    AND PROCESS_ORDER_FG IN (
      SELECT PROCESS_ORDER_FG FROM MIGRATION.CONTROL_TOWER.CT_MANUF_LEADTIME
      GROUP BY PROCESS_ORDER_FG
      HAVING ${dims.map((d) => `MAX(IFF(${d.column} IN (${d.values.map(() => "?").join(",")}), 1, 0)) = 1`).join(" AND ")}
    )`);
};
const ltBinds = (f: QueryFilters): unknown[] => [...plantBinds(f.plant), ...activeDims(f.lt).flatMap((d) => d.values)];

export type LtScopeArg = "created" | "released";
export type LtMetricArg = "gross" | "nett";
const ltStartSql = (scope: LtScopeArg = "created") => (scope === "released" ? PO_RELEASED_AT_SQL : PO_CREATED_AT_SQL);
const splitCol = (metric: LtMetricArg = "gross") => (metric === "nett" ? "NETT_MIN" : "GROSS_MIN");

const ltSplitSql = (src: string, startSql: string) => `
  SELECT r.*,
    CASE WHEN w.w_start IS NULL OR w.w_end IS NULL THEN NULL
         ELSE GREATEST(DATEDIFF('minute', GREATEST(r.ACTIVITY_START, w.w_start), LEAST(COALESCE(r.next_start, w.w_end), w.w_end)), 0)
    END AS GROSS_MIN,
    CASE WHEN w.n_start IS NULL OR w.w_end IS NULL OR NOT (${NETT_ROW_SQL}) THEN NULL
         ELSE GREATEST(DATEDIFF('minute', GREATEST(r.ACTIVITY_START, w.n_start), LEAST(COALESCE(r.next_start, w.w_end), w.w_end)), 0)
    END AS NETT_MIN
  FROM (
    SELECT s.*,
      MIN(s.ACTIVITY_START) OVER (PARTITION BY s.PROCESS_ORDER_FG
        ORDER BY s.ACTIVITY_START, s.ACTIVITY_SEQUENCE, s.ACTIVITY_STOP
        ROWS BETWEEN 1 FOLLOWING AND UNBOUNDED FOLLOWING) AS next_start
    FROM (${src}) s
    WHERE s.ACTIVITY_START IS NOT NULL
  ) r
  LEFT JOIN (
    SELECT PROCESS_ORDER_FG, ${startSql} AS w_start, ${NETT_START_AT_SQL} AS n_start, ${NDC_RECEIVED_AT_SQL} AS w_end
    FROM (${src}) s
    GROUP BY PROCESS_ORDER_FG
  ) w ON w.PROCESS_ORDER_FG = r.PROCESS_ORDER_FG`;

const ltNettPerPoSql = (src: string) =>
  `SELECT PROCESS_ORDER_FG AS NETT_PO_KEY, SUM(NETT_MIN) AS nett_minutes FROM (${ltSplitSql(src, PO_CREATED_AT_SQL)}) np GROUP BY PROCESS_ORDER_FG`;

const ltNettJoin = (datePred: string, filters: QueryFilters) =>
  `LEFT JOIN (${ltNettPerPoSql(`SELECT * FROM ${LT_TABLE} WHERE ${datePred} ${ltWhere(filters)}`)}) n ON n.NETT_PO_KEY = PROCESS_ORDER_FG`;

export async function getEtlTimestamp(): Promise<string | null> {
  const rows = await executeQuery<{ LAST_ETL: string | null }>(`
    SELECT MAX(LOAD_TIMESTAMP) AS LAST_ETL
    FROM ${LT_TABLE}
  `);
  return rows[0]?.LAST_ETL ?? null;
}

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

export async function getLeadTimeReleasedGross(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const rows = await executeQuery<{ AVG_GROSS: number }>(`
    SELECT AVG(gross_minutes) / 1440.0 AS AVG_GROSS
    FROM (
      SELECT
        PROCESS_ORDER_FG,
        DATEDIFF('minute', ${PO_RELEASED_AT_SQL}, ${NDC_RECEIVED_AT_SQL}) AS gross_minutes
      FROM ${LT_TABLE}
      WHERE ${datePred}
        ${ltWhere(filters)}
      GROUP BY PROCESS_ORDER_FG
      HAVING ${PO_RELEASED_AT_SQL} IS NOT NULL
        AND ${NDC_RECEIVED_AT_SQL} IS NOT NULL
    ) sub
  `, [...dateBinds, ...ltBinds(filters)]);
  return rows[0];
}

export async function getLeadTimeKPI(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const plantFilter = ltWhere(filters);

  const [grossRows, nettRows] = await Promise.all([
    executeQuery<{ AVG_GROSS: number }>(`
      SELECT AVG(gross_minutes) / 1440.0 AS AVG_GROSS
      FROM (
        SELECT
          PROCESS_ORDER_FG,
          DATEDIFF('minute',
            ${LEAD_TIME_START_SQL},
            ${NDC_RECEIVED_AT_SQL}
          ) AS gross_minutes
        FROM ${LT_TABLE}
        WHERE ${datePred}
          ${plantFilter}
        GROUP BY PROCESS_ORDER_FG
        HAVING ${LEAD_TIME_START_SQL} IS NOT NULL
          AND ${NDC_RECEIVED_AT_SQL} IS NOT NULL
      ) sub
    `, [...dateBinds, ...ltBinds(filters)]),
    executeQuery<{ AVG_NETT: number }>(`
      SELECT AVG(nett_minutes) / 1440.0 AS AVG_NETT
      FROM (${ltNettPerPoSql(`SELECT * FROM ${LT_TABLE} WHERE ${datePred} ${plantFilter}`)}) sub
    `, [...dateBinds, ...ltBinds(filters), ...dateBinds, ...ltBinds(filters)]),
  ]);

  return {
    AVG_LEADTIME: grossRows[0]?.AVG_GROSS ?? 0,
    AVG_GROSS_LEADTIME: grossRows[0]?.AVG_GROSS ?? 0,
    AVG_NETT_LEADTIME: nettRows[0]?.AVG_NETT ?? 0,
  };
}

export async function getLeadTimeComposition(filters: QueryFilters, split?: { scope: LtScopeArg; metric: LtMetricArg }) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  if (split) {
    const binds = [...dateBinds, ...ltBinds(filters)];
    const col = splitCol(split.metric);
    const r = await executeQuery<{ VA: number; NNVA: number; UNVA: number; WIP: number }>(`
      SELECT AVG(va) / 1440.0 AS VA, AVG(nnva) / 1440.0 AS NNVA, AVG(unva) / 1440.0 AS UNVA, AVG(wip) / 1440.0 AS WIP
      FROM (
        SELECT PROCESS_ORDER_FG,
          SUM(CASE WHEN ACTIVITY_CATEGORY = 'VA'   THEN COALESCE(${col}, 0) ELSE 0 END) AS va,
          SUM(CASE WHEN ACTIVITY_CATEGORY = 'NNVA' THEN COALESCE(${col}, 0) ELSE 0 END) AS nnva,
          SUM(CASE WHEN ACTIVITY_CATEGORY = 'UNVA' THEN COALESCE(${col}, 0) ELSE 0 END) AS unva,
          SUM(CASE WHEN ACTIVITY_CATEGORY = 'UNVA' AND ACTIVITY_TYPE = 'WIP' THEN COALESCE(${col}, 0) ELSE 0 END) AS wip,
          SUM(${col}) AS total
        FROM (${ltSplitSql(`
          SELECT * FROM ${LT_TABLE}
          WHERE ${datePred}
            ${ltWhere(filters)}`, ltStartSql(split.scope))}) x
        GROUP BY PROCESS_ORDER_FG
      ) sub
      WHERE total IS NOT NULL
    `, [...binds, ...binds]);
    return { va: r[0]?.VA ?? 0, nnva: r[0]?.NNVA ?? 0, unva: r[0]?.UNVA ?? 0, wip: r[0]?.WIP ?? 0 };
  }
  const rows = await executeQuery<{ VA: number; NNVA: number; UNVA: number; WIP: number }>(`
    SELECT
      AVG(va_min)   / 1440.0 AS VA,
      AVG(nnva_min) / 1440.0 AS NNVA,
      AVG(unva_min) / 1440.0 AS UNVA,
      AVG(wip_min)  / 1440.0 AS WIP
    FROM (
      SELECT
        PROCESS_ORDER_FG,
        SUM(CASE WHEN ACTIVITY_CATEGORY = 'VA'   THEN NET_LEADTIME ELSE 0 END) AS va_min,
        SUM(CASE WHEN ACTIVITY_CATEGORY = 'NNVA' THEN NET_LEADTIME ELSE 0 END) AS nnva_min,
        SUM(CASE WHEN ACTIVITY_CATEGORY = 'UNVA' THEN NET_LEADTIME ELSE 0 END) AS unva_min,
        SUM(CASE WHEN ACTIVITY_CATEGORY = 'UNVA' AND ACTIVITY_TYPE = 'WIP' THEN NET_LEADTIME ELSE 0 END) AS wip_min
      FROM ${LT_TABLE}
      WHERE ${datePred}
        ${ltWhere(filters)}
      GROUP BY PROCESS_ORDER_FG
    ) sub
  `, [...dateBinds, ...ltBinds(filters)]);
  return {
    va:   rows[0]?.VA   ?? 0,
    nnva: rows[0]?.NNVA ?? 0,
    unva: rows[0]?.UNVA ?? 0,
    wip:  rows[0]?.WIP  ?? 0,
  };
}

export async function getLeadTimeCompositionWeekly(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  return executeQuery<{ WEEK: string; VA: number; NNVA: number; UNVA: number; WIP: number }>(`
    SELECT
      WEEK,
      AVG(va_min)   / 1440.0 AS VA,
      AVG(nnva_min) / 1440.0 AS NNVA,
      AVG(unva_min) / 1440.0 AS UNVA,
      AVG(wip_min)  / 1440.0 AS WIP
    FROM (
      SELECT
        DATE_TRUNC('week', ${prodDate("MAX(PO_FG_DONE_DATE)")}) AS WEEK,
        PROCESS_ORDER_FG,
        SUM(CASE WHEN ACTIVITY_CATEGORY = 'VA'   THEN NET_LEADTIME ELSE 0 END) AS va_min,
        SUM(CASE WHEN ACTIVITY_CATEGORY = 'NNVA' THEN NET_LEADTIME ELSE 0 END) AS nnva_min,
        SUM(CASE WHEN ACTIVITY_CATEGORY = 'UNVA' THEN NET_LEADTIME ELSE 0 END) AS unva_min,
        SUM(CASE WHEN ACTIVITY_CATEGORY = 'UNVA' AND ACTIVITY_TYPE = 'WIP' THEN NET_LEADTIME ELSE 0 END) AS wip_min
      FROM ${LT_TABLE}
      WHERE ${datePred}
        ${ltWhere(filters)}
      GROUP BY PROCESS_ORDER_FG
    ) sub
    GROUP BY WEEK
    ORDER BY WEEK
  `, [...dateBinds, ...ltBinds(filters)]);
}

export async function getLeadTimeCompositionMonthly(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  return executeQuery<{ MONTH: string; VA: number; NNVA: number; UNVA: number; WIP: number }>(`
    SELECT
      MONTH,
      AVG(va_min)   / 1440.0 AS VA,
      AVG(nnva_min) / 1440.0 AS NNVA,
      AVG(unva_min) / 1440.0 AS UNVA,
      AVG(wip_min)  / 1440.0 AS WIP
    FROM (
      SELECT
        DATE_TRUNC('month', ${prodDate("MAX(PO_FG_DONE_DATE)")}) AS MONTH,
        PROCESS_ORDER_FG,
        SUM(CASE WHEN ACTIVITY_CATEGORY = 'VA'   THEN NET_LEADTIME ELSE 0 END) AS va_min,
        SUM(CASE WHEN ACTIVITY_CATEGORY = 'NNVA' THEN NET_LEADTIME ELSE 0 END) AS nnva_min,
        SUM(CASE WHEN ACTIVITY_CATEGORY = 'UNVA' THEN NET_LEADTIME ELSE 0 END) AS unva_min,
        SUM(CASE WHEN ACTIVITY_CATEGORY = 'UNVA' AND ACTIVITY_TYPE = 'WIP' THEN NET_LEADTIME ELSE 0 END) AS wip_min
      FROM ${LT_TABLE}
      WHERE ${datePred}
        ${ltWhere(filters)}
      GROUP BY PROCESS_ORDER_FG
    ) sub
    GROUP BY MONTH
    ORDER BY MONTH
  `, [...dateBinds, ...ltBinds(filters)]);
}

export async function getLeadTimeWeeklyByPosition(filters: QueryFilters, grain?: TrendGrain) {
  const unit = truncUnit(grain);
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  return executeQuery<{ WEEK: string; POSITION: string; AVG_DAYS: number }>(`
    SELECT WEEK, POSITION, AVG(pos_minutes) / 1440.0 AS AVG_DAYS
    FROM (
      SELECT
        DATE_TRUNC('${unit}', ${prodDate("MAX(PO_FG_DONE_DATE)")}) AS WEEK,
        PROCESS_ORDER_FG,
        POSITION,
        SUM(NET_LEADTIME) AS pos_minutes
      FROM ${LT_TABLE}
      WHERE ${datePred}
        AND POSITION IS NOT NULL
        ${ltWhere(filters)}
      GROUP BY PROCESS_ORDER_FG, POSITION
    ) sub
    GROUP BY WEEK, POSITION
    ORDER BY WEEK, POSITION
  `, [...dateBinds, ...ltBinds(filters)]);
}

export async function getLeadTimeByStageCategory(filters: QueryFilters, scope: LtScopeArg = "created", metric: LtMetricArg = "gross") {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const binds = [...dateBinds, ...ltBinds(filters)];
  const col = splitCol(metric);
  return executeQuery<{ STAGE: string; ACTIVITY: string; MIN_ACTIVITY_ID: number; MIN_SEQUENCE: number | null; ATTACHED_STAGE: string; CATEGORY: string; DAYS: number }>(`
    WITH base AS (${ltSplitSql(`
      SELECT * FROM ${LT_TABLE}
      WHERE ${datePred}
        ${ltWhere(filters)}`, ltStartSql(scope))}
    ),
    act_pos AS (
      SELECT ACTIVITY, MAX(POSITION) AS PARENT_STAGE
      FROM base
      WHERE POSITION IS NOT NULL AND POSITION <> 'WIP'
      GROUP BY ACTIVITY
    ),
    po AS (SELECT COUNT(*) AS N FROM (SELECT PROCESS_ORDER_FG, SUM(${col}) AS v FROM base GROUP BY PROCESS_ORDER_FG) x WHERE v IS NOT NULL)
    SELECT
      b.POSITION  AS STAGE,
      b.ACTIVITY  AS ACTIVITY,
      MIN(b.ACTIVITY_ID) AS MIN_ACTIVITY_ID,
      MIN(b.ACTIVITY_SEQUENCE) AS MIN_SEQUENCE,
      CASE WHEN b.POSITION = 'WIP' THEN COALESCE(ap.PARENT_STAGE, 'WIP') ELSE b.POSITION END AS ATTACHED_STAGE,
      b.ACTIVITY_CATEGORY AS CATEGORY,
      COALESCE(SUM(b.${col}), 0) / 1440.0 / NULLIF(MAX(po.N), 0) AS DAYS
    FROM base b
    LEFT JOIN act_pos ap
      ON b.POSITION = 'WIP' AND ap.ACTIVITY = REGEXP_REPLACE(b.ACTIVITY, '^WIP AFTER ', '')
    CROSS JOIN po
    WHERE b.ACTIVITY_CATEGORY IN ('VA', 'NNVA', 'UNVA')
      AND b.POSITION IS NOT NULL
    GROUP BY b.POSITION, b.ACTIVITY, CASE WHEN b.POSITION = 'WIP' THEN COALESCE(ap.PARENT_STAGE, 'WIP') ELSE b.POSITION END, b.ACTIVITY_CATEGORY
  `, [...binds, ...binds]);
}

export async function getLeadTimeBoxPlot(filters: QueryFilters, scope: LtScopeArg = "created", metric: LtMetricArg = "gross") {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const binds = [...dateBinds, ...ltBinds(filters)];
  return executeQuery<{
    STAGE: string; PO_COUNT: number;
    MIN_DAYS: number; P25_DAYS: number; MEDIAN_DAYS: number; MEAN_DAYS: number;
    P75_DAYS: number; P90_DAYS: number; MAX_DAYS: number;
  }>(`
    WITH base AS (
      SELECT
        PROCESS_ORDER_FG,
        CASE
          WHEN POSITION = 'PO'                                   THEN 'po'
          WHEN POSITION = 'TIMBANG'                              THEN 'weighing'
          WHEN POSITION IN ('OLAH', 'CUCI OLAH')                 THEN 'mixing'
          WHEN POSITION IN ('KEMAS 1', 'KEMAS 2', 'CUCI KEMAS') THEN 'filpac'
          WHEN POSITION = 'RECEIVE NDC'                          THEN 'ndc'
          WHEN POSITION = 'WIP'                                  THEN 'wip'
        END AS STAGE,
        SUM(${splitCol(metric)}) / 1440.0 AS days
      FROM (${ltSplitSql(`
        SELECT * FROM ${LT_TABLE}
        WHERE ${datePred}
          ${ltWhere(filters)}`, ltStartSql(scope))}) x
      WHERE POSITION IN ('PO','TIMBANG','OLAH','CUCI OLAH','KEMAS 1','KEMAS 2','CUCI KEMAS','RECEIVE NDC','WIP')
      GROUP BY PROCESS_ORDER_FG, STAGE
    )
    SELECT
      STAGE,
      COUNT(*)                                                    AS PO_COUNT,
      MIN(days)                                                   AS MIN_DAYS,
      PERCENTILE_CONT(0.25) WITHIN GROUP (ORDER BY days)         AS P25_DAYS,
      MEDIAN(days)                                                AS MEDIAN_DAYS,
      AVG(days)                                                   AS MEAN_DAYS,
      PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY days)         AS P75_DAYS,
      PERCENTILE_CONT(0.9)  WITHIN GROUP (ORDER BY days)         AS P90_DAYS,
      MAX(days)                                                   AS MAX_DAYS
    FROM base
    WHERE STAGE IS NOT NULL AND days IS NOT NULL
    GROUP BY STAGE
    ORDER BY STAGE
  `, [...binds, ...binds]);
}

export async function getLeadTimeStageVsStd(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  return executeQuery<{ STAGE: string; ACTUAL_DAYS: number; STD_DAYS: number }>(`
    WITH base AS (
      SELECT PROCESS_ORDER_FG, POSITION, NET_LEADTIME, ACTIVITY_LEADTIME_STD
      FROM ${LT_TABLE}
      WHERE ${datePred}
        AND POSITION IS NOT NULL
        ${ltWhere(filters)}
    ),
    po AS (SELECT COUNT(DISTINCT PROCESS_ORDER_FG) AS N FROM base)
    SELECT
      b.POSITION AS STAGE,
      SUM(b.NET_LEADTIME) / 1440.0 / NULLIF(MAX(po.N), 0) AS ACTUAL_DAYS,
      SUM(COALESCE(b.ACTIVITY_LEADTIME_STD, 0)) / 1440.0 / NULLIF(MAX(po.N), 0) AS STD_DAYS
    FROM base b
    CROSS JOIN po
    GROUP BY 1
  `, [...dateBinds, ...ltBinds(filters)]);
}

export async function getLeadTimeByPlant(filters: QueryFilters, targetDays: number, basis: "created" | "released" = "created") {
  const startSql = basis === "released" ? PO_RELEASED_AT_SQL : PO_CREATED_AT_SQL;
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const binds = [...dateBinds, ...ltBinds(filters)];
  const base = `
    SELECT PLANT, PROCESS_ORDER_FG, POSITION, ACTIVITY, ACTIVITY_SEQUENCE, ACTIVITY_TYPE, LINE_CATEGORY, ACTIVITY_START, ACTIVITY_STOP, NET_LEADTIME
    FROM ${LT_TABLE}
    WHERE ${datePred}
      ${ltWhere(filters)}`;

  const [plantRows, stageRows] = await Promise.all([
    executeQuery<{ IS_NETWORK: number; PLANT: string | null; PO_COUNT: number; GROSS_N: number; NETT_N: number; GROSS_DAYS: number; NETT_DAYS: number; ONTIME_PCT: number | null; ONTIME_N: number; ATRISK_N: number; LATE_N: number }>(`
      WITH base AS (${base}),
      nett_po AS (${ltNettPerPoSql("SELECT * FROM base")}),
      po_raw AS (
        SELECT
          PLANT,
          PROCESS_ORDER_FG,
          DATEDIFF('minute',
            ${startSql},
            ${NDC_RECEIVED_AT_SQL}
          ) AS gross_minutes
        FROM base
        GROUP BY PLANT, PROCESS_ORDER_FG
      ),
      po AS (SELECT p.*, n.nett_minutes FROM po_raw p LEFT JOIN nett_po n ON n.NETT_PO_KEY = p.PROCESS_ORDER_FG),
      po_network_raw AS (
        SELECT
          PROCESS_ORDER_FG,
          DATEDIFF('minute',
            ${startSql},
            ${NDC_RECEIVED_AT_SQL}
          ) AS gross_minutes
        FROM base
        GROUP BY PROCESS_ORDER_FG
      ),
      po_network AS (SELECT p.*, n.nett_minutes FROM po_network_raw p LEFT JOIN nett_po n ON n.NETT_PO_KEY = p.PROCESS_ORDER_FG)
      SELECT
        0 AS IS_NETWORK,
        PLANT,
        COUNT(*) AS PO_COUNT,
        COUNT(gross_minutes) AS GROSS_N,
        COUNT(nett_minutes) AS NETT_N,
        AVG(gross_minutes) / 1440.0 AS GROSS_DAYS,
        AVG(nett_minutes) / 1440.0 AS NETT_DAYS,
        COUNT_IF(gross_minutes <= ? * 1440) * 100.0 / NULLIF(COUNT(gross_minutes), 0) AS ONTIME_PCT,
        COUNT_IF(gross_minutes <= ? * 1440) AS ONTIME_N,
        COUNT_IF(gross_minutes > ? * 1440 AND gross_minutes <= ? * 1440 * 1.15) AS ATRISK_N,
        COUNT_IF(gross_minutes > ? * 1440 * 1.15) AS LATE_N
      FROM po
      GROUP BY PLANT
      UNION ALL
      SELECT
        1 AS IS_NETWORK,
        NULL AS PLANT,
        COUNT(*) AS PO_COUNT,
        COUNT(gross_minutes) AS GROSS_N,
        COUNT(nett_minutes) AS NETT_N,
        AVG(gross_minutes) / 1440.0 AS GROSS_DAYS,
        AVG(nett_minutes) / 1440.0 AS NETT_DAYS,
        COUNT_IF(gross_minutes <= ? * 1440) * 100.0 / NULLIF(COUNT(gross_minutes), 0) AS ONTIME_PCT,
        COUNT_IF(gross_minutes <= ? * 1440) AS ONTIME_N,
        COUNT_IF(gross_minutes > ? * 1440 AND gross_minutes <= ? * 1440 * 1.15) AS ATRISK_N,
        COUNT_IF(gross_minutes > ? * 1440 * 1.15) AS LATE_N
      FROM po_network
    `, [...binds, ...Array(5).fill(targetDays), ...Array(5).fill(targetDays)]),
    executeQuery<{ PLANT: string; STAGE: string; ACTIVITY: string; SEQ: number | null; GROSS_MIN: number | null; NETT_MIN: number | null }>(`
      SELECT PLANT, POSITION AS STAGE, ACTIVITY, MIN(ACTIVITY_SEQUENCE) AS SEQ, SUM(GROSS_MIN) AS GROSS_MIN, SUM(NETT_MIN) AS NETT_MIN
      FROM (${ltSplitSql(base, startSql)}) b
      WHERE POSITION IS NOT NULL
      GROUP BY 1, 2, 3
    `, [...binds, ...binds]),
  ]);

  return { plants: plantRows, stages: stageRows };
}

export async function getLeadTimeBySku(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  return executeQuery<{ PRODUCT_CODE: string; PRODUCT_NAME: string; PO_COUNT: number; AVG_DAYS: number }>(`
    SELECT
      PRODUCT_CODE,
      MAX(PRODUCT_NAME)                     AS PRODUCT_NAME,
      COUNT(DISTINCT PROCESS_ORDER_FG)      AS PO_COUNT,
      AVG(gross_minutes) / 1440.0           AS AVG_DAYS
    FROM (
      SELECT
        PROCESS_ORDER_FG,
        MAX(PRODUCT_CODE) AS PRODUCT_CODE,
        MAX(PRODUCT_NAME) AS PRODUCT_NAME,
        DATEDIFF('minute',
          ${LEAD_TIME_START_SQL},
          ${NDC_RECEIVED_AT_SQL}
        ) AS gross_minutes
      FROM ${LT_TABLE}
      WHERE ${datePred}
        ${ltWhere(filters)}
      GROUP BY PROCESS_ORDER_FG
      HAVING ${LEAD_TIME_START_SQL} IS NOT NULL
        AND ${NDC_RECEIVED_AT_SQL} IS NOT NULL
    ) sub
    WHERE PRODUCT_CODE IS NOT NULL
    GROUP BY PRODUCT_CODE
    HAVING COUNT(DISTINCT PROCESS_ORDER_FG) < 100
  `, [...dateBinds, ...ltBinds(filters)]);
}

export type ScatterDimension = "brand" | "variant" | "su_group" | "sku";

const SCATTER_DIM_COL: Record<ScatterDimension, string> = {
  brand:    "PRODUCT_BRAND",
  variant:  "PRODUCT_VARIANT",
  su_group: "SKU_GROUP",
  sku:      "PRODUCT_CODE",
};

export async function getLeadTimeScatterByDim(filters: QueryFilters, dimension: ScatterDimension, scope: LtScopeArg = "created", metric: LtMetricArg = "gross") {
  const startSql = ltStartSql(scope);
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const col = SCATTER_DIM_COL[dimension];
  const nullLabel = dimension === "brand" ? `COALESCE(${col}, '(No Brand)')` : col;
  const nett = metric === "nett";
  const src = `SELECT * FROM ${LT_TABLE} WHERE ${datePred} ${ltWhere(filters)}`;
  const binds = [...dateBinds, ...ltBinds(filters)];
  return executeQuery<{ DIM_VALUE: string; PO_COUNT: number; AVG_DAYS: number }>(`
    SELECT
      ${nullLabel}       AS DIM_VALUE,
      COUNT(DISTINCT sub.PROCESS_ORDER_FG) AS PO_COUNT,
      AVG(${nett ? "n.nett_minutes" : "sub.gross_minutes"}) / 1440.0 AS AVG_DAYS
    FROM (
      SELECT
        PROCESS_ORDER_FG,
        MAX(${col}) AS ${col},
        DATEDIFF('minute', ${startSql}, ${NDC_RECEIVED_AT_SQL}) AS gross_minutes
      FROM (${src}) t
      GROUP BY PROCESS_ORDER_FG
    ) sub
    ${nett ? `LEFT JOIN (${ltNettPerPoSql(src)}) n ON n.NETT_PO_KEY = sub.PROCESS_ORDER_FG` : ""}
    WHERE ${nett ? "n.nett_minutes" : "sub.gross_minutes"} IS NOT NULL
      ${dimension === "brand" ? "" : `AND ${col} IS NOT NULL`}
    GROUP BY ${nullLabel}
    ${dimension === "sku" ? "HAVING COUNT(DISTINCT sub.PROCESS_ORDER_FG) < 100" : ""}
  `, nett ? [...binds, ...binds, ...binds] : binds);
}

export async function getLeadTimeTopSku(filters: QueryFilters, scope: LtScopeArg = "created", metric: LtMetricArg = "gross") {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const binds = [...dateBinds, ...ltBinds(filters)];
  const col = splitCol(metric);
  return executeQuery<{
    PRODUCT_CODE: string; PRODUCT_NAME: string; PO_COUNT: number;
    AVG_DAYS: number; P10_DAYS: number; P90_DAYS: number; VA: number; NNVA: number; UNVA: number;
  }>(`
    WITH po AS (
      SELECT
        PROCESS_ORDER_FG,
        MAX(PRODUCT_CODE) AS PRODUCT_CODE,
        MAX(PRODUCT_NAME) AS PRODUCT_NAME,
        ${metric === "nett"
          ? "SUM(NETT_MIN) / 1440.0"
          : `CASE WHEN ${ltStartSql(scope)} IS NOT NULL AND ${NDC_RECEIVED_AT_SQL} IS NOT NULL
              THEN DATEDIFF('minute', ${ltStartSql(scope)}, ${NDC_RECEIVED_AT_SQL}) / 1440.0 END`} AS lt_days,
        SUM(CASE WHEN ACTIVITY_CATEGORY = 'VA'   THEN COALESCE(${col}, 0) ELSE 0 END) / 1440.0 AS va_days,
        SUM(CASE WHEN ACTIVITY_CATEGORY = 'NNVA' THEN COALESCE(${col}, 0) ELSE 0 END) / 1440.0 AS nnva_days,
        SUM(CASE WHEN ACTIVITY_CATEGORY = 'UNVA' THEN COALESCE(${col}, 0) ELSE 0 END) / 1440.0 AS unva_days
      FROM (${ltSplitSql(`
        SELECT * FROM ${LT_TABLE}
        WHERE ${datePred}
          ${ltWhere(filters)}`, ltStartSql(scope))}) x
      GROUP BY PROCESS_ORDER_FG
    )
    SELECT
      PRODUCT_CODE,
      MAX(PRODUCT_NAME)                                          AS PRODUCT_NAME,
      COUNT(*)                                                   AS PO_COUNT,
      AVG(lt_days)                                               AS AVG_DAYS,
      PERCENTILE_CONT(0.1) WITHIN GROUP (ORDER BY lt_days)       AS P10_DAYS,
      PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY lt_days)       AS P90_DAYS,
      AVG(va_days)                                               AS VA,
      AVG(nnva_days)                                             AS NNVA,
      AVG(unva_days)                                             AS UNVA
    FROM po
    WHERE PRODUCT_CODE IS NOT NULL AND lt_days IS NOT NULL
    GROUP BY PRODUCT_CODE
    HAVING COUNT(*) >= 5
    ORDER BY AVG_DAYS DESC
    LIMIT 10
  `, [...binds, ...binds]);
}

export async function getLeadTimeByPosition(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const plantFilter = ltWhere(filters);

  const [nettRows, grossRows] = await Promise.all([
    executeQuery<{ POSITION: string; AVG_HOURS: number }>(`
      SELECT POSITION, AVG(pos_minutes) / 60.0 AS AVG_HOURS
      FROM (
        SELECT PROCESS_ORDER_FG, POSITION, SUM(NETT_MIN) AS pos_minutes
        FROM (${ltSplitSql(`SELECT * FROM ${LT_TABLE} WHERE ${datePred} ${plantFilter}`, LEAD_TIME_START_SQL)}) x
        GROUP BY PROCESS_ORDER_FG, POSITION
        HAVING SUM(NETT_MIN) IS NOT NULL
      ) sub
      GROUP BY POSITION
      ORDER BY AVG_HOURS DESC
      LIMIT 10
    `, [...dateBinds, ...ltBinds(filters), ...dateBinds, ...ltBinds(filters)]),
    executeQuery<{ POSITION: string; AVG_HOURS: number }>(`
      SELECT POSITION, AVG(pos_minutes) / 60.0 AS AVG_HOURS
      FROM (
        SELECT PROCESS_ORDER_FG, POSITION,
          DATEDIFF('minute', MIN(ACTIVITY_START), MAX(ACTIVITY_STOP)) AS pos_minutes
        FROM ${LT_TABLE}
        WHERE ${datePred}
          ${plantFilter}
        GROUP BY PROCESS_ORDER_FG, POSITION
      ) sub
      GROUP BY POSITION
      ORDER BY AVG_HOURS DESC
      LIMIT 10
    `, [...dateBinds, ...ltBinds(filters)]),
  ]);

  return { nett: nettRows, gross: grossRows };
}

export async function getLeadTimeTrend(filters: QueryFilters) {
  return executeQuery<{ WEEK: string; AVG_LEADTIME_DAYS: number; PLANT: string }>(`
    SELECT
      DATE_TRUNC('week', ${prodDate("PO_FG_DONE_DATE")}) AS WEEK,
      PLANT,
      DATEDIFF('minute', MIN(PO_CREATED), MIN(PO_FG_DONE_DATE)) / 1440.0 AS AVG_LEADTIME_DAYS
    FROM ${LT_TABLE}
    WHERE ${prodDate("PO_FG_DONE_DATE")} BETWEEN ?::DATE AND ?::DATE
      AND LINE_CATEGORY IS NOT NULL
    ${plantWhere(filters.plant)}
    GROUP BY WEEK, PLANT, PROCESS_ORDER_FG
    ORDER BY 1
  `, [filters.startDate, filters.endDate, ...plantBinds(filters.plant)]);
}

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

export async function getLeadTimeGroupProcess(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  return executeQuery<{ ACTIVITY: string; AVG_DAYS: number; PO_COUNT: number }>(`
    SELECT POSITION AS ACTIVITY, AVG(net_lt) AS AVG_DAYS, COUNT(*) AS PO_COUNT
    FROM (
      SELECT PROCESS_ORDER_FG, POSITION,
             SUM(NET_LEADTIME) / 1440.0 AS net_lt
      FROM ${LT_TABLE}
      WHERE ACTIVITY_TYPE = 'ACTUAL'
        AND PO_FG_DONE_DATE IS NOT NULL
        AND ACTIVITY <> 'ADJUST'
        AND POSITION IS NOT NULL
        AND ${datePred}
        ${ltWhere(filters)}
      GROUP BY PROCESS_ORDER_FG, POSITION
    ) sub
    GROUP BY POSITION
    ORDER BY AVG_DAYS DESC
  `, [...dateBinds, ...ltBinds(filters)]);
}

export async function getLeadTimeDistributionBins(filters: QueryFilters, basis: "created" | "released" = "created", metric: "gross" | "nett" = "gross") {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const startSql = basis === "released" ? PO_RELEASED_AT_SQL : PO_CREATED_AT_SQL;
  const grossMinutes = `DATEDIFF('minute', ${startSql}, ${NDC_RECEIVED_AT_SQL})`;
  const perPo = metric === "nett"
    ? `SELECT NETT_PO_KEY AS PROCESS_ORDER_FG, nett_minutes / 1440.0 AS lt_days
      FROM (${ltNettPerPoSql(`SELECT * FROM ${LT_TABLE} WHERE PO_FG_DONE_DATE IS NOT NULL AND ${datePred} ${ltWhere(filters)}`)}) n
      WHERE nett_minutes IS NOT NULL`
    : `SELECT PROCESS_ORDER_FG, ${grossMinutes} / 1440.0 AS lt_days
      FROM ${LT_TABLE}
      WHERE PO_FG_DONE_DATE IS NOT NULL
        AND ACTIVITY_TYPE = 'ACTUAL'
        AND ${datePred}
        ${ltWhere(filters)}
      GROUP BY PROCESS_ORDER_FG
      HAVING ${startSql} IS NOT NULL
        AND  ${NDC_RECEIVED_AT_SQL} IS NOT NULL
        AND  ${grossMinutes} >= 0`;
  return executeQuery<{ BIN_START: number; CNT: number; MEAN_DAYS: number; MEDIAN_DAYS: number; STDDEV_DAYS: number; TOTAL_POS: number }>(`
    WITH per_po AS (
      ${perPo}
    ),
    stats AS (
      SELECT AVG(lt_days)    AS mean_days,
             MEDIAN(lt_days) AS median_days,
             STDDEV(lt_days) AS stddev_days,
             COUNT(*)        AS total_pos
      FROM per_po
    ),
    bins AS (
      SELECT FLOOR(LEAST(lt_days, 38) / 2) * 2 AS bin_start, COUNT(*) AS cnt
      FROM per_po
      GROUP BY FLOOR(LEAST(lt_days, 38) / 2) * 2
    )
    SELECT
      b.bin_start   AS BIN_START,
      b.cnt         AS CNT,
      s.mean_days   AS MEAN_DAYS,
      s.median_days AS MEDIAN_DAYS,
      s.stddev_days AS STDDEV_DAYS,
      s.total_pos   AS TOTAL_POS
    FROM bins b CROSS JOIN stats s
    ORDER BY b.bin_start
  `, Array(metric === "nett" ? 2 : 1).fill([...dateBinds, ...ltBinds(filters)]).flat());
}

const PO_GROUP_COLS: { key: string; positions: string[] }[] = [
  { key: "PO",       positions: ["PO"] },
  { key: "WEIGHING", positions: ["TIMBANG"] },
  { key: "MIXING",   positions: ["OLAH", "CUCI OLAH"] },
  { key: "FILPAC",   positions: ["KEMAS 1", "KEMAS 2", "CUCI KEMAS"] },
  { key: "NDC",      positions: ["RECEIVE NDC"] },
  { key: "WIP",      positions: ["WIP"] },
];

export type LeadTimePoRow = {
  PROCESS_ORDER_FG: string; PRODUCT_CODE: string | null; PRODUCT_NAME: string | null; PLANT: string | null;
  GROSS_DAYS: number | null; NETT_DAYS: number | null;
} & Record<`${"G" | "N"}_${"PO" | "WEIGHING" | "MIXING" | "FILPAC" | "NDC" | "WIP"}`, number | null>;

export async function getLeadTimePoList(filters: QueryFilters, basis: "created" | "released" = "created") {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const startSql = basis === "released" ? PO_RELEASED_AT_SQL : PO_CREATED_AT_SQL;
  const groupCols = PO_GROUP_COLS.map(({ key, positions }) => {
    const inList = positions.map((p) => `'${p}'`).join(", ");
    return `SUM(CASE WHEN POSITION IN (${inList}) THEN GROSS_MIN END) / 1440.0 AS G_${key},
      SUM(CASE WHEN POSITION IN (${inList}) THEN NETT_MIN END) / 1440.0 AS N_${key}`;
  }).join(",\n      ");
  return executeQuery<LeadTimePoRow>(`
    WITH lt_rows AS (
      SELECT *
      FROM ${LT_TABLE}
      WHERE PO_FG_DONE_DATE IS NOT NULL
        AND ACTIVITY_TYPE = 'ACTUAL'
        AND ${datePred}
        ${ltWhere(filters)}
    ),
    po AS (
      SELECT PROCESS_ORDER_FG,
        MAX(PRODUCT_CODE) AS PRODUCT_CODE,
        MAX(PRODUCT_NAME) AS PRODUCT_NAME,
        MAX(PLANT)        AS PLANT,
        CASE WHEN ${startSql} IS NOT NULL AND ${NDC_RECEIVED_AT_SQL} IS NOT NULL
               AND DATEDIFF('minute', ${startSql}, ${NDC_RECEIVED_AT_SQL}) >= 0
             THEN DATEDIFF('minute', ${startSql}, ${NDC_RECEIVED_AT_SQL}) / 1440.0 END AS GROSS_DAYS
      FROM lt_rows
      GROUP BY PROCESS_ORDER_FG
    ),
    grp AS (
      SELECT PROCESS_ORDER_FG,
      SUM(NETT_MIN) / 1440.0 AS NETT_DAYS,
      ${groupCols}
      FROM (${ltSplitSql(`
        SELECT * FROM ${LT_TABLE}
        WHERE PO_FG_DONE_DATE IS NOT NULL AND ${datePred}
          ${ltWhere(filters)}`, startSql)}) x
      GROUP BY PROCESS_ORDER_FG
    )
    SELECT po.PROCESS_ORDER_FG, po.PRODUCT_CODE, po.PRODUCT_NAME, po.PLANT, po.GROSS_DAYS, grp.NETT_DAYS,
      ${PO_GROUP_COLS.map(({ key }) => `grp.G_${key}, grp.N_${key}`).join(", ")}
    FROM po LEFT JOIN grp ON grp.PROCESS_ORDER_FG = po.PROCESS_ORDER_FG
    WHERE po.GROSS_DAYS IS NOT NULL OR grp.NETT_DAYS IS NOT NULL
    ORDER BY po.GROSS_DAYS DESC NULLS LAST
    LIMIT 50000
  `, Array(3).fill([...dateBinds, ...ltBinds(filters)]).flat());
}

export type LineActivity = "mixing" | "filpac";
const LINE_POSITIONS: Record<LineActivity, string[]> = { mixing: ["OLAH"], filpac: ["KEMAS 1", "KEMAS 2"] };

export async function getLeadTimeByLineSku(filters: QueryFilters, activity: LineActivity = "filpac", scope: LtScopeArg = "created", metric: LtMetricArg = "gross") {
  const startSql = ltStartSql(scope);
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const positions = LINE_POSITIONS[activity].map((p) => `'${p}'`).join(", ");
  const ltCol = metric === "nett" ? "nett_days" : "gross_days";
  return executeQuery<{ LINE_NAME: string; PRODUCT_CODE: string | null; PRODUCT_NAME: string | null; PO_COUNT: number; SPAN_DAYS: number; QTY: number | null; AVG_LT_DAYS: number | null }>(`
    WITH per_po AS (
      SELECT
        PROCESS_ORDER_FG,
        DATEDIFF('minute', ${startSql}, ${NDC_RECEIVED_AT_SQL}) / 1440.0 AS gross_days,
        MAX(n.nett_minutes) / 1440.0 AS nett_days
      FROM ${LT_TABLE} lt
      ${ltNettJoin(datePred, filters)}
      WHERE ${datePred}
        ${ltWhere(filters)}
      GROUP BY PROCESS_ORDER_FG
    ),
    per_sku AS (
      SELECT
        PROCESS_ORDER_FG,
        LINE_NAME,
        PRODUCT_CODE,
        MAX(PRODUCT_NAME) AS PRODUCT_NAME,
        GREATEST(COALESCE(DATEDIFF('minute', MIN(ACTIVITY_START), MAX(ACTIVITY_STOP)), 0), 0) / 1440.0 AS span_days,
        MAX(RELEASE_QTY) AS qty
      FROM ${LT_TABLE}
      WHERE PO_FG_DONE_DATE IS NOT NULL
        AND ACTIVITY_TYPE = 'ACTUAL'
        AND POSITION IN (${positions})
        AND LINE_NAME IS NOT NULL
        AND ${datePred}
        ${ltWhere(filters)}
      GROUP BY PROCESS_ORDER_FG, LINE_NAME, PRODUCT_CODE
    )
    SELECT
      s.LINE_NAME,
      s.PRODUCT_CODE,
      MAX(s.PRODUCT_NAME) AS PRODUCT_NAME,
      COUNT(*) AS PO_COUNT,
      SUM(s.span_days) AS SPAN_DAYS,
      SUM(s.qty) AS QTY,
      AVG(g.${ltCol}) AS AVG_LT_DAYS
    FROM per_sku s
    LEFT JOIN per_po g ON g.PROCESS_ORDER_FG = s.PROCESS_ORDER_FG
    GROUP BY s.LINE_NAME, s.PRODUCT_CODE
  `, Array(4).fill([...dateBinds, ...ltBinds(filters)]).flat());
}

export async function getLeadTimeTacticalStats(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const rows = await executeQuery<{ MAX_GROSS_DAYS: number | null; AVG_PO_STAGE_DAYS: number | null; PO_COUNT: number; ON_TIME_COUNT: number; AT_RISK_COUNT: number; LATE_COUNT: number }>(`
    WITH per_po AS (
      SELECT PROCESS_ORDER_FG,
        DATEDIFF('minute',
          MIN(CASE WHEN ACTIVITY = 'PO' THEN ACTIVITY_STOP END),
          MAX(CASE WHEN ACTIVITY_SEQUENCE = 45 THEN ACTIVITY_STOP END)
        ) / 1440.0 AS gross_lt_days,
        SUM(CASE WHEN ACTIVITY = 'PO' THEN NET_LEADTIME ELSE 0 END) / 1440.0 AS po_stage_days
      FROM ${LT_TABLE}
      WHERE PO_FG_DONE_DATE IS NOT NULL
        AND ACTIVITY_TYPE = 'ACTUAL'
        AND ${datePred}
        ${ltWhere(filters)}
      GROUP BY PROCESS_ORDER_FG
      HAVING MIN(CASE WHEN ACTIVITY = 'PO' THEN ACTIVITY_STOP END) IS NOT NULL
        AND  MAX(CASE WHEN ACTIVITY_SEQUENCE = 45 THEN ACTIVITY_STOP END) IS NOT NULL
        AND  DATEDIFF('minute',
               MIN(CASE WHEN ACTIVITY = 'PO' THEN ACTIVITY_STOP END),
               MAX(CASE WHEN ACTIVITY_SEQUENCE = 45 THEN ACTIVITY_STOP END)
             ) >= 0
    )
    SELECT
      MAX(gross_lt_days)   AS MAX_GROSS_DAYS,
      AVG(po_stage_days)   AS AVG_PO_STAGE_DAYS,
      COUNT(*)             AS PO_COUNT,
      SUM(CASE WHEN gross_lt_days <= 13 THEN 1 ELSE 0 END)                               AS ON_TIME_COUNT,
      SUM(CASE WHEN gross_lt_days > 13 AND gross_lt_days <= 13 * 1.15 THEN 1 ELSE 0 END) AS AT_RISK_COUNT,
      SUM(CASE WHEN gross_lt_days > 13 * 1.15 THEN 1 ELSE 0 END)                         AS LATE_COUNT
    FROM per_po
  `, [...dateBinds, ...ltBinds(filters)]);
  return rows[0] ?? { MAX_GROSS_DAYS: null, AVG_PO_STAGE_DAYS: null, PO_COUNT: 0, ON_TIME_COUNT: 0, AT_RISK_COUNT: 0, LATE_COUNT: 0 };
}

export async function getLeadTimeAnalysisStats(filters: QueryFilters, scope: "created" | "released" = "created") {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const startSql = scope === "released" ? PO_RELEASED_AT_SQL : PO_CREATED_AT_SQL;
  const rows = await executeQuery<{
    GROSS_AVG: number | null; GROSS_MEDIAN: number | null; GROSS_P25: number | null; GROSS_P75: number | null; GROSS_P90: number | null; GROSS_MAX: number | null; GROSS_N: number;
    NETT_AVG: number | null; NETT_MEDIAN: number | null; NETT_P25: number | null; NETT_P75: number | null; NETT_P90: number | null; NETT_MAX: number | null; NETT_N: number;
    ONTIME: number; AT_RISK: number; LATE: number;
  }>(`
    WITH per_po AS (
      SELECT PROCESS_ORDER_FG,
        DATEDIFF('minute', ${startSql}, ${NDC_RECEIVED_AT_SQL}) / 1440.0 AS gross,
        MAX(n.nett_minutes) / 1440.0 AS nett
      FROM ${LT_TABLE} lt
      ${ltNettJoin(datePred, filters)}
      WHERE ${datePred}
        ${ltWhere(filters)}
      GROUP BY PROCESS_ORDER_FG
    )
    SELECT
      AVG(gross) AS GROSS_AVG, MEDIAN(gross) AS GROSS_MEDIAN,
      PERCENTILE_CONT(0.25) WITHIN GROUP (ORDER BY gross) AS GROSS_P25,
      PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY gross) AS GROSS_P75,
      PERCENTILE_CONT(0.9)  WITHIN GROUP (ORDER BY gross) AS GROSS_P90,
      MAX(gross) AS GROSS_MAX, COUNT(gross) AS GROSS_N,
      AVG(nett) AS NETT_AVG, MEDIAN(nett) AS NETT_MEDIAN,
      PERCENTILE_CONT(0.25) WITHIN GROUP (ORDER BY nett) AS NETT_P25,
      PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY nett) AS NETT_P75,
      PERCENTILE_CONT(0.9)  WITHIN GROUP (ORDER BY nett) AS NETT_P90,
      MAX(nett) AS NETT_MAX, COUNT(nett) AS NETT_N,
      COUNT_IF(gross <= ?) AS ONTIME,
      COUNT_IF(gross > ? AND gross <= ? * 1.15) AS AT_RISK,
      COUNT_IF(gross > ? * 1.15) AS LATE
    FROM per_po
  `, [...Array(3).fill([...dateBinds, ...ltBinds(filters)]).flat(), LEAD_TIME_TARGET_DAYS, LEAD_TIME_TARGET_DAYS, LEAD_TIME_TARGET_DAYS, LEAD_TIME_TARGET_DAYS]);
  return rows[0];
}

export async function getLeadTimeAnalysisWeekly(filters: QueryFilters, scope: "created" | "released" = "created") {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const startSql = scope === "released" ? PO_RELEASED_AT_SQL : PO_CREATED_AT_SQL;
  return executeQuery<{ WEEK: string; GROSS: number | null; NETT: number | null }>(`
    SELECT WEEK, AVG(gross) AS GROSS, AVG(nett) AS NETT
    FROM (
      SELECT PROCESS_ORDER_FG,
        DATE_TRUNC('week', ${prodDate("MAX(PO_FG_DONE_DATE)")}) AS WEEK,
        DATEDIFF('minute', ${startSql}, ${NDC_RECEIVED_AT_SQL}) / 1440.0 AS gross,
        MAX(n.nett_minutes) / 1440.0 AS nett
      FROM ${LT_TABLE} lt
      ${ltNettJoin(datePred, filters)}
      WHERE ${datePred}
        ${ltWhere(filters)}
      GROUP BY PROCESS_ORDER_FG
    ) sub
    GROUP BY WEEK
    ORDER BY WEEK
  `, Array(3).fill([...dateBinds, ...ltBinds(filters)]).flat());
}

export async function getLeadTimeProcessBreakdown(filters: QueryFilters, scope: "created" | "released" = "created") {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const startSql = scope === "released" ? PO_RELEASED_AT_SQL : PO_CREATED_AT_SQL;
  const binds = [...dateBinds, ...ltBinds(filters)];
  return executeQuery<{ STAGE: string; ACTIVITY: string; SEQ: number | null; GROSS_DAYS: number; NETT_DAYS: number }>(`
    WITH split AS (${ltSplitSql(`
      SELECT * FROM ${LT_TABLE}
      WHERE ${datePred}
        ${ltWhere(filters)}`, startSql)}
    ),
    po AS (
      SELECT PROCESS_ORDER_FG, SUM(GROSS_MIN) AS g, SUM(NETT_MIN) AS n
      FROM split
      GROUP BY PROCESS_ORDER_FG
    ),
    cnt AS (SELECT COUNT(g) AS GN, COUNT(n) AS NN FROM po)
    SELECT s.POSITION AS STAGE, s.ACTIVITY AS ACTIVITY, MIN(s.ACTIVITY_SEQUENCE) AS SEQ,
      COALESCE(SUM(s.GROSS_MIN), 0) / 1440.0 / NULLIF(MAX(c.GN), 0) AS GROSS_DAYS,
      COALESCE(SUM(s.NETT_MIN), 0) / 1440.0 / NULLIF(MAX(c.NN), 0) AS NETT_DAYS
    FROM split s CROSS JOIN cnt c
    WHERE s.POSITION IS NOT NULL
    GROUP BY s.POSITION, s.ACTIVITY
  `, [...binds, ...binds]);
}

export async function getLeadTimeFilterOptions(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const binds = [...dateBinds, ...plantBinds(filters.plant)];
  const where = `WHERE ${datePred} ${plantWhere(filters.plant)}`;
  const list = (col: string, extra = "") => executeQuery<{ V: string; L: string | null; S: number | null }>(`
    SELECT ${col} AS V, ${extra || "NULL"} AS L, MIN(ACTIVITY_SEQUENCE) AS S
    FROM ${LT_TABLE} ${where} AND ${col} IS NOT NULL
    GROUP BY ${col}
    ORDER BY ${col}
    LIMIT 30000
  `, binds);
  const activityList = () => executeQuery<{ V: string; L: string | null; S: number | null; P: string | null }>(`
    SELECT ACTIVITY AS V, NULL AS L, MIN(ACTIVITY_SEQUENCE) AS S, MAX(POSITION) AS P
    FROM ${LT_TABLE} ${where} AND ACTIVITY IS NOT NULL
    GROUP BY ACTIVITY
    ORDER BY ACTIVITY
    LIMIT 30000
  `, binds);
  const [po, activity, lineCategory, line, skuGroup, sku, variant] = await Promise.all([
    list("PROCESS_ORDER_FG"),
    activityList(),
    list("LINE_CATEGORY"),
    list("LINE_NAME"),
    list("SKU_GROUP"),
    list("PRODUCT_CODE", "MAX(PRODUCT_NAME)"),
    list("PRODUCT_VARIANT"),
  ]);
  return { po, activity, lineCategory, line, skuGroup, sku, variant };
}
