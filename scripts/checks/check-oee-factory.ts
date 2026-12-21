// Quick check: what FACTORY_ID values exist in DETAIL_OEE_15_MINUTES?
// Run: npx tsx --env-file=.env.local scripts/checks/check-oee-factory.ts
import { executeSnowflakeQuery } from "@/lib/db";

(async () => {
  console.log("Querying FACTORY_ID values...");
  const rows = await executeSnowflakeQuery<{ FID: string; CNT: number }>(`
    SELECT COALESCE(FACTORY_ID, '(null)') AS FID, COUNT(*) AS CNT
    FROM DATAMART.SMART_MANUFACTURE.DETAIL_OEE_15_MINUTES
    GROUP BY 1 ORDER BY 2 DESC LIMIT 15
  `);
  console.log("\nFACTORY_ID values in DETAIL_OEE_15_MINUTES:");
  rows.forEach((r) => console.log(`  ${r.FID}: ${Number(r.CNT).toLocaleString()} rows`));
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
