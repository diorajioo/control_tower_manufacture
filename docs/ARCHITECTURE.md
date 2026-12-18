# Architecture — Control Tower Manufacturing

## Overview

Next.js 16 App Router serves as both the frontend (React Server/Client Components) and backend (API Routes). No separate backend process. Snowflake is the sole data warehouse.

```mermaid
flowchart LR
    Browser["Browser (React)"] --> APIRoutes["Next.js API Routes\n(server-side)"]
    APIRoutes --> Snowflake["Snowflake\nCloud DW"]
    APIRoutes --> Groq["Groq API\n(AI models)"]
    APIRoutes --> Teams["MS Teams\nGraph API"]
    APIRoutes --> Resend["Resend\n(email)"]
    Snowflake --> APIRoutes
```

## Tech Stack

| Layer | Technology | Version |
|---|---|---|
| Framework | Next.js (App Router) | 14 |
| Language | TypeScript | 5 |
| Styling | Tailwind CSS | 3 |
| Charts | Nivo (`@nivo/line`, `@nivo/bar`) | — |
| Animation | Framer Motion | — |
| Database | Snowflake (`snowflake-sdk`) | — |
| Auth | NextAuth.js + Azure AD provider | — |
| Icons | Lucide React | — |
| Date util | date-fns | — |
| AI (primary) | Groq SDK | — |
| AI (fallback) | Anthropic SDK | — |
| Notifications | MS Teams Graph API + Resend | — |

**Chart library is fixed — do not replace Nivo with Recharts or any other library.**

## Directory Structure

```
app/                                # Next.js routes (URLs) — pages + API, nothing else
├── layout.tsx · page.tsx · providers.tsx · globals.css · icon.tsx
├── login/ · dashboard/ (+ settings/) · lead-time/ · output/ · monitor/   # pages
├── healthz/route.ts                # GET /healthz (platform health check, no DB)
└── api/                            # route handlers, grouped by the URL they serve
    ├── dashboard/                  # kpi, trends, plants, etl, summary, output-*
    ├── lead-time/                  # analysis, charts, distribution, lines, note, options, po-list, scatter, stages, trend
    ├── output/po-list/ · risk-score/ · chat/ · ai-risks/
    ├── notifications/ · settings/ · cron/notifications/ · cache/revalidate/
    └── auth/[...nextauth]/         # NextAuth (callback /api/auth/callback/azure-ad)

components/                         # React components — one folder per METRIC, then shared folders (docs/OWNERSHIP.md)
│   # ── metric folders: everything that shows one metric, on every page (Overview, Tactical, own page, Monitor)
├── lead-time/                      # LeadTimeKPICard, LeadTimeCategoryCard, LeadTimeSection (Tactical), TacticalParetoChart,
│                                   #   LeadTimeMonitor, charts, tables, histogram, box plot, sunburst, filter card, gauge bar
├── output/                         # OutputKPICard, OutputSection (Tactical), OutputTrendChart, OutputCards, OutputPlantBar,
│                                   #   OutputParetoChart, OutputPoTable, TopLineByOutputTable, OutputMixRow,
│                                   #   useOutputStats, outputPick (cross-filter)
├── productivity/                   # ProductivitySection (Tactical)
├── oee/ · yield/                   # OEESection, YieldSection (Tactical placeholders)
│   # ── shared folders: change them with the other metric owners
├── tactical/                       # types (KPI, TacticalFilters, TacticalViewProps, Lead Time units) + TacticalCards
│                                   #   (TKpiCard, DonutCard, PieChart, SectionHeading, ChartPlaceholder, tones)
├── overview/                       # Overview page: AISummary, AIRisksPanel, AlertPanel, TrendChart, TacticalView (tabs only)
├── kpi-cards/                      # card system: RegularKPICard, LiteKPICard, KpiCardParts, KpiOneLiner, KpiHighlight
├── layout/                         # Header, Sidebar, SidebarToggle, SecurityOverlay, SkeletonCard
├── chat/                           # FloatingChat (every page)
├── monitor/                        # StrategicMonitor
├── charts/                         # StandardLine + LineDraw — the line chart standard
├── ui/                             # shared controls: ToggleSelect, FilterField, SegmentedToggle, Fade, tooltips, …
└── analytics/                      # AnalyticsBoot (OpenPanel)

lib/                                # server + shared logic, one folder per area
├── db.ts                           # executeQuery — the only entry to the warehouse (DATA_SOURCE)
├── basePath.ts                     # withBase(), auth cookie names (platform rule: every root-relative URL)
├── warehouse/                      # snowflake.ts, clickhouse.ts, clickhouseDialect.ts (Snowflake SQL → ClickHouse)
├── queries/                        # every SQL query; import from "@/lib/queries" (index.ts re-exports)
│   ├── leadTime.ts · leadTimePage.ts · output.ts · productivity.ts · quality.ts · trends.ts · meta.ts
│   └── shared.ts · outputRows.ts   # internal helpers (filters, LT_TABLE, plant/date/split rules, Output rows)
├── lead-time/                      # leadTimeDefinition (start/end/target), leadTimeFilters, leadTimeStages, leadTimeNote
├── output/                         # outputSel (Output cross-filter)
├── kpi/                            # kpiData (KPI snapshot + cache), alerts (thresholds), productionDay (07:00 WIB day)
├── ai/                             # ai-provider, ai-models, agent-router, aiComplete, aiScope, deepseek,
│                                   #   diagnostic-prompt, kpiNarrative
├── notifications/                  # Teams: run, schedule, store, settings, teamsCard (cards), graphTeams (Graph API), email
├── auth/                           # auth (NextAuth options), access (access list), serverAdmin, senderMarker
├── risk-score/                     # riskScore (model in models/risk-score/model.json)
├── analytics/events.ts             # OpenPanel events (apply-event-tracking skill — keep this path)
└── ui/                             # chartConfig, i18n, utils (client helpers)

scripts/                            # run with npx tsx <path>
├── checks/                         # check-clickhouse-sql (run after every query change), check-base-path, check-session
├── dev/                            # test-kpi, test-queries, test-alerts, compare-data-sources, compare-datasources,
│                                   #   validate-backtest-data
├── risk-score/                     # extract + train the risk model
└── presentation/                   # export-presentation(-id)
```

## API Routes

| Endpoint | Method | Auth | Cache | Purpose |
|---|---|---|---|---|
| `/api/dashboard/kpi` | GET | Required | 1h | KPI card values (all 7 KPIs in one call) |
| `/api/dashboard/trends` | GET | Required | 1h | Chart trend data per period; `grain=week\|month` |
| `/api/dashboard/etl` | GET | Required | 5 min | Header live indicator: last data load time (`getEtlTimestamp()` = MAX(LOAD_TIMESTAMP) of CT_MANUF_LEADTIME) as ISO `etlAt` |
| `/api/lead-time/lines` | GET | Required | 1h | Lead Time page Analysis tab: process time per line × SKU (`getLeadTimeByLineSku`): rows `[line, sku, poCount, Σ span days, Σ RELEASE_QTY]` + `skus` names; `lineActivity=mixing\|filpac` (not `activity` — that is the ACTIVITY dimension filter) + dimension filters. The browser aggregates per line for the bubble chart |
| `/api/lead-time/po-list` | GET | Required | 1h | Lead Time page Analysis tab: one row per PO under the distribution histogram (`getLeadTimePoList`, same population as `/api/lead-time/distribution`): gross, nett and the 6 process-group times for `metric=gross\|nett`. Compact payload (arrays + `skus` name map, ≈1.6 MB for 20k POs) to stay under the 2 MB data-cache entry limit. `basis=created\|released` + dimension filters |
| `/api/lead-time/analysis` | GET | Required | 1h | Lead Time page Analysis tab: gross + nett stats per PO (avg, median, P25, P75, max, vs prior period), weekly series, composition, time per activity (gross span / nett). `scope=created\|released` + dimension filters |
| `/api/lead-time/note` | POST | Required | 1h | AI draft of the Lead Time card note from the variables the page shows; null unless every number in it is one of them (`lib/lead-time/leadTimeNote.ts`) |
| `/api/lead-time/options` | GET | Required | 1h | Dropdown values for the Lead Time filters (period + plant) |
| `/api/lead-time/trend` | GET | Required | 1h | Lead Time Trend (total + per POSITION) at `grain=week\|month` — used when the chart is switched to Monthly |
| `/api/dashboard/output-mix` | GET | Required | — | Tactical Output: FG released per `dim=brand\|variant\|su_group` (treemap) + top 10 SKU by released qty (`getOutputMix()`) |
| `/api/dashboard/plants` | GET | Required | — | List of plant names for dropdown |
| `/api/yield/upstream` | GET | Required | 1h | Yield page Upstream tab + Overview: totals (incl. materials, delivered, ready for packing), samples, reasons, checks, trend per `grain=day|week|month|quarter|year`, 10-week spark, buckets, sources, plants (`getYieldUpstream`) + prior-period totals. `orderType`, `source`, `line` |
| `/api/yield/downstream` | GET | Required | 1h | Yield page Downstream tab + Overview: everything per packing type (DIRECT / REFILL) — reasons, bulk sisa, pcs, checks, trend per `grain`, spark, buckets, sources, plants (`getYieldDownstream`) + prior-period totals. `orderType`, `source`, `mrp`, `line`, `packingType` |
| `/api/yield/orders` | GET | Required | 1h (CSV uncached) | Yield page order list: 50 orders per `page`, search `q`, `sort` / `dir`, cross-filter `pdim / pval / pstart / pend` (`getYieldOrders`); `format=csv` = every matching order (max 50,000, uncached: above the 2 MB cache entry limit). `stage=upstream|downstream` |
| `/api/yield/options` | GET | Required | 1h | Yield filter card values: order types, consumption sources, MRP controllers, lines (`up:` / `dn:` prefixed), packing types |
| `/api/yield/breakdown` | GET | Required | 1h | Yield Loss Pareto (`kind=pareto`, `stage`, `group`, optional `flow`, `measure=kg|idr` = rank by loss weight or loss value) and Loss by product (`kind=product`, downstream); header filters + Yield filter card (`dimsKey`) |
| `/api/yield/insight` | POST | Required | 1h | Yield page AI Summary + AI Risks of a tab: body = `tab` + facts lines computed in code (+ refresh `nonce`); AI text only if every number is a fact, else `null` |
| `/api/dashboard/summary` | GET | Required | 5h | AI executive summary text |
| `/api/chat` | POST | Required | — | Streaming AI chat with tool use |
| `/api/notifications/teams` | POST | Required | — | Send Teams DM alert |
| `/api/settings/teams` | GET/POST | Required | — | Read/write Teams notification settings |
| `/api/cache/revalidate` | POST | Required | — | Invalidate KPI/trend cache |
| `/api/auth/teams/token` | GET | Required | — | Refresh Teams OAuth token |

All API routes call `getServerSession(authOptions)` as their first action. Unauthenticated requests return `401`.

## Data Flow

```
User opens /dashboard
    │
    ├── Header reads localStorage ct-filters (plant, period, dates, dataLevel)
    ├── fetchData() → GET /api/dashboard/kpi?plant=...&startDate=...&endDate=...&period=...
    │       │
    │       └── API route → Snowflake SDK → 7 parallel queries (or cached)
    │               └── JSON response → React state → KPI cards render
    │
    ├── TrendChart → GET /api/dashboard/trends (same filter params)
    ├── AISummary → GET /api/dashboard/summary (cached 5h, same filters)
    └── AlertPanel → computeAlerts() (client-side, from KPI response values)
```

## Authentication Flow

1. User visits `/` → middleware checks session → redirects to `/login` if unauthenticated.
2. Login page: Azure AD OAuth2 via NextAuth.js. User authenticates with corporate Microsoft account.
3. Session stored in an encrypted JWT cookie with identity only (no Microsoft tokens — they overflowed the ingress's response-header buffer); it lasts 7 days.
4. Settings → Teams → Connect sets a short-lived marker cookie and signs in again; the callback stores that sign-in's refresh token as the Teams sender, server-side (`lib/auth/auth.ts`).
5. Every API route verifies session before touching Snowflake.

## Monitor Mode Architecture

The `/monitor` route is a dedicated fullscreen page (not an in-place overlay on `/dashboard`).

**Navigation from dashboard:**
```
Dashboard "monitor" button → router.push('/monitor?page=strategic&plant=...&period=...&startDate=...&endDate=...&dataLevel=...')
Lead Time "monitor" button → router.push('/monitor?page=lead-time')
```

**At `/monitor`:**
- `requestFullscreen()` on mount
- `fullscreenchange` event: if user presses Escape → `router.back()`
- Exit button: `exitFullscreen()` then `router.push(currentPage.exitHref)`
- Bottom navigation bar: clock · filter context · page pills (Strategic / Lead Time) · exit
- `StrategicMonitor` self-fetches data from Snowflake using filters from URL params
- `LeadTimeMonitor` renders static mock data (no fetch)

## Caching Strategy

Two cached wrapper functions in `lib/kpi/kpiData.ts` (`getKpiSnapshot()`; the route only parses params):
- `fetchByPeriod`: keyed by `plant + preset period` — all requests for the same plant+period hit the same cache entry.
- `fetchByDates`: keyed by `plant + startDate + endDate` — custom date ranges.

Both use `unstable_cache` from Next.js with `revalidate: 3600` and tag `"kpi"`.

Cache is in-memory per server instance (not shared across Vercel edge nodes without a Redis adapter).

## AI Architecture

### Providers

Two AI providers are supported. Provider is determined per-model via `lib/ai/ai-models.ts → getProviderForModel()`.

| Provider | SDK | Base URL | Purpose |
|---|---|---|---|
| **DeepSeek** (primary) | `openai` SDK + custom `baseURL` | `https://api.deepseek.com/v1` | Primary for all AI features |
| **Groq** (fallback + additional) | `groq-sdk` | Groq default | Summary fallback, additional chat models |

DeepSeek uses the OpenAI-compatible API. The `openai` SDK is configured with `baseURL: "https://api.deepseek.com/v1"`.
Client factory: `lib/ai/ai-provider.ts → getClientForModel(modelId)`.

### AI Summary (`/api/dashboard/summary`)

Generates a 3-sentence executive summary of current KPI state. Cached 5 hours in the browser (`localStorage`) per filter set (plant + start/end date); changing plant or period generates a new one.

Inputs: Lead Time (gross/nett), Output (bulk + FG), E2E Productivity, and their MoM trends.

Output: the paragraph, then a `[[CARDS]]` line and one `leadtime: / output: / productivity:` one-liner each (≤ 14 words) that states a cause, not the card's own numbers — taken from the "Card causes" lines `cardCauses()` (`lib/ai/kpiNarrative.ts`) computes: largest stage and its share of gross lead time; the plant driving the Released FG / E2E change (`getPlantDrivers()`, `output.plantDrivers` / `productivity.plantDrivers` in `/api/dashboard/kpi`, All Plant only). `AISummary.tsx` shows only the paragraph and publishes the one-liners to the KPI cards through `components/kpi-cards/KpiOneLiner.tsx` (one call, one cache — `ai_summary_*_v6`).

**AI narrative (`lib/ai/kpiNarrative.ts`):** Summary, AI Risks and Chat get the same compact KPI context (`buildKpiContext`: lead time gross/nett + composition + top 3 stages, output FG/bulk, productivity E2E/upstream/downstream, all with trends) plus computed direction **Signals**, a KPI relationship map and narrative rules (cause → effect, only link KPIs whose directions fit, no assumed data). Summary = 3 sentences: what happened → why / link → so what + action. Chat gets the full `kpi` object from Overview and a `lead_time_by_stage` tool.

**AI scope (`lib/ai/aiScope.ts`):** every AI feature — Summary, AI Risks, Chat (tool `kpi_type` enums + system prompt) and alerts (incl. Teams DMs) — only covers metrics whose data is shown on a page: Lead Time, Output, Productivity. OEE / OPE, Pack Loss, Energy (`CT_MANUF_KEMAS` not ready) and Bulk Loss / RFT (no card) are excluded; widen the lists there when their cards go live.

**Summary model priority (fool-proof, fast, low token cost):**
1. `deepseek-chat` — DeepSeek V4, primary (fastest, lowest cost, `max_tokens: 600`)
2. `qwen/qwen3.6-27b` — Groq fallback (one reliable backup)

If DeepSeek is unavailable, the route automatically falls back to Groq. Both providers are tried in order; the first successful response wins.

### AI Analyst Chat (`/api/chat`)

Streaming chat with tool use. Two tools available:
- `get_kpi_data` — runs one of 10 KPI queries against Snowflake
- `get_weekly_trend` — runs one of 8 trend queries

System prompt is built dynamically by `lib/ai/diagnostic-prompt.ts`:
- Active filters (plant, period, dates)
- Live KPI snapshot (actual values + ⚠/✓ vs target flags)
- Active alerts

**Diagnostic framework** (5 steps):
1. OBSERVE — state actual values vs target, size of gap
2. HYPOTHESIZE — propose 1–2 most likely root causes
3. ASK ONE — ask exactly one question to validate hypothesis
4. NARROW — use user's answer to narrow down
5. RECOMMEND — give concrete recommendation only after hypothesis is validated

**Agent router** (`lib/ai/agent-router.ts`): classifies question complexity → selects model tier.
- Simple/moderate questions → `deepseek-chat` (low latency)
- Complex/root-cause/analysis → `deepseek-reasoner` (DeepSeek R1, chain-of-thought)

**Current model registry** (`lib/ai/ai-models.ts`):

| Model ID | Provider | Display name | Use case |
|---|---|---|---|
| `deepseek-chat` | DeepSeek | DeepSeek V4 | Default chat, summary, tool use (fast) |
| `deepseek-reasoner` | DeepSeek | DeepSeek R1 | Complex reasoning, root-cause analysis |
| `qwen/qwen3.6-27b` | Groq | Qwen 3.6 | Summary fallback, fast Groq option |
| `openai/gpt-oss-120b` | Groq | GPT OSS 120B | Large Groq model, deep analysis |
| `groq/compound` | Groq | Groq Compound | Long sessions, no token limit |
| `qwen/qwen3.8-27b` | Groq | Qwen 3.8 | Structured output, Groq option |

All 6 models are available in the FloatingChat model picker.

**Cost controls:** `max_tokens: 1500` per tool round, `1200` for final streaming answer, `MAX_TOOL_ROUNDS = 3`.

**Model fallback:** If a model returns an unavailable error (HTTP 404, `model_not_found`, etc.), the next model in the priority list is tried. Works across both DeepSeek and Groq providers.

## Rate Limiting

Implemented in `middleware.ts`:
- `/api/chat`: 30 req/min per user (per IP without a session)
- `/api/dashboard/summary`: 10 req/min per user (per IP without a session)
- All other `/api/*`: 300 req/min per signed-in user, per IP without a session (`/api/auth/*` is exempt, so dashboard traffic never blocks a sign-in). Counted per user since 2026-12-18: many people share one IP behind the office NAT / Poros ingress
- `/api/debug/*`: blocked entirely in production

## Security Headers

Set via `next.config.mjs` on all routes:
- `Content-Security-Policy`
- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Strict-Transport-Security`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy` (camera/mic/geolocation blocked)
- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Resource-Policy: same-origin`

Full security documentation: `docs/SECURITY.md`.

## Environment Variables

| Variable | Required | Purpose |
|---|---|---|
| `SNOWFLAKE_ACCOUNT` | Yes | Snowflake account identifier |
| `SNOWFLAKE_USERNAME` | Yes | Service account username (e.g. `WEB_CT_MANUF`) |
| `SNOWFLAKE_PRIVATE_KEY` | One of the two | Key-pair sign-in: the `.p8` file as one base64 line (`base64 -i rsa_key.p8 \| tr -d '\n'`). Used instead of the password when set |
| `SNOWFLAKE_PRIVATE_KEY_PASSPHRASE` | If the key is encrypted | Passphrase of an encrypted `.p8` (first line `-----BEGIN ENCRYPTED PRIVATE KEY-----`) |
| `SNOWFLAKE_PASSWORD` | One of the two | Password sign-in (only when `SNOWFLAKE_PRIVATE_KEY` is empty) |
| `SNOWFLAKE_ROLE` | No | Role to use; empty = the user's default role |
| `SNOWFLAKE_DATABASE` | Yes | Target database |
| `SNOWFLAKE_WAREHOUSE` | Yes | Compute warehouse |
| `SNOWFLAKE_SCHEMA` | Yes | Schema name |
| `NEXTAUTH_SECRET` | Yes | 32+ char random string for JWT signing |
| `NEXTAUTH_URL` | Yes | Canonical deployment URL |
| `DEEPSEEK_API_KEY` | Yes (primary AI) | DeepSeek API key — get at platform.deepseek.com |
| `GROQ_API_KEY` | Yes (AI fallback) | Groq API key — fallback for summary + additional chat models |
| `TEAMS_WEBHOOK_URL` | Optional | Power Automate webhook (legacy fallback) |
| `TEAMS_RECIPIENTS` | Optional | JSON array of Teams recipient configs |
| `RESEND_API_KEY` | Optional | Email notification via Resend |
| `BLOB_STORE_ID` | Yes for Teams on Vercel | Notification store (Vercel Blob, private). Added when a Blob store is connected to the project; auth is the runtime Vercel OIDC token (no secret to copy). Outside Vercel use `BLOB_READ_WRITE_TOKEN` instead. Neither set → JSON file in `NOTIF_STORE_DIR` |
| `NOTIF_STORE_DIR` | Optional | File store directory (default `./data`) — local dev, or a persistent volume on Kubernetes |
| `NOTIF_STORE_KEY` | Optional | Key that encrypts the sender's refresh token at rest; defaults to `NEXTAUTH_SECRET` (rotating it means reconnecting the sender) |
| `CRON_SECRET` | Yes for scheduled sends | Bearer secret for `/api/cron/notifications`; Vercel cron sends it automatically |
| `NOTIF_RUNNER` | Optional | `frequent` when the runner is called every 15 min (Kubernetes) — only changes the Settings copy; default `daily` |


## Scheduled notifications (Teams alerts + summaries)

Settings → Notifications → Microsoft Teams sets, per recipient: plant, alerts (`Off` / `As they happen` / `Daily digest` + time) and summary (`Off` / `Daily` / `Weekly` + weekday, time, range 7D / 30D / YTD). Times are WIB.

| Piece | Where |
|---|---|
| Store (settings, schedules, dedup log, sender) | `lib/notifications/store.ts` — Vercel Blob `notifications/state.json` (private, read without CDN cache, `ifMatch` ETag writes with retry) or a JSON file. Legacy `data/teams-settings.json` is read as a fallback |
| Due logic | `lib/notifications/schedule.ts` — `isDue()`: latest occurrence not sent yet and ≤ 24 h old |
| Delivery | `lib/notifications/run.ts` — `runScheduledNotifications()` (runner), `sendAlertsToRecipients()` (dashboard sends), `sendTestSummaries()` (Settings test) |
| Cards | `lib/notifications/teamsCard.ts` — `buildAlertCard()`, `buildSummaryCard()` + AI narratives |
| Runner endpoint | `GET /api/cron/notifications`, `Authorization: Bearer $CRON_SECRET` |
| Sender | `POST/DELETE /api/settings/teams/sender` — stores the signed-in user's refresh token (encrypted, rotated on use). Today the user's own account; a service account later signs in and clicks "Use my account" |

Rules: alerts go only to recipients of the same plant; `instant` alerts are deduped per recipient for 20 h (`email|alert|plant|id`), so the runner and open dashboards never double-send. Scheduled alert checks use the last 30 days vs the 30 days before. A schedule is marked sent only after Teams accepted the message; saving settings marks new schedules as sent "now", so the first one goes out at the next occurrence.

**Runner cadence**
- Vercel Hobby: `vercel.json` cron `0 0 * * *` (07:00 WIB, once a day — plan limit). A schedule at another time goes out at the next 07:00 run.
- Kubernetes staging (since 2026-10-27, `https://poros-staging.paradev.io/ct-manuf`, manifests in the infra repo — `k8s/README.md`): no runner; the store is a JSON file in `/tmp` (ephemeral, separate from production's Blob store).
- Kubernetes production (planned): a CronJob every 15 minutes, set `NOTIF_RUNNER=frequent` and keep the Blob store (`BLOB_READ_WRITE_TOKEN`) — the platform requires stateless pods, so no volume; health check `GET /healthz`:

```yaml
apiVersion: batch/v1
kind: CronJob
metadata: { name: control-tower-notifications }
spec:
  schedule: "*/15 * * * *"
  concurrencyPolicy: Forbid
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: Never
          containers:
            - name: run
              image: curlimages/curl
              args: ["-fsS", "-H", "Authorization: Bearer $(CRON_SECRET)", "http://control-tower/api/cron/notifications"]
              env: [{ name: CRON_SECRET, valueFrom: { secretKeyRef: { name: control-tower, key: CRON_SECRET } } }]
```

## Data source — Snowflake / ClickHouse (`lib/db.ts`)

Every data query goes through `executeQuery()` in `lib/db.ts`. `DATA_SOURCE=snowflake` (default) or `clickhouse` picks the
backend; table names are the same on both. Status (2026-10-04): framework ready, ClickHouse Cloud not connected yet.

- **One SQL source.** Queries stay written in Snowflake syntax. For ClickHouse, `lib/warehouse/clickhouseDialect.ts` translates
  them (`::DATE` → `toDate`, `DATE_TRUNC('week')` → `toMonday`, `DATEADD` → `addDays/…`, `IFF` → `if`,
  `PERCENTILE_CONT` → `quantileExactInclusive`, `?` binds → `{p0:String}`, `MIGRATION.CONTROL_TOWER.X` → `<db>.X`, …).
  An untranslated Snowflake construct throws instead of returning wrong numbers.
- **Executor.** `lib/warehouse/clickhouse.ts` calls the ClickHouse HTTP interface with `fetch` (no extra dependency), read-only,
  JSON rows with 64-bit ints as numbers, 60 s timeout. The table allowlist (`assertTablesAllowed`) applies to both sources.
- **Checks.** `npx tsx scripts/checks/check-clickhouse-sql.ts` translates every query for every period (no server needed;
  2026-10-04: 520 queries, 0 failures). `npx tsx scripts/dev/compare-data-sources.ts [plant] [start] [end]` runs the KPI
  queries on both sources and diffs the numbers (needs both credentials).
- **Not covered:** the chat route's inline SQL goes through the same translator but is not in the check script;
  `/api/debug/*` routes stay on Snowflake (`INFORMATION_SCHEMA`).
- **ClickHouse table requirements:** timestamps as `DateTime64`, columns that can be empty as `Nullable(...)` (queries rely
  on `IS NOT NULL`), keep `LOAD_TIMESTAMP` / `ETL_BATCH_TIMESTAMP` filled ("Last sync").
- **ClickHouse naming — all lowercase (2026-10-14).** This instance stores database names, table names, and column names
  in lowercase (`migration__control_tower`, `ct_manuf_leadtime`, `po_fg_done_date`). The translator handles this
  automatically: database/table names are lowercased during the `MIGRATION.CONTROL_TOWER.TABLE` → `db.table` replacement;
  column identifiers are lowercased by `lowercaseOutsideStrings()` at the end of `snowflakeToClickHouse()` (function names
  are preserved — ClickHouse functions ARE case-sensitive, e.g. `toDate` ≠ `todate`); result keys are uppercased back in
  `executeClickHouse()` so TypeScript typings continue to use uppercase field names.
  **Env vars must use lowercase DB names:** `CLICKHOUSE_DB_CONTROL_TOWER=migration__control_tower`,
  `CLICKHOUSE_DB_DATAMART=datamart__manufacture`, `CLICKHOUSE_DB_DATAMART_CONTROL_TOWER=datamart__control_tower` (Output tables; this is also the default). Uppercase values → "Database does not exist" errors at runtime.
- **Switch:** fill the `CLICKHOUSE_*` env (Vercel + `.env.local`), run the compare script until it reports no differences,
  then set `DATA_SOURCE=clickhouse` in Vercel.
