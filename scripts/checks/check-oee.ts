// Quick check: does DETAIL_OEE_15_MINUTES exist and have data?
// Run: npx tsx --env-file=.env.local scripts/checks/check-oee.ts
// Opens browser for MFA — approve the Snowflake SSO prompt, then wait for results.
import snowflake from "snowflake-sdk";

const ACCOUNT   = process.env.SNOWFLAKE_ACCOUNT!;
const USERNAME  = process.env.SNOWFLAKE_USERNAME!;
const WAREHOUSE = process.env.SNOWFLAKE_WAREHOUSE || "COMPUTE_WH";

function query<T = Record<string, unknown>>(conn: snowflake.Connection, sql: string): Promise<T[]> {
  return new Promise((resolve, reject) =>
    conn.execute({ sqlText: sql, complete: (err, _stmt, rows) => err ? reject(err) : resolve((rows ?? []) as T[]) })
  );
}

async function main() {
  console.log(`Connecting as ${USERNAME} with externalbrowser MFA + role web_ct_manuf...`);
  console.log("→ A browser window will open. Approve the MFA prompt, then come back here.\n");

  const conn = snowflake.createConnection({
    account: ACCOUNT,
    username: USERNAME,
    authenticator: "EXTERNALBROWSER",
    warehouse: WAREHOUSE,
    database: "DATAMART",
    schema: "SMART_MANUFACTURE",
  });

  await new Promise<void>((resolve, reject) => conn.connectAsync((err) => err ? reject(err) : resolve()));
  console.log("Connected.\n");

  console.log("=== 1. Row count per year ===");
  try {
    const rows = await query<{ YEAR: string; CNT: number }>(conn, `
      SELECT DATE_TRUNC('year', START_TIMESTAMP)::DATE AS YEAR, COUNT(*) AS CNT
      FROM DATAMART.SMART_MANUFACTURE.DETAIL_OEE_15_MINUTES
      GROUP BY 1 ORDER BY 1 DESC LIMIT 5`);
    if (!rows.length) console.log("  Table empty or no rows.");
    else rows.forEach((r) => console.log(`  ${r.YEAR}: ${Number(r.CNT).toLocaleString()} rows`));
  } catch (e) { console.error("  FAILED:", (e as Error).message); }

  console.log("\n=== 2. Distinct FACTORY_ID values ===");
  try {
    const rows = await query<{ FACTORY_ID: string; CNT: number }>(conn, `
      SELECT FACTORY_ID, COUNT(*) AS CNT
      FROM DATAMART.SMART_MANUFACTURE.DETAIL_OEE_15_MINUTES
      GROUP BY 1 ORDER BY CNT DESC LIMIT 10`);
    rows.forEach((r) => console.log(`  ${r.FACTORY_ID}: ${Number(r.CNT).toLocaleString()}`));
  } catch (e) { console.error("  FAILED:", (e as Error).message); }

  console.log("\n=== 3. Most recent 5 rows (raw score values) ===");
  try {
    const rows = await query<{ TS: string; FID: string; OEE: number; A: number; P: number; Q: number }>(conn, `
      SELECT START_TIMESTAMP AS TS, FACTORY_ID AS FID,
        OEE_SCORE_VALUE AS OEE, AVAILABILITY_SCORE_VALUE AS A,
        PERFORMANCE_SCORE_VALUE AS P, QUALITY_SCORE_VALUE AS Q
      FROM DATAMART.SMART_MANUFACTURE.DETAIL_OEE_15_MINUTES
      ORDER BY START_TIMESTAMP DESC LIMIT 5`);
    rows.forEach((r) => console.log(`  ${r.TS} | ${r.FID} | OEE=${r.OEE} A=${r.A} P=${r.P} Q=${r.Q}`));
  } catch (e) { console.error("  FAILED:", (e as Error).message); }

  console.log("\n=== 4. OEE aggregated YTD — same query the app runs ===");
  try {
    const rows = await query<{ PLANT: string; OEE: number; A: number; P: number; Q: number }>(conn, `
      SELECT
        CASE FACTORY_ID WHEN 'JTK1' THEN 'J1' WHEN 'JTK2' THEN 'J2' WHEN 'JTK4' THEN 'J4' ELSE FACTORY_ID END AS PLANT,
        AVG(AVAILABILITY_SCORE_VALUE) * 100 AS A,
        AVG(PERFORMANCE_SCORE_VALUE)  * 100 AS P,
        AVG(QUALITY_SCORE_VALUE)      * 100 AS Q,
        AVG(OEE_SCORE_VALUE)          * 100 AS OEE
      FROM DATAMART.SMART_MANUFACTURE.DETAIL_OEE_15_MINUTES
      WHERE DATEADD('hour', -7, START_TIMESTAMP)::DATE BETWEEN DATE_TRUNC('year', CURRENT_DATE()) AND CURRENT_DATE()
        AND OEE_SCORE_VALUE > 0
        AND FACTORY_ID IS NOT NULL
      GROUP BY FACTORY_ID ORDER BY PLANT`);
    if (!rows.length) console.log("  No rows — OEE_SCORE_VALUE > 0 filter may be eliminating everything, or no YTD data.");
    else rows.forEach((r) => console.log(`  ${r.PLANT}: OEE=${Number(r.OEE).toFixed(1)}% A=${Number(r.A).toFixed(1)}% P=${Number(r.P).toFixed(1)}% Q=${Number(r.Q).toFixed(1)}%`));
  } catch (e) { console.error("  FAILED:", (e as Error).message); }

  console.log("\n=== 5. Without OEE_SCORE_VALUE > 0 (how many intervals are zero?) ===");
  try {
    const rows = await query<{ PLANT: string; OEE: number; NONZERO_PCT: number; CNT: number }>(conn, `
      SELECT
        CASE FACTORY_ID WHEN 'JTK1' THEN 'J1' WHEN 'JTK2' THEN 'J2' WHEN 'JTK4' THEN 'J4' ELSE FACTORY_ID END AS PLANT,
        AVG(OEE_SCORE_VALUE) * 100 AS OEE,
        COUNT(CASE WHEN OEE_SCORE_VALUE > 0 THEN 1 END) * 100.0 / COUNT(*) AS NONZERO_PCT,
        COUNT(*) AS CNT
      FROM DATAMART.SMART_MANUFACTURE.DETAIL_OEE_15_MINUTES
      WHERE DATEADD('hour', -7, START_TIMESTAMP)::DATE BETWEEN DATE_TRUNC('year', CURRENT_DATE()) AND CURRENT_DATE()
        AND FACTORY_ID IS NOT NULL
      GROUP BY FACTORY_ID ORDER BY PLANT`);
    rows.forEach((r) => console.log(`  ${r.PLANT}: OEE=${Number(r.OEE).toFixed(1)}%  non-zero intervals=${Number(r.NONZERO_PCT).toFixed(0)}%  total=${Number(r.CNT).toLocaleString()}`));
  } catch (e) { console.error("  FAILED:", (e as Error).message); }

  console.log("\n=== 6. DETAIL_LOSS_ANATOMY — columns ===");
  try {
    const rows = await query<{ COLUMN_NAME: string; DATA_TYPE: string }>(conn, `
      SELECT COLUMN_NAME, DATA_TYPE
      FROM DATAMART.INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = 'SMART_MANUFACTURE' AND TABLE_NAME = 'DETAIL_LOSS_ANATOMY'
      ORDER BY ORDINAL_POSITION`);
    rows.forEach((r) => console.log(`  ${r.COLUMN_NAME}  (${r.DATA_TYPE})`));
  } catch (e) { console.error("  FAILED:", (e as Error).message); }

  console.log("\n=== 7. DETAIL_LOSS_ANATOMY — sample 5 rows ===");
  try {
    const rows = await query<Record<string, unknown>>(conn, `
      SELECT * FROM DATAMART.SMART_MANUFACTURE.DETAIL_LOSS_ANATOMY LIMIT 5`);
    rows.forEach((r) => console.log("  ", JSON.stringify(r)));
  } catch (e) { console.error("  FAILED:", (e as Error).message); }

  console.log("\n=== 8. DETAIL_LOSS_ANATOMY — distinct loss category / type values ===");
  try {
    const cols = ["LOSS_CATEGORY", "LOSS_TYPE", "LOSS_REASON", "LOSS_CODE"];
    for (const col of cols) {
      try {
        const rows = await query<{ V: string; CNT: number }>(conn,
          `SELECT ${col} AS V, COUNT(*) AS CNT FROM DATAMART.SMART_MANUFACTURE.DETAIL_LOSS_ANATOMY GROUP BY 1 ORDER BY CNT DESC LIMIT 10`);
        console.log(`  ${col}:`, rows.map((r) => `${r.V}(${r.CNT})`).join(", "));
      } catch { console.log(`  ${col}: column not found`); }
    }
  } catch (e) { console.error("  FAILED:", (e as Error).message); }

  console.log("\n=== 9. DETAIL_LOSS_ANATOMY — YTD row count + date range ===");
  try {
    const rows = await query<{ CNT: number; MIN_DT: string; MAX_DT: string }>(conn, `
      SELECT COUNT(*) AS CNT, MIN(START_TIMESTAMP) AS MIN_DT, MAX(START_TIMESTAMP) AS MAX_DT
      FROM DATAMART.SMART_MANUFACTURE.DETAIL_LOSS_ANATOMY`);
    rows.forEach((r) => console.log(`  total=${Number(r.CNT).toLocaleString()}  from=${r.MIN_DT}  to=${r.MAX_DT}`));
  } catch (e) {
    // Try without START_TIMESTAMP
    try {
      const rows2 = await query<Record<string, unknown>>(conn, `SELECT COUNT(*) AS CNT FROM DATAMART.SMART_MANUFACTURE.DETAIL_LOSS_ANATOMY`);
      console.log("  total rows:", rows2[0]);
    } catch (e2) { console.error("  FAILED:", (e2 as Error).message); }
  }

  conn.destroy((e) => { if (e) console.error("Disconnect error:", e.message); });
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
