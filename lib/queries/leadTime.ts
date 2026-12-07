// Lead time KPI and breakdowns (Overview card, Tactical, Monitor): gross / nett, composition, stages, plant,
// SKU, scatter, position, trend.
import { executeQuery } from "@/lib/db";
import { prodDate } from "@/lib/kpi/productionDay";
import { LEAD_TIME_START_SQL, NDC_RECEIVED_AT_SQL, PO_CREATED_AT_SQL, PO_RELEASED_AT_SQL } from "@/lib/lead-time/leadTimeDefinition";
import { LT_TABLE, ltBinds, type LtMetricArg, ltNettPerPoSql, type LtScopeArg, ltSplitSql, ltStartSql, ltWhere, periodDateWhere, plantBinds, plantWhere, type QueryFilters, splitCol, type TrendGrain, truncUnit } from "./shared";

// Lead Time phases — both PO phases side by side, independent of LEAD_TIME_BASIS (for the Lead Time page).
// Gross lead time from PO Released → NDC (mirrors getLeadTimeKPI gross but using ACTIVITY_STOP of 'PO' as start).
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

// Lead Time → CT_MANUF_LEADTIME
// Gross: DATEDIFF(lead time start → RECEIVE NDC stop) per PO — start per LEAD_TIME_BASIS (lib/lead-time/leadTimeDefinition.ts)
// Nett:  per PO, first Weighing → Receive NDC minus WIP (ltNettPerPoSql, lib/lead-time/leadTimeDefinition.ts)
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

// Lead Time composition → CT_MANUF_LEADTIME.ACTIVITY_CATEGORY (VA / NNVA / UNVA)
// Per PO: SUM(NET_LEADTIME) per category, then AVG across POs (days).
// WIP = UNVA rows with ACTIVITY_TYPE = 'WIP' (potential saving if WIP is removed).
// Activities run in parallel, so VA + NNVA + UNVA can exceed gross lead time.
// With `split`, the categories come from ltSplitSql (gross or nett), so VA + NNVA + UNVA add up to the lead time
// (Lead Time page + Tactical donut); without, the KPI snapshot's original NET_LEADTIME sums.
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

// Lead Time composition by month → sparklines for VA / NNVA / UNVA cards
// Same per-PO logic as getLeadTimeComposition(), grouped by week of PO_FG_DONE_DATE.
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

// Same per-PO logic as getLeadTimeComposition(), grouped by month of PO_FG_DONE_DATE.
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

// Lead Time trend per POSITION → weekly line chart on /lead-time
// Per PO + POSITION: SUM(NET_LEADTIME), then AVG across POs that have that position, per week of PO_FG_DONE_DATE.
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

// Lead Time vs PO count per SKU → scatter plot on /lead-time
// X = COUNT(DISTINCT PROCESS_ORDER_FG), Y = AVG gross lead time (PO start → RECEIVE NDC stop) in days.
// Limited to SKUs with fewer than 100 POs in the period (100+ = few outliers that compress the axis).
// Lead time per stage (POSITION) × ACTIVITY_CATEGORY → Pareto stacked bar on /lead-time
// DAYS = the ltSplitSql split (gross or nett) per PO, so the bars add up to the lead time.
// WIP rows ("WIP AFTER <activity>") are also mapped to the stage of that activity (ATTACHED_STAGE),
// so the chart can show WIP either as its own bar or folded into the stage it follows.
export async function getLeadTimeByStageCategory(filters: QueryFilters, scope: LtScopeArg = "created", metric: LtMetricArg = "gross") {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const binds = [...dateBinds, ...ltBinds(filters)];
  const col = splitCol(metric);
  // ACTIVITY_SEQUENCE = process flow order 1–45 (PO 1 → WIP AFTER PO 2 → WEIGHING 3 … RECEIVE NDC 45), one per activity.
  // ACTIVITY_ID is not an order (every WIP activity has 99). Days = the ltSplitSql split ÷ POs with a value, so the
  // bars add up to the gross / nett lead time (Scope sets where gross starts).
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

// Box-plot percentiles per group process — min, p25, median, mean, p75, p90, max, count.
// Groups POSITION codes into the 6 PROCESS_GROUPS; sums the ltSplitSql split (gross or nett) per PO per group first,
// then computes percentiles across POs so they reflect per-PO-per-group experience.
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

// Lead time per stage (POSITION): actual vs standard → Overview Tactical view
// ACTUAL_DAYS = SUM(NET_LEADTIME) / COUNT(DISTINCT PO in period) / 1440 (same basis as the Pareto above).
// STD_DAYS    = SUM(ACTIVITY_LEADTIME_STD) on the same basis — the column is minutes per activity row.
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

// Lead time breakdown per plant → Overview Tactical table. Network row = GROUPING(PLANT) = 1.
// Per PO: gross (PO start → RECEIVE NDC stop) and nett (ACTUAL, LINE_CATEGORY NOT NULL) as in getLeadTimeKPI.
// ONTIME_PCT = share of POs with gross ≤ targetDays. Stage minutes are summed per plant × POSITION;
// divide by GROSS_N / NETT_N for days per PO, so the process columns add up to gross / nett (ltSplitSql).
// basis = where gross starts (Overview Tactical toggle) — it also sets the window the gross split covers.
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
      -- Plant rows: per (plant, PO). Network row: per PO over all its rows — a PO made in one plant and
      -- packed in another has no start or no end inside either plant, so a per-plant split would drop it
      -- (cross-plant POs are not attributed to a plant yet — docs/KNOWN_ISSUES.md).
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
        -- Gauge buckets (same as the Tactical gauge): on time ≤ target, at risk ≤ +15%, late above — follow the basis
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
        -- Gauge buckets (same as the Tactical gauge): on time ≤ target, at risk ≤ +15%, late above — follow the basis
        COUNT_IF(gross_minutes <= ? * 1440) AS ONTIME_N,
        COUNT_IF(gross_minutes > ? * 1440 AND gross_minutes <= ? * 1440 * 1.15) AS ATRISK_N,
        COUNT_IF(gross_minutes > ? * 1440 * 1.15) AS LATE_N
      FROM po_network
    `, [...binds, ...Array(5).fill(targetDays), ...Array(5).fill(targetDays)]),
    // Per activity (Process view of the plant table), split so the columns add up to gross / nett (ltSplitSql);
    // the route also sums them per POSITION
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
  // Brand includes null rows (shown as "(No Brand)"); other dims filter null.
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

// Top 10 SKU by lead time → composition / range chart on /lead-time
// Per SKU (≥5 POs): AVG / P10 / P90 of the lead time (gross on the Scope, or nett) and AVG VA / NNVA / UNVA days
// from the ltSplitSql split, so the three add up to the average. Top 10 by the average.
export async function getLeadTimeTopSku(filters: QueryFilters, scope: LtScopeArg = "created", metric: LtMetricArg = "gross") {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const binds = [...dateBinds, ...ltBinds(filters)];
  const col = splitCol(metric);
  // Per PO: lead time (gross on the Scope, or nett) and its VA / NNVA / UNVA split (ltSplitSql) — the three add up to it.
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
    // Nett per stage = the nett split (ltSplitSql), so the stages add up to nett (PO / WIP have none)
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
