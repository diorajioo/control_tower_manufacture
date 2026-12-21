import snowflake from "snowflake-sdk";
import { createPrivateKey } from "crypto";

// Tables this app is allowed to query. Adding a new table requires an
// explicit entry here — any query referencing an unlisted table throws.
const TABLE_ALLOWLIST = new Set([
  "MIGRATION.CONTROL_TOWER.CT_MANUF_LEADTIME",
  "MIGRATION.CONTROL_TOWER.CT_MANUF_KEMAS",
  "MIGRATION.CONTROL_TOWER.CT_MANUF_OLAH",
  "MIGRATION.CONTROL_TOWER.CT_MANUF_E2E",
  "MIGRATION.CONTROL_TOWER.CT_MANUF_TRENDS",
  "DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_OLAH_SAP",
  "DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_FG_SAP",
  // Yield page (bulk loss per order) — ClickHouse datamart__manufacture
  "DATAMART.MANUFACTURE.DETAIL_UPSTREAM_BULK_LOSS",
  "DATAMART.MANUFACTURE.DETAIL_DOWNSTREAM_BULK_LOSS",
  "MIGRATION.INFORMATION_SCHEMA.COLUMNS",
  // OEE (AUK IoT) — Snowflake-only by choice (user rule 2026-12-18), via executeSnowflakeQuery
  "DATAMART.SMART_MANUFACTURE.DETAIL_OEE_15_MINUTES",
  "DATAMART.SMART_MANUFACTURE.DETAIL_LOSS_ANATOMY",
]);

export function assertTablesAllowed(sql: string): void {
  const refs = sql.match(/\b([A-Z_]+\.[A-Z_]+\.[A-Z_]+)\b/gi) ?? [];
  for (const ref of refs) {
    if (!TABLE_ALLOWLIST.has(ref.toUpperCase())) {
      throw new Error(`Query references unauthorized table: ${ref}`);
    }
  }
}

// Sign-in: key-pair when SNOWFLAKE_PRIVATE_KEY is set (base64 of the .p8 file, or the PEM itself),
// else username + password. An encrypted key is opened with SNOWFLAKE_PRIVATE_KEY_PASSPHRASE.
function credentials(): { password: string } | { authenticator: "SNOWFLAKE_JWT"; privateKey: string } {
  const raw = process.env.SNOWFLAKE_PRIVATE_KEY?.trim();
  if (!raw) return { password: process.env.SNOWFLAKE_PASSWORD! };
  const pem = raw.includes("-----BEGIN") ? raw.replace(/\\n/g, "\n") : Buffer.from(raw, "base64").toString("utf8");
  const passphrase = process.env.SNOWFLAKE_PRIVATE_KEY_PASSPHRASE || undefined;
  let key;
  try { key = createPrivateKey({ key: pem, format: "pem", passphrase }); }
  catch {
    throw new Error(pem.includes("ENCRYPTED") && !passphrase
      ? "SNOWFLAKE_PRIVATE_KEY is encrypted: set SNOWFLAKE_PRIVATE_KEY_PASSPHRASE"
      : "SNOWFLAKE_PRIVATE_KEY could not be read: expected the .p8 file as base64 (or its PEM text), and the right passphrase if it is encrypted");
  }
  return { authenticator: "SNOWFLAKE_JWT", privateKey: key.export({ type: "pkcs8", format: "pem" }).toString() };
}

let connection: snowflake.Connection | null = null;
let connectingPromise: Promise<snowflake.Connection> | null = null;

export async function getConnection(): Promise<snowflake.Connection> {
  if (connection?.isUp()) return connection;

  // Prevent multiple simultaneous connect attempts
  if (connectingPromise) return connectingPromise;

  const auth = credentials(); // throws here on a bad key, before connectingPromise is set

  connectingPromise = new Promise<snowflake.Connection>((resolve, reject) => {
    const conn = snowflake.createConnection({
      account: process.env.SNOWFLAKE_ACCOUNT!,
      username: process.env.SNOWFLAKE_USERNAME!,
      ...auth,
      ...(process.env.SNOWFLAKE_ROLE ? { role: process.env.SNOWFLAKE_ROLE } : {}),
      warehouse: process.env.SNOWFLAKE_WAREHOUSE || "COMPUTE_WH",
      database: process.env.SNOWFLAKE_DATABASE || "MIGRATION",
      schema: process.env.SNOWFLAKE_SCHEMA || "CONTROL_TOWER",
    });

    conn.connect((err) => {
      connectingPromise = null;
      if (err) {
        reject(err);
      } else {
        connection = conn;
        resolve(conn);
      }
    });
  });

  return connectingPromise;
}

export async function executeQuery<T = Record<string, unknown>>(
  sql: string,
  binds: unknown[] = []
): Promise<T[]> {
  assertTablesAllowed(sql);
  const conn = await getConnection();

  return new Promise((resolve, reject) => {
    conn.execute({
      sqlText: sql,
      binds: binds as snowflake.Binds,
      complete: (err, _stmt, rows) => {
        if (err) {
          // Reset connection on error so next call reconnects fresh
          connection = null;
          reject(err);
        } else {
          resolve((rows as T[]) || []);
        }
      },
    });
  });
}
