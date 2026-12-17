/**
 * Explore join keys between the downtime/rest table and CT_MANUF_LEADTIME.
 * Run: npx tsx scripts/dev/explore-downtime-join.ts
 */
import { readFileSync } from "fs";
const env = readFileSync(".env.local", "utf-8");
for (const l of env.split("\n")) {
  const eq = l.indexOf("=");
  if (eq > 0 && !l.trim().startsWith("#")) {
    const k = l.slice(0, eq).trim();
    const v = l.slice(eq + 1).trim().replace(/^"|"$/g, "");
    if (!process.env[k]) process.env[k] = v;
  }
}

const CLICKHOUSE_URL  = process.env.CLICKHOUSE_URL!;
const CLICKHOUSE_USER = process.env.CLICKHOUSE_USER!;
const CLICKHOUSE_PASS = process.env.CLICKHOUSE_PASSWORD!;

async function ch<T = Record<string, unknown>>(sql: string): Promise<T[]> {
  const url = new URL(CLICKHOUSE_URL);
  url.searchParams.set("default_format", "JSON");
  url.searchParams.set("output_format_json_quote_64bit_integers", "0");
  const auth = Buffer.from(`${CLICKHOUSE_USER}:${CLICKHOUSE_PASS}`).toString("base64");
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "text/plain; charset=utf-8" },
    body: sql,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 400)}`);
  const json = await res.json() as { data?: T[] };
  return json.data ?? [];
}

async function describeTable(db: string, table: string) {
  console.log(`\n── DESCRIBE ${db}.${table} ─────────────────────`);
  try {
    const rows = await ch<{ name: string; type: string }>(`DESCRIBE TABLE \`${db}\`.\`${table}\``);
    for (const r of rows) console.log(`  ${r.name.padEnd(40)} ${r.type}`);
  } catch (e) {
    console.log(`  ERROR: ${(e as Error).message.slice(0, 200)}`);
  }
}

async function sample(db: string, table: string, limit = 2) {
  console.log(`\n── SAMPLE ${db}.${table} (${limit} rows) ─────────────────────`);
  try {
    const rows = await ch(`SELECT * FROM \`${db}\`.\`${table}\` LIMIT ${limit}`);
    for (const r of rows) console.log("  " + JSON.stringify(r).slice(0, 300));
  } catch (e) {
    console.log(`  ERROR: ${(e as Error).message.slice(0, 200)}`);
  }
}

async function showTables(db: string) {
  console.log(`\n── SHOW TABLES IN ${db} ─────────────────────`);
  try {
    const rows = await ch<{ name: string }>(`SHOW TABLES FROM \`${db}\``);
    for (const r of rows) console.log(`  ${r.name}`);
  } catch (e) {
    console.log(`  ERROR: ${(e as Error).message.slice(0, 200)}`);
  }
}

async function findSnfgColumn(db: string, table: string, snfgId: number) {
  console.log(`\n── SEARCH snfg_id=${snfgId} in ${db}.${table} ─────────────────────`);
  // First describe to see columns that might hold the ID
  try {
    const cols = await ch<{ name: string; type: string }>(`DESCRIBE TABLE \`${db}\`.\`${table}\``);
    const idCols = cols.filter(c =>
      /id|no|number|order|batch|snfg|mo_id|fro|flow/i.test(c.name)
    );
    console.log(`  Candidate columns: ${idCols.map(c => c.name).join(", ")}`);
    for (const col of idCols) {
      try {
        const rows = await ch(`SELECT \`${col.name}\` FROM \`${db}\`.\`${table}\` WHERE \`${col.name}\` = ${snfgId} LIMIT 3`);
        if (rows.length > 0) {
          console.log(`  ✓ MATCH on column "${col.name}": ${JSON.stringify(rows[0])}`);
        }
      } catch { /* column type may not support = comparison */ }
    }
  } catch (e) {
    console.log(`  ERROR: ${(e as Error).message.slice(0, 200)}`);
  }
}

(async () => {
  // 1. Schema of the main lead time tables
  await describeTable("migration__control_tower", "ct_manuf_leadtime");
  await describeTable("migration__control_tower", "ct_manuf_kemas");
  await describeTable("migration__control_tower", "ct_manuf_olah");

  // 2. See if any other databases are accessible that might hold the downtime table
  console.log("\n── SHOW DATABASES ─────────────────────");
  try {
    const dbs = await ch<{ name: string }>("SHOW DATABASES");
    for (const d of dbs) console.log(`  ${d.name}`);
  } catch (e) {
    console.log(`  ERROR: ${(e as Error).message.slice(0, 200)}`);
  }

  // 3. Look for downtime/FRO table in migration__control_tower
  await showTables("migration__control_tower");

  // 4. Search for SNFG ID 528729 and MO ID 964249 (from the sample CSV) in kemas + leadtime
  await findSnfgColumn("migration__control_tower", "ct_manuf_kemas",    528729);
  await findSnfgColumn("migration__control_tower", "ct_manuf_leadtime", 528729);
  await findSnfgColumn("migration__control_tower", "ct_manuf_olah",     964249);

  // 5. Sample to see actual ID column values
  console.log("\n── SAMPLE ct_manuf_kemas (key columns only) ─────────────────────");
  try {
    const rows = await ch(`
      SELECT * FROM migration__control_tower.ct_manuf_kemas LIMIT 1
    `);
    if (rows[0]) {
      const keys = Object.keys(rows[0]).filter(k => /id|no|order|batch|snfg|fro|flow/i.test(k));
      console.log(`  ID-like columns: ${keys.join(", ")}`);
      console.log(`  First row (ID cols): ${JSON.stringify(Object.fromEntries(keys.map(k => [k, (rows[0] as Record<string,unknown>)[k]])))}`);
    }
  } catch (e) {
    console.log(`  ERROR: ${(e as Error).message.slice(0, 200)}`);
  }

  console.log("\n── SAMPLE ct_manuf_leadtime (key columns only) ─────────────────────");
  try {
    const rows = await ch(`
      SELECT * FROM migration__control_tower.ct_manuf_leadtime LIMIT 1
    `);
    if (rows[0]) {
      const keys = Object.keys(rows[0]).filter(k => /id|no|order|batch|snfg|fro|flow/i.test(k));
      console.log(`  ID-like columns: ${keys.join(", ")}`);
      console.log(`  First row (ID cols): ${JSON.stringify(Object.fromEntries(keys.map(k => [k, (rows[0] as Record<string,unknown>)[k]])))}`);
    }
  } catch (e) {
    console.log(`  ERROR: ${(e as Error).message.slice(0, 200)}`);
  }

})().catch(console.error);
