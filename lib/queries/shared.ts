// Shared building blocks for every query module: filters, LT_TABLE, plant / date / lead time split helpers,
// Output's plant-by-form rule. Internal: lib/queries/index.ts re-exports only LT_TABLE and the public types.
import { PROD_TODAY_SQL, prodDate } from "@/lib/kpi/productionDay";
import { NDC_RECEIVED_AT_SQL, NETT_ROW_SQL, NETT_START_AT_SQL, PO_CREATED_AT_SQL, PO_RELEASED_AT_SQL } from "@/lib/lead-time/leadTimeDefinition";
import { activeDims, type LtDims } from "@/lib/lead-time/leadTimeFilters";

export interface QueryFilters {
  plant?: string;
  startDate?: string;
  endDate?: string;
  period?: string;       // "YTD" | "30D" | "90D" | "6M" | "Today" | "This Week" | "Last Week" | "This Month" | "Last Month" | "Custom"
  leadTimeType?: string; // "Gross Time" | "Nett Time"
  timeUnit?: string;     // "Daily" | "Hourly"
  /** Lead Time page filters (PO-level) — only read by lead time queries via ltWhere() / ltBinds() */
  lt?: LtDims;
}

// Lead time rows with PLANT = the PO's LAST plant (the row with the highest ACTIVITY_SEQUENCE, latest stop on ties).
// ~145 POs run bulk in one plant and pack in another; read per (plant, PO) they have no start or no end and drop out.
// Every lead time query reads this instead of the table, so the plant filter and per-plant groupings attribute
// each PO to one plant (decided 2026-10-13: last plant). Small table (~0.8M rows) — the window costs ~0.3 s.
export const LT_TABLE = `(
  SELECT t.* EXCLUDE (PLANT),
    FIRST_VALUE(t.PLANT) OVER (PARTITION BY t.PROCESS_ORDER_FG ORDER BY t.ACTIVITY_SEQUENCE DESC NULLS LAST, t.ACTIVITY_STOP DESC NULLS LAST) AS PLANT
  FROM MIGRATION.CONTROL_TOWER.CT_MANUF_LEADTIME t
)`;

// Plant filter as a parameterized predicate: plantWhere() gives the SQL (with ?),
// plantBinds() the matching values — append them after the date binds.
export const hasPlant = (plant?: string): plant is string => !!plant && plant !== "All Plant";
export const plantWhere = (plant?: string, col = "PLANT") => (hasPlant(plant) ? `AND ${col} = ?` : "");
export const plantBinds = (plant?: string): unknown[] => (hasPlant(plant) ? [plant] : []);

// Lead time queries: plant filter + the Lead Time page filters (lib/lead-time/leadTimeFilters.ts). A dimension filter keeps
// whole POs that have at least one row matching each value; it reads the raw table (these attributes do not depend
// on the owner plant). Use ltWhere()/ltBinds() exactly where plantWhere()/plantBinds() would go.
export const ltWhere = (f: QueryFilters) => {
  const dims = activeDims(f.lt);
  return plantWhere(f.plant) + (dims.length === 0 ? "" : `
    AND PROCESS_ORDER_FG IN (
      SELECT PROCESS_ORDER_FG FROM MIGRATION.CONTROL_TOWER.CT_MANUF_LEADTIME
      GROUP BY PROCESS_ORDER_FG
      HAVING ${dims.map((d) => `MAX(IFF(${d.column} IN (${d.values.map(() => "?").join(",")}), 1, 0)) = 1`).join(" AND ")}
    )`);
};
export const ltBinds = (f: QueryFilters): unknown[] => [...plantBinds(f.plant), ...activeDims(f.lt).flatMap((d) => d.values)];

export type LtScopeArg = "created" | "released";
export type LtMetricArg = "gross" | "nett";
export const ltStartSql = (scope: LtScopeArg = "created") => (scope === "released" ? PO_RELEASED_AT_SQL : PO_CREATED_AT_SQL);
/** Split column + the matching PO count column name for a Gross / Nett choice (ltSplitSql). */
export const splitCol = (metric: LtMetricArg = "gross") => (metric === "nett" ? "NETT_MIN" : "GROSS_MIN");

// Lead time split per activity row, additive (one rule for the plant table, the PO table and the sunburst):
//   GROSS_MIN — every minute of the PO's gross window (start → Receive NDC) belongs to exactly one row: the row that
//               started last. Rows running in parallel hand the time over when the next one starts, so the rows of a PO
//               add up to its gross lead time exactly. Every ACTIVITY_TYPE counts (ACTUAL, WAITING, WIP).
//   NETT_MIN  — the same hand-over rule inside the nett window (NETT_START_AT_SQL → Receive NDC), for the rows that
//               are not PO / WIP (lib/lead-time/leadTimeDefinition.ts): nett = window minus WIP time, and the rows add up to it.
// `src` = an SQL source with the lead time columns (already filtered); every source column is passed through. The next start is MIN over the following rows
// (explicit frame) rather than LEAD(), which ClickHouse does not have.
export const ltSplitSql = (src: string, startSql: string) => `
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

/** Nett minutes per PO (NETT_PO_KEY = PROCESS_ORDER_FG, nett_minutes): NETT_MIN of ltSplitSql summed. `src` is bound twice. */
export const ltNettPerPoSql = (src: string) =>
  `SELECT PROCESS_ORDER_FG AS NETT_PO_KEY, SUM(NETT_MIN) AS nett_minutes FROM (${ltSplitSql(src, PO_CREATED_AT_SQL)}) np GROUP BY PROCESS_ORDER_FG`;

/** Join for a per-PO query on LT_TABLE (unqualified PROCESS_ORDER_FG): adds `n.nett_minutes`. Its binds
 *  (date + ltBinds, twice) come before the query's WHERE binds. Alias the table (`FROM ${LT_TABLE} lt`):
 *  ClickHouse rejects a joined subquery without an alias (Code 206 ALIAS_REQUIRED). */
export const ltNettJoin = (datePred: string, filters: QueryFilters) =>
  `LEFT JOIN (${ltNettPerPoSql(`SELECT * FROM ${LT_TABLE} WHERE ${datePred} ${ltWhere(filters)}`)}) n ON n.NETT_PO_KEY = PROCESS_ORDER_FG`;

// Trend granularity for line charts. Only these two literals are ever put into DATE_TRUNC.
export type TrendGrain = "week" | "month";
export const truncUnit = (grain?: string): TrendGrain => (grain === "month" ? "month" : "week");

// Translates the Tableau Period calc filter to a parameterized Snowflake WHERE predicate.
// Returns { sql, binds } — sql uses ? placeholders, binds holds the values.
// Days are production days (07:00 → 07:00 WIB, lib/kpi/productionDay.ts): a timestamp before 07:00 counts in the
// previous day, week and month. DATE-only columns (CORRECTION_DATE) are already a day.
// Period-relative cases use the server clock (no drift); custom/fallback cases bind the dates as typed DATE params.
// Yield bulk loss tables: ACTUAL_FINISH_DATE / FG_ACTUAL_FINISH_DATE are Date32 (no time).
export const DATE_ONLY_COLS = new Set(["CORRECTION_DATE", "ACTUAL_FINISH_DATE", "FG_ACTUAL_FINISH_DATE"]);
export const dayOf = (col: string) => (DATE_ONLY_COLS.has(col.replace(/^\w+\./, "")) ? `${col}::DATE` : prodDate(col));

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

// ── Output datamarts: plant ────────────────────────────────────────────────────────────────────────────────
// The FG and Bulk datamarts have no PLANT column, but each material form is made in one plant (YTD 2026, FG pcs:
// LIQUID 100% J2, SEMISOLID 99% J4, POWDER 100% J1; the form "J6" is plant J6). Output's plant is the plant of its
// form (user decision 2026-11-02): the plant filter, the Output per Plant donut, Metric Trend By plant and the AI
// plant drivers all use it, so they agree to the unit and add up to the card. A form not in the map → "(Not set)".
// Update the map if a form moves plant; replace it once the datamarts carry a plant.
export const OUTPUT_FORM_PLANT: Record<string, string> = { LIQUID: "J2", SEMISOLID: "J4", POWDER: "J1", J6: "J6" };
export const OUTPUT_PLANT_SQL = `CASE MATERIAL_FORM_NAME ${Object.entries(OUTPUT_FORM_PLANT).map(([f, p]) => `WHEN '${f}' THEN '${p}'`).join(" ")} ELSE '${"(Not set)"}' END`;
export const outputPlantWhere = (plant?: string) => (hasPlant(plant) ? `AND ${OUTPUT_PLANT_SQL} = ?` : "");
