// Lookups: plant list and the last ETL load.
import { executeQuery } from "@/lib/db";
import { LT_TABLE } from "./shared";

export async function getPlantList() {
  const rows = await executeQuery<{ PLANT: string }>(`
    SELECT DISTINCT PLANT
    FROM MIGRATION.CONTROL_TOWER.CT_MANUF_TRENDS
    WHERE PLANT IS NOT NULL
    ORDER BY PLANT
  `);
  return rows.map((r) => r.PLANT);
}

export async function getEtlTimestamp(): Promise<string | null> {
  const rows = await executeQuery<{ LAST_ETL: string | null }>(`
    SELECT MAX(LOAD_TIMESTAMP) AS LAST_ETL
    FROM ${LT_TABLE}
  `);
  return rows[0]?.LAST_ETL ?? null;
}
