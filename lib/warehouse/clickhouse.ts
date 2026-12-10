// ClickHouse Cloud executor — same contract as lib/warehouse/snowflake.ts executeQuery (rows as objects, UPPERCASE
// aliases preserved). Uses the ClickHouse HTTP interface via fetch, so no extra dependency is needed.
// Queries arrive in Snowflake syntax and are translated by lib/warehouse/clickhouseDialect.ts.
//
// Env (server-only): CLICKHOUSE_URL (https://<host>:8443), CLICKHOUSE_USER, CLICKHOUSE_PASSWORD,
// CLICKHOUSE_DB_CONTROL_TOWER, CLICKHOUSE_DB_DATAMART (databases that hold the same table names as Snowflake).

import { snowflakeToClickHouse, bindParams, assertNoSnowflakeLeft } from "@/lib/warehouse/clickhouseDialect";

const TIMEOUT_MS = 60_000;
/** Extra attempts after a dropped connection (reset / closed socket). Queries are readonly, so a retry is safe. */
const NETWORK_RETRIES = 2;
const TRANSIENT_CODES = new Set([
  "ECONNRESET", "UND_ERR_SOCKET", "ECONNREFUSED", "EPIPE", "ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT", "EAI_AGAIN",
]);

/** True for a dropped / refused connection — not for an HTTP error, a query error or our own 60 s timeout. */
function isTransientNetworkError(err: unknown): boolean {
  if (!(err instanceof TypeError)) return false; // undici reports network failures as TypeError("fetch failed")
  const code = (err.cause as { code?: string } | undefined)?.code;
  return !!code && TRANSIENT_CODES.has(code);
}

export function isClickHouseConfigured(): boolean {
  return !!(process.env.CLICKHOUSE_URL && process.env.CLICKHOUSE_USER && process.env.CLICKHOUSE_PASSWORD);
}

/** Translated SQL + params for a Snowflake-syntax query (exported for tests / the parity script). */
export function toClickHouseQuery(sql: string, binds: unknown[] = []) {
  const translated = snowflakeToClickHouse(sql);
  assertNoSnowflakeLeft(translated);
  return bindParams(translated, binds);
}

export async function executeClickHouse<T = Record<string, unknown>>(sql: string, binds: unknown[] = []): Promise<T[]> {
  if (!isClickHouseConfigured()) throw new Error("ClickHouse is not configured (CLICKHOUSE_URL / USER / PASSWORD)");
  const { sql: chSql, params } = toClickHouseQuery(sql, binds);

  const url = new URL(process.env.CLICKHOUSE_URL!);
  url.searchParams.set("default_format", "JSON");
  // 64-bit integers (COUNT, SUM of ints) as JSON numbers, like Snowflake rows — not strings
  url.searchParams.set("output_format_json_quote_64bit_integers", "0");
  url.searchParams.set("readonly", "1");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(`param_${k}`, String(v ?? ""));

  const auth = Buffer.from(`${process.env.CLICKHOUSE_USER}:${process.env.CLICKHOUSE_PASSWORD}`).toString("base64");
  const send = () => fetch(url, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "text/plain; charset=utf-8" },
    body: chSql,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  let res: Response;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await send();
      break;
    } catch (err) {
      if (attempt >= NETWORK_RETRIES || !isTransientNetworkError(err)) throw err;
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 500);
    throw new Error(`ClickHouse query failed (${res.status}): ${detail}`);
  }
  const json = (await res.json()) as { data?: Record<string, unknown>[] };
  // ClickHouse column names are lowercase; uppercase them to match Snowflake-style TypeScript typings.
  return (json.data ?? []).map((row) =>
    Object.fromEntries(Object.entries(row).map(([k, v]) => [k.toUpperCase(), v]))
  ) as T[];
}
