// Translates every query the app can send into ClickHouse SQL — no ClickHouse server needed.
// Run: npx tsx scripts/checks/check-clickhouse-sql.ts   (add --print to dump the translated SQL)
// Fails if any query still contains Snowflake-only syntax or has a bind mismatch.
process.env.DATA_SOURCE = "clickhouse";
process.env.CLICKHOUSE_URL ||= "https://example.clickhouse.cloud:8443";
process.env.CLICKHOUSE_USER ||= "check";
process.env.CLICKHOUSE_PASSWORD ||= "check";

const captured: { sql: string; params: Record<string, string> }[] = [];
globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  const params = Object.fromEntries(Array.from(url.searchParams).filter(([k]) => k.startsWith("param_")));
  captured.push({ sql: String(init?.body ?? ""), params });
  return new Response(JSON.stringify({ data: [] }), { status: 200 });
}) as typeof fetch;

(async () => {
  const q = await import("../../lib/queries");
  const periods = ["Today", "This Week", "Last Week", "This Month", "Last Month", "YTD", "30D", "90D", "6M", "Custom"];
  const failures: string[] = [];
  let calls = 0;
  for (const period of periods) {
    const f = { plant: "J1", startDate: "2026-01-01", endDate: "2026-09-30", period, leadTimeType: "Gross Time" };
    for (const [name, fn] of Object.entries(q)) {
      if (typeof fn !== "function") continue;
      const args: unknown[] = name === "getLeadTimeByPlant" ? [f, 13] : name === "getTrendKPIByPlant" ? [{ ...f, kpiType: "leadtime" }] : [f];
      try { calls++; await (fn as (...a: unknown[]) => Promise<unknown>)(...args); }
      catch (e) { failures.push(`${name} [${period}]: ${(e as Error).message}`); }
    }
    // Output cross-filter paths (fdim / fval → PO-level IN subquery)
    for (const sel of [{ dim: "brand", value: "WARDAH" }, { dim: "line", value: "(Not set)" }, { dim: "form", value: "EMULSI" }] as const) {
      const checks: [string, () => Promise<unknown>][] = [
        ["getOutputMix", () => q.getOutputMix(f, "variant", sel)],
        ["getOutputByLine", () => q.getOutputByLine(f, sel)],
        ["getTrendKPIByPlant output", () => q.getTrendKPIByPlant({ ...f, kpiType: "output", grain: "month", outputSel: sel })],
      ];
      for (const [name, run] of checks) {
        try { calls++; await run(); }
        catch (e) { failures.push(`${name} ${sel.dim} [${period}]: ${(e as Error).message}`); }
      }
    }
    // Yield page: both stages, the filter card and every cross-filter pick (lib/queries/yield.ts)
    for (const stage of ["upstream", "downstream"] as const) {
      const dims = {
        orderType: "Regular Order PTI Jatake", source: "SAP Consumption", mrp: "Kahf", packingType: "DIRECT",
        line: stage === "upstream" ? "up:PSM20" : "dn:PCP03",
      };
      const picks = [
        null,
        { dim: "period", value: "2026-03-01", label: "", start: "2026-03-01", end: "2026-03-31" },
        { dim: "bucket", value: "0-5", label: "" }, { dim: "source", value: "Delivered", label: "" },
        { dim: "check", value: "fallback", label: "" }, { dim: "check", value: "high", label: "" },
        { dim: "check", value: "nocons", label: "" }, { dim: "check", value: "negpack", label: "" },
        { dim: "check", value: "nonetto", label: "" },
        { dim: "plant", value: "J2", label: "" }, { dim: "flow", value: "REFILL", label: "" },
        { dim: "reason", value: "loadUnload", label: "" },
      ] as const;
      const checks: [string, () => Promise<unknown>][] = [
        [`getYieldTotals ${stage}`, () => q.getYieldTotals(f, stage, dims)],
        ...(["day", "week", "month", "quarter", "year"] as const).flatMap((g): [string, () => Promise<unknown>][] => [
          [`getYieldUpstream ${g}`, () => q.getYieldUpstream(f, dims, g)],
          [`getYieldDownstream ${g}`, () => q.getYieldDownstream(f, dims, g)],
        ]),
        ...picks.map((p): [string, () => Promise<unknown>] => [`getYieldOrders ${stage} ${p?.dim ?? "-"}`, () => q.getYieldOrders(f, stage, dims, p)]),
        [`getYieldOrders ${stage} search+sort`, () => q.getYieldOrders(f, stage, dims, null, { q: "kahf", sort: "rate", dir: "asc", page: 2 })],
      ];
      for (const [name, run] of checks) {
        try { calls++; await run(); }
        catch (e) { failures.push(`${name} [${period}]: ${(e as Error).message}`); }
      }
    }
    for (const kpiType of ["leadtime", "upstream", "downstream", "e2e", "output", "oee", "rft", "bulkloss"])
      for (const grain of ["week", "month"] as const) {
        try { calls++; await q.getTrendKPIByPlant({ ...f, kpiType, grain }); }
        catch (e) { failures.push(`getTrendKPIByPlant ${kpiType}/${grain} [${period}]: ${(e as Error).message}`); }
      }
  }
  // A subquery on either side of a JOIN needs an alias in ClickHouse (Code 206 ALIAS_REQUIRED). Snowflake and
  // some ClickHouse builds accept it without one, so a live run can pass while the cluster fails.
  const NOT_ALIAS = /^(WHERE|LEFT|RIGHT|INNER|FULL|CROSS|JOIN|ON|USING|GROUP|ORDER|UNION|LIMIT|HAVING|QUALIFY|SETTINGS|FORMAT)$/i;
  for (const sql of new Set(captured.map((c) => c.sql))) {
    for (let i = 0; i < sql.length; i++) {
      if (sql[i] !== "(" || !/\b(FROM|JOIN)\s*$/i.test(sql.slice(Math.max(0, i - 12), i)) || !/^\s*(SELECT|WITH)\b/i.test(sql.slice(i + 1, i + 12))) continue;
      let depth = 0, j = i;
      for (; j < sql.length; j++) { if (sql[j] === "(") depth++; else if (sql[j] === ")" && --depth === 0) break; }
      const after = sql.slice(j + 1).match(/^\s*(?:AS\s+)?([A-Za-z_][A-Za-z0-9_]*)?/)?.[1] ?? "";
      const joined = /\bJOIN\s*$/i.test(sql.slice(Math.max(0, i - 12), i)) || /^(LEFT|RIGHT|INNER|FULL|CROSS|JOIN)$/i.test(after);
      if (joined && (!after || NOT_ALIAS.test(after)))
        failures.push(`joined subquery without alias: …${sql.slice(Math.max(0, i - 40), i + 60).replace(/\s+/g, " ")}…`);
    }
  }
  const unique = new Set(captured.map((c) => c.sql)).size;
  console.log(`calls: ${calls} · queries translated: ${captured.length} (${unique} distinct) · failures: ${failures.length}`);
  failures.slice(0, 20).forEach((f) => console.log("  ✗ " + f));
  if (process.argv.includes("--print")) for (const s of Array.from(new Set(captured.map((c) => c.sql)))) console.log("\n----\n" + s.trim());
  process.exit(failures.length ? 1 : 0);
})();
