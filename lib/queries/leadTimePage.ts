// Lead Time page and Tactical: group process, distribution, PO list, lines, tactical stats, Analysis tab, filter options.
import { executeQuery } from "@/lib/db";
import { prodDate } from "@/lib/kpi/productionDay";
import { LEAD_TIME_TARGET_DAYS, NDC_RECEIVED_AT_SQL, PO_CREATED_AT_SQL, PO_RELEASED_AT_SQL } from "@/lib/lead-time/leadTimeDefinition";
import { LT_TABLE, ltBinds, type LtMetricArg, ltNettJoin, ltNettPerPoSql, type LtScopeArg, ltSplitSql, ltStartSql, ltWhere, periodDateWhere, plantBinds, plantWhere, type QueryFilters } from "./shared";

// Tactical Overview donut (Lead Time tab): avg days per ACTIVITY across completed POs in the period.
export async function getLeadTimeGroupProcess(filters: QueryFilters) {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  // Group by POSITION (stage code) so the result matches PROCESS_GROUPS.stages for the DonutCard.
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

// Tactical Overview histogram (Lead Time tab): 2-day bins up to >38d, with mean/median/stddev/total.
// gross = start (basis) → RECEIVE NDC; nett = first Weighing → Receive NDC minus WIP (ltNettPerPoSql, same as getLeadTimeKPI),
// which does not depend on the basis.
export async function getLeadTimeDistributionBins(filters: QueryFilters, basis: "created" | "released" = "created", metric: "gross" | "nett" = "gross") {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const startSql = basis === "released" ? PO_RELEASED_AT_SQL : PO_CREATED_AT_SQL;
  const grossMinutes = `DATEDIFF('minute', ${startSql}, ${NDC_RECEIVED_AT_SQL})`;
  // Nett reads every row type (WIP rows mark the time left out), so no ACTUAL filter there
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

// Lead Time page → Analysis tab: one row per PO under the distribution histogram (same population as
// getLeadTimeDistributionBins: completed in the period, ACTUAL rows, Lead Time page filters). Gross = start
// (PO Created / Released) → RECEIVE NDC; nett = first Weighing → Receive NDC minus WIP. Per process group (PROCESS_GROUPS):
// the ltSplitSql split, so the group columns add up to the PO's gross / nett — same rule as the plant table and the
// sunburst. The browser bins the POs with the same rule as the SQL to filter by a clicked bar.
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
    -- Group columns: the split that adds up to gross / nett (ltSplitSql) — every row type, not only ACTUAL.
    -- Nett per PO = the sum of its nett split (first Weighing → Receive NDC minus WIP).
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

// Lead Time page → Analysis tab: "Lead Time per Line" bubble chart + "Lead Time SKU per Line" table.
// Process time at a line = span of the activity rows of that process on that line per PO (first start → last stop);
// Mixing = OLAH, Filling Packing = KEMAS 1 / KEMAS 2 (cleaning rows left out). Volume = RELEASE_QTY (pcs, one
// value per PO). One row per line × SKU with sums, so the browser can aggregate per line exactly
// (avg = SPAN_DAYS / PO_COUNT). Same population as the PO list (completed in the period, ACTUAL rows, page filters).
export type LineActivity = "mixing" | "filpac";
const LINE_POSITIONS: Record<LineActivity, string[]> = { mixing: ["OLAH"], filpac: ["KEMAS 1", "KEMAS 2"] };

export async function getLeadTimeByLineSku(filters: QueryFilters, activity: LineActivity = "filpac", scope: LtScopeArg = "created", metric: LtMetricArg = "gross") {
  const startSql = ltStartSql(scope);
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const positions = LINE_POSITIONS[activity].map((p) => `'${p}'`).join(", ");
  // Two CTEs: per_po reads all rows per PO so PO+NDC rows are visible (same gross / nett as getLeadTimeAnalysisStats);
  // per_sku uses ACTUAL+POSITION filter like the original to get LINE_NAME and span.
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

// Tactical Overview gauge stats (Lead Time tab): max gross LT (gauge right end), avg PO-stage days, PO count.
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

// ── Lead Time page (Analysis tab) ─────────────────────────────────────────────
// Per PO: gross = start (scope: PO Created / Released) → RECEIVE NDC; nett = ltNettJoin (first Weighing → NDC minus WIP); was rows with a
// LINE_CATEGORY (same as getLeadTimeKPI). Stats are over POs that have the value.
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
      -- Same buckets as the Tactical gauge (getLeadTimeTacticalStats): on time ≤ target, at risk ≤ +15%, late above
      COUNT_IF(gross <= ?) AS ONTIME,
      COUNT_IF(gross > ? AND gross <= ? * 1.15) AS AT_RISK,
      COUNT_IF(gross > ? * 1.15) AS LATE
    FROM per_po
  `, [...Array(3).fill([...dateBinds, ...ltBinds(filters)]).flat(), LEAD_TIME_TARGET_DAYS, LEAD_TIME_TARGET_DAYS, LEAD_TIME_TARGET_DAYS, LEAD_TIME_TARGET_DAYS]);
  return rows[0];
}

/** Weekly average gross (scope) and nett per PO — sparkline of the Lead Time card. */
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

/**
 * Time per activity per PO (Group Process and Process sunburst). Values are summed over POs ÷ all POs, so they add up.
 * Gross / Nett = the ltSplitSql split (nett: first Weighing → Receive NDC minus WIP).
 */
export async function getLeadTimeProcessBreakdown(filters: QueryFilters, scope: "created" | "released" = "created") {
  const { sql: datePred, binds: dateBinds } = periodDateWhere("PO_FG_DONE_DATE", filters.period, filters.startDate, filters.endDate);
  const startSql = scope === "released" ? PO_RELEASED_AT_SQL : PO_CREATED_AT_SQL;
  const binds = [...dateBinds, ...ltBinds(filters)];
  // ltSplitSql: gross ÷ POs with a gross value, nett ÷ POs with a nett value, so the activities add up to the
  // Lead Time card's gross / nett average.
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

/** Dropdown values for the Lead Time page filters, for the current period and plant (other filters ignored). */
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
