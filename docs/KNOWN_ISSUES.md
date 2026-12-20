# Known Issues — Control Tower Manufacturing

---

## Filter contract gaps (audit 2026-11-02)

All gaps from the 2026-11-02 audit are fixed (CLAUDE.md → Filter contract). By design, not a gap:

- **At-Risk POs** (Overview alert bar) is live status — POs released in the last 60 days and not yet at NDC — so it follows the plant only; the panel says "open today" and the ⓘ explains it.
- **Bulk Loss** ignores the plant filter (no plant per batch in its calculation yet).
- **Output plant comes from the form** (no PLANT column in the datamarts; user decision 2026-11-02): `OUTPUT_FORM_PLANT` maps LIQUID → J2, SEMISOLID → J4, POWDER → J1, J6 → J6. ~1% of SEMISOLID FG pcs are actually made outside J4; a new form shows as "(Not set)" until it is added to the map.
- **Output filter card: Activity and Line category are FG only, via the PO** (2026-12-18): the Output datamarts have no activity or line category, so an FG row is kept when its PO (`SNFG_NAME`) has a lead time row with that value. Bulk has no such link (and no SKU group): those fields are locked on Bulk.
- **Output ignores the 07:00 production-day cutoff**: `CORRECTION_DATE` is a DATE without time, so Output days are the datamart's own. Every other date filter uses the production day (`lib/kpi/productionDay.ts`).
- **Output page KPI cards**: the cards of the metric not shown (Bulk cards while on FG, and the reverse) follow only Variant · Brand · Material form of the filter card — the fields both datamarts share; the click filter ("pick") never reaches the 4 cards (they stay on the header + filter card, `docs/FEATURES.md`).
- **Lead Time Activity filter**: selects whole POs that pass through the picked activities (`ltWhere`) in every visual; the sunburst and Pareto additionally show only those activities (any number since 2026-12-18). Box plot, plant table and PO table show the whole PO.
- **OEE for a plant without AUK IoT machines** (only J1 / J2 / J4 have a `FACTORY_ID`): returns no data (`AND 1 = 0`) instead of the network value under that plant's name (2026-12-18).
- **Yield Overview** offers only Line · Order type · Consumption source; SKU group, Packing type and the FG product fields set on a stage tab stay saved for that tab but do not filter Overview (2026-12-18).

Audit 2026-12-18 (all four pages) — fixed: Output cards / plant bar / Bulk trend / PO table ignored the filter card (`JSON.parse(dimsKey)` instead of `dimsFromKey`); Lead Time Ranking tab ignored Days / Hours; Tactical Lead Time card + donuts ignored the plant-row click; OEE showed the network for unmapped plants; a preset (YTD…) restored from `ct-filters` kept the old end date; stale-response guards on 7 self-fetching charts; Downstream Yield clicks keep DIRECT / REFILL. Still open (not filter wiring): Yield Downstream row-3 cards have no prior-period comparison; Yield order list columns stay in kg in Tonnes / IDR mode; Lead Time per Line bubble draws the gross 13-day target on Nett; Pareto "Standard" markers match only some bars; PO list rounds days before the bin test; Overview Metric Trend Lead Time is gross · days regardless of the card toggles.

- POs without a Weighing row (~6% YTD) start nett at their first activity that is neither PO nor WIP (usually Mixing).
- Data to check with the data team: PO 210000004965 has 83.89 d of overlapping RECEIVE NDC rows (its nett is 83 d); PO 210000074037 has a negative NET_LEADTIME (no longer used for nett).

## Critical

### Next.js 14 Is Out Of Security Support

**Status: Resolved (2026-10-23)** — upgraded to Next.js 15.5.28 (React stays 18.3.1).

Next 15 allows React `^18.2.0 || ^19`; the App Router runs on the React build bundled with Next, so no app code changed. Only config change: `experimental.serverComponentsExternalPackages` → `serverExternalPackages`. No `cookies()` / `headers()` / dynamic `params` in the app, so the async request API change does not apply. Verified: build, every page with 0 console / API errors, middleware auth (incl. the `x-middleware-subrequest` bypass), Docker image. Image Optimization stays off (`images.unoptimized`).

Remaining `npm audit` items: `postcss` 8.4.31 bundled inside Next (CSS build-time), `glob` (CLI only), and the `snowflake-sdk` chain (gone when Snowflake is removed, `k8s/README.md`). React 19 is a separate, optional upgrade.

---

### Lead Time Page: Static Mock Data

**Status: Partially resolved (2026-09-25)**
**Severity: High**
**Area: `/lead-time` page, `components/lead-time/LeadTimeMonitor.tsx`**

**Description:** The Lead Time page (`app/lead-time/page.tsx`) and Lead Time monitor (`components/lead-time/LeadTimeMonitor.tsx`) use hardcoded static data. No Snowflake connection.

**Expected:** Stage breakdown, VA/NNVA/UNVA analysis, Top SKU table, and all charts should pull from `CT_MANUF_LEADTIME`.

**Actual:** Data is hardcoded in `STAGE_GROUP_DATA`, `ACTIVITY_DATA`, `TOP_SKUS` constants in each file.

**Progress:** Strategic KPI cards (Lead Time, Value-Added, NNVA, Waste, Potential Saving) now read from Snowflake via `/api/dashboard/kpi`.

**Workaround:** None for the remaining sections — still mock.

**What needs doing:** Wire `/api/dashboard/kpi` or a new `/api/lead-time/kpi` endpoint with a Lead Time position breakdown query (similar to Gross Lead Time in `lib/queries/`), then replace the hardcoded constants with fetched data.

---

### Lead Time Measured From PO Created, Target Is From PO Released

**Description:** Gross lead time is Created → NDC, but the 13-day target is defined on Released → NDC. With the working
hypothesis, Sep 2026 = 16.95 d gross of which 8.98 d is Created → Released; POs above 13 d = 53.4% on the Created basis vs
13.5% on the Released basis. Lead time KPI, on-time %, AI narrative ("PO stage is the bottleneck") and the planned Risk Score
label all depend on this.
**Status:** Framework ready (`lib/lead-time/leadTimeDefinition.ts`, `getLeadTimePhases`); waiting for the PO Released identifier to be
confirmed. See `docs/BUSINESS_LOGIC.md` → Lead Time basis.

---

## Documentation Conflicts

### PRODUCT.md Describes Removed Dashboard Features

**Status: Open (documentation drift)**
**Severity: Low**
**Area: `PRODUCT.md`**

**Description:** `PRODUCT.md` was written by the Impeccable skill and still references features that were removed from `/dashboard`:
- "Monitor Mode: Fullscreen display, auto-rotating sections (OKPIs → Equipment → Trends)"
- "TV Mode: Auto-cycles every 20 seconds"
- "Dashboard always shows Strategic layout" conflicts with its own description of a Strategic/Tactical toggle

**Resolution:** `PRODUCT.md` is an Impeccable skill artifact and should not be manually edited. Treat `docs/FEATURES.md` as the authoritative feature inventory.

---

### PRODUCT.md Lists Outdated AI Models

**Status: Open (documentation drift)**
**Severity: Low**
**Area: `PRODUCT.md`**

**Description:** `PRODUCT.md` states AI Summary is "powered by Groq (primary: `openai/gpt-4o` via Groq, fallback: `compound-beta` → `qwen/qwen3-8b`)". The current model registry in `lib/ai/ai-models.ts` is:
- `openai/gpt-oss-120b` (primary/complex)
- `qwen/qwen3.6-27b` (default chat)
- `qwen/qwen3.8-27b` (mid-tier)
- `groq/compound` (long sessions)

**Resolution:** See `docs/ARCHITECTURE.md` for current model list. `lib/ai/ai-models.ts` is the authoritative source.

---

### DESIGN.md Equipment Section Describes Obsolete Layout

**Status: Open (documentation drift)**
**Severity: Low**
**Area: `DESIGN.md` → Views section**

**Description:** `DESIGN.md` still describes:
- Strategic: Equipment & People = 2-col grid (OPE, Productivity)
- Tactical: Equipment & People = 3-col grid (OEE, OPE, Productivity)

**Current reality:** Dashboard always shows 3-col Equipment (OEE + OPE + Productivity). There is no Tactical view on `/dashboard`. The Strategic/Tactical distinction in `DESIGN.md` refers to a toggle that was removed.

**Resolution:** `DESIGN.md` is an Impeccable skill artifact. Treat `docs/UI_UX.md` and the actual `app/dashboard/page.tsx` as authoritative for the current layout.

---

## Technical Limitations

### Lead Time PO list payload near the data-cache limit

**Description:** `/api/lead-time/po-list` returns every PO of the period (≈20k for 12 months, ≈1.6 MB compact JSON). The Next data cache (`unstable_cache`) refuses entries over 2 MB, so a much longer custom range is not cached (each request re-runs the ~2.5 s query) and the browser downloads more. Fix if it bites: server-side paging by bin, or a shorter default range.


### Cross-plant POs attributed to their last plant

**Status: Resolved 2026-10-13 · Area: every lead time query, plant filter**

About 145 POs have `CT_MANUF_LEADTIME` rows in two or three plants (bulk in one plant, packing in another). Rule decided by the user: a PO belongs to its **last plant** — the plant of the row with the highest `ACTIVITY_SEQUENCE` (latest stop on ties), i.e. where it reached RECEIVE NDC. All lead time SQL reads `LT_TABLE` (`lib/queries/`, also used by `/api/chat` and `/api/risk-score`), which replaces `PLANT` with that owner plant via `FIRST_VALUE … OVER (PARTITION BY PROCESS_ORDER_FG …)`, so plant rows add up to the network and the plant filter keeps whole POs (YTD: Σ plant POs = network = 20,385; J4 17.72 d on card, histogram and table alike).

### Scheduled Teams sends run once a day on Vercel Hobby

**Status: Open (hosting limit) · Area: `/api/cron/notifications`, `vercel.json`**

Hobby allows one cron run per day, so the runner is called at 07:00 WIB (Vercel may fire it any time in that hour). Summaries and digests set to another time go out at the next 07:00 run; "As they happen" alerts are checked then and whenever someone opens the dashboard. Resolves on the internal Kubernetes cluster (CronJob every 15 min, `NOTIF_RUNNER=frequent`). Settings shows this in its note.

### Teams settings need a persistent store on Vercel

**Status: Resolved on Vercel once the Blob store is connected (2026-10-06) · Area: `lib/notifications/store.ts`**

Without `BLOB_STORE_ID` (or `BLOB_READ_WRITE_TOKEN`) the store is a JSON file, which Vercel does not keep. Settings shows a warning; dashboard alerts still work with the recipients cached in the browser, scheduled sends do not.

### E2E Productivity formula not aligned with Mixing / Filpac

**Status: Resolved 2026-11-10 · Area: `E2E_ROW_SQL` in `lib/queries/`**

E2E is recomputed from the `CT_MANUF_E2E` columns (`QTY_KEMAS` ÷ upstream + downstream manhour, average per row) and every E2E figure — card, sparkline, Metric Trend, AI plant drivers, chat — uses the same SQL. By choice it stays a per-row average, not Σ / Σ like Mixing and Filpac (`docs/BUSINESS_LOGIC.md` → Productivity).

### E2E Productivity Has No Prior-Period Trend for YTD

**Status: Open (data limitation)**
**Area: Overview E2E Productivity card, `getE2EProductivity()`**

`CT_MANUF_E2E` only contains 2026 data. For YTD the prior period falls in 2025, which is empty, so `delta()` returns `null`: the card shows the value with trend `—` and status **"No Prior Data"** (`RegularKPICard` distinguishes this from "No Data"). Resolves once the table has a full prior window (or for shorter periods like 30D/90D inside 2026).

### Azure AD Plant-Level Access Control Not Implemented

**Status: Open (planned)**
**Severity: Medium**
**Area: Authentication, API routes**

**Description:** All authenticated users can query any plant. `docs/SECURITY.md §2` describes a future `allowedPlants` mechanism based on Azure AD group membership, but it has not been implemented.

**Expected:** Users in AD group `CT-PLANT-A` should only see data for Plant A.

**Actual:** Any authenticated user can pass any plant name in the filter.

**Workaround:** Only trusted Paracorp staff have Azure AD accounts.

---

### KPI Cache Not Shared Across Vercel Edge Nodes

**Status: Open (known limitation)**
**Severity: Low**
**Area: `/api/dashboard/kpi`, `/api/dashboard/trends`**

**Description:** `unstable_cache` stores data in-memory per server instance. On Vercel with multiple edge nodes, each node maintains its own cache. Two users on different nodes may get responses from different cache generations, causing minor data inconsistency within the 1-hour window.

**Workaround:** None without adding a Redis adapter for shared cache. Acceptable for this use case given the 1-hour cache TTL.

---

### Lato Font Has No Weight 500 or 600

**Status: Known constraint**
**Severity: Low**
**Area: Typography system-wide**

**Description:** Lato only provides weights 400 and 700. Tailwind classes `font-medium` (500) and `font-semibold` (600) will silently fall back to 400 or 700 depending on browser rendering. This may cause text to appear lighter than intended in some contexts.

**Resolution:** Always use `font-normal` (400) or `font-bold` (700) in this codebase. Never use `font-medium` or `font-semibold` on text meant to use Lato.

---

### Lead Time Monitor Uses Different Card Style Than Dashboard

**Status: Known (intentional difference)**
**Severity: Low**
**Area: `components/monitor/StrategicMonitor.tsx`, `components/lead-time/LeadTimeMonitor.tsx`**

**Description:** Monitor components use `rounded-xl border-slate-200` while dashboard KPI cards use `rounded-lg border-[#EBEBEB]`. This is because monitor components were built with a slightly different styling to suit the denser, fullscreen monitor context.

**Resolution:** This is intentional — monitor is a different visual context than the dashboard. Not a bug.

---

## Yield page (`/yield`, 2026-12-09)

**Status: Open** · **Area:** `lib/queries/yield.ts`, `components/yield/`

- **ClickHouse only.** `DETAIL_UPSTREAM_BULK_LOSS` / `DETAIL_DOWNSTREAM_BULK_LOSS` exist in ClickHouse `datamart__manufacture`; they are not known in Snowflake. On Vercel production (`DATA_SOURCE=snowflake`) the Yield APIs fail and the page shows a "could not be loaded" banner. Works on Kubernetes staging (ClickHouse).
- **Upstream J1 / J4 input looks too small** (YTD: J1 530 t, J4 361 t vs J2 21,257 t, with similar order counts); upstream has no J6. Shown as the datamart gives it — to check with the data owner (unit or consumption mapping?) before plants are compared.
- **Downstream J6**: 49 orders at ~34% loss rate — small sample, check before reading it as a trend.
- **Two bulk loss numbers.** The Overview Yield Loss card, the Tactical Yield section and the Yield page use the per-order datamart (2c, since 2026-12-09); the Overview Metric Trend "Yield Loss" and the bulk loss alerts still use `PRODUCTION_OUTPUT_OLAH_SAP` (theoretical − realization, 2b), so the card and the trend / alerts can disagree. The card's sparkline therefore does not open the Metric Trend. Moving the trend and alerts to 2c is not decided.
- **Cross-filter narrows the order list only.** A chart click filters the order list of the tab; the other charts stay unfiltered (clicked item highlighted). The Overview tab has no click filter; its check cards open the PO list drawer.
- **AI Summary / AI Risks & Recommendations** of the reference design are not built yet (next phase; needs a number guard like the Lead Time note and an update of the AI scope rule).
- **Bulk sisa status** shows reused / pending / rejected only: the datamart does not split reused into finished / waiting QC / in production (the reference shows five statuses).
- **ClickHouse connection drops.** Locally over VPN some queries fail with `ECONNRESET` / `UND_ERR_SOCKET` (network, not SQL). `lib/warehouse/clickhouse.ts` now retries a dropped connection up to 2 times (300 / 600 ms apart); HTTP errors, query errors and the 60 s timeout are not retried. If the network stays down, a page section still shows the error banner until refresh. Applies to every page.
- **Prior period** is empty for YTD 2026 (data starts 2026-01-05) — cards say "No data" / "No Prior Data".
- Upstream / downstream are not reconciled per batch: Total bulk loss adds the two stages.

---

## `/output` not in the middleware page guard

**Status: Open** · **Severity: Low** — `middleware.ts` protects `/dashboard`, `/lead-time`, `/monitor`, `/yield` but not `/output`. The page itself redirects to /login and every Output API checks the session, so no data leaks; add `/output` to the list for consistency.

---

## Placeholder Pages With Dead Nav Links

**Status: Open (planned)**
**Severity: Low**
**Area: Sidebar navigation**

**Description:** Sidebar nav contains links to `/dashboard/output`, `/dashboard/productivity`, `/dashboard/oee`, `/dashboard/energy`. None of these pages exist. Clicking them results in a Next.js 404.

**Resolution:** Pages need to be built. KPI data for most of these is available from existing Snowflake queries.
