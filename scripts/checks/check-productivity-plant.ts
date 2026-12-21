// Check J6 E2E column values to diagnose zero productivity
// Run: npx tsx --env-file=.env.local scripts/checks/check-productivity-plant.ts
import { executeQuery } from "@/lib/db";

(async () => {
  // 1. How many J6 rows pass E2E_VALID_SQL vs total
  const valid = await executeQuery<{ TOTAL: number; VALID: number; VALID_PCT: number }>(`
    SELECT
      COUNT(*) AS TOTAL,
      countIf(QTY_KEMAS > 0 AND (UPSTREAM_LEADTIME_IN_HOUR * UPSTREAM_OPERATOR + DOWNSTREAM_LEADTIME_IN_HOUR * DOWNSTREAM_OPERATOR) > 0) AS VALID,
      VALID * 100.0 / TOTAL AS VALID_PCT
    FROM MIGRATION.CONTROL_TOWER.CT_MANUF_E2E
    WHERE PLANT = 'J6'
  `);
  console.log("J6 E2E valid rows:", valid[0]);

  // 2. Sample upstream/downstream values for J6
  const sample = await executeQuery<Record<string, unknown>>(`
    SELECT
      QTY_KEMAS,
      UPSTREAM_LEADTIME_IN_HOUR,
      UPSTREAM_OPERATOR,
      DOWNSTREAM_LEADTIME_IN_HOUR,
      DOWNSTREAM_OPERATOR,
      (UPSTREAM_LEADTIME_IN_HOUR * UPSTREAM_OPERATOR + DOWNSTREAM_LEADTIME_IN_HOUR * DOWNSTREAM_OPERATOR) AS TOTAL_MH
    FROM MIGRATION.CONTROL_TOWER.CT_MANUF_E2E
    WHERE PLANT = 'J6'
    LIMIT 5
  `);
  console.log("\nJ6 E2E sample rows:");
  sample.forEach(r => console.log(" ", JSON.stringify(r)));

  // 3. Are upstream fields null or zero for J6?
  const nullcheck = await executeQuery<{ NULL_UP_LT: number; ZERO_UP_LT: number; NULL_DOWN_LT: number; ZERO_DOWN_LT: number }>(`
    SELECT
      countIf(UPSTREAM_LEADTIME_IN_HOUR IS NULL)   AS NULL_UP_LT,
      countIf(UPSTREAM_LEADTIME_IN_HOUR = 0)       AS ZERO_UP_LT,
      countIf(DOWNSTREAM_LEADTIME_IN_HOUR IS NULL) AS NULL_DOWN_LT,
      countIf(DOWNSTREAM_LEADTIME_IN_HOUR = 0)     AS ZERO_DOWN_LT
    FROM MIGRATION.CONTROL_TOWER.CT_MANUF_E2E
    WHERE PLANT = 'J6'
  `);
  console.log("\nJ6 null/zero check:", nullcheck[0]);

  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
