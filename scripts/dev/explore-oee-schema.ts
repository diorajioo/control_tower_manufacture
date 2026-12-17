import { executeSnowflakeQuery } from "@/lib/db";

async function main() {
  // Get column names
  const cols = await executeSnowflakeQuery<{ COLUMN_NAME: string; DATA_TYPE: string }>(`
    SELECT COLUMN_NAME, DATA_TYPE
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = 'SMART_MANUFACTURE'
      AND TABLE_NAME = 'DETAIL_OEE_15_MINUTES'
    ORDER BY ORDINAL_POSITION
  `);
  console.log("=== COLUMNS ===");
  cols.forEach(c => console.log(`  ${c.COLUMN_NAME}: ${c.DATA_TYPE}`));

  // Check other tables in SMART_MANUFACTURE schema
  const tables = await executeSnowflakeQuery<{ TABLE_NAME: string; ROW_COUNT: number }>(`
    SELECT TABLE_NAME, ROW_COUNT
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = 'SMART_MANUFACTURE'
    ORDER BY TABLE_NAME
  `);
  console.log("\n=== TABLES IN SMART_MANUFACTURE ===");
  tables.forEach(t => console.log(`  ${t.TABLE_NAME}: ${t.ROW_COUNT} rows`));
}

main().catch(console.error);
