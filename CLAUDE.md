# Claude Code — Control Tower Manufacturing

## What Is This

Manufacturing KPI dashboard for PT Paracorp Group. Real-time data from Snowflake, authenticated via Azure AD. Plant Managers and Operations Managers use it daily to read production health and make decisions without waiting for manual reports.

Tech: Next.js 16 (App Router, React 18) · Snowflake · Azure AD via NextAuth.js · Groq AI · Tailwind CSS · Nivo charts.

## Moving to the DAI templates and Poros

- Splitting this app into a backend and a frontend repository (the mandatory DAI stack: Express + Sequelize, React + Vite): follow `PORTING.md`. Inventory first, port to the new stack, never carry Next.js, the old Dockerfile or the old login along.
- Putting this dashboard behind Poros: use the `connect-to-poros` skill (`.claude/skills/connect-to-poros/`). The step-by-step guide for people is `docs/connect-to-poros.md`.

## DAI Platform rules (Platform Team — do not remove)

Deployed to the on-premises Kubernetes cluster by the DAI Platform team. The rules below come from the platform template (`paragon-is/dai/web-dashboard/control-tower-manufacture`) and summarise the Web Dashboard Deployment Workbook:
https://paracorpgroup.sharepoint.com/:w:/s/DataEngineering/IQCKOkUYBmkZRailNr6rKZFVAZjE4jkc7_GlH8EjsOYQ3sU?e=HSlZ7L
(Company sign-in required. If a rule here is ambiguous, the workbook wins.)

### The Container Contract -- always follow these

1. Each container listens on 0.0.0.0, never on 127.0.0.1 or localhost,
   and serves on ONE port. This is per container, not per application:
   if this app is a frontend plus a backend, that is two containers with
   two ports, and that is fine.
   Any port above 1024 is acceptable -- 8080 is a convention here, not a
   requirement, and 3000 or 3061 or 8501 are all equally fine. What
   matters is that the port the process listens on, the EXPOSE line in
   its Dockerfile, and what you tell me all agree. Read it from an
   environment variable where the framework allows it.
   Never use a port below 1024: those require root.

2. Expose a GET /healthz endpoint returning HTTP 200 with a small body.
   It must be cheap: never query a database or an external service in it.
   (Streamlit already provides /_stcore/health -- use that instead.)

3. Never hardcode hostnames, usernames, passwords, tokens, API keys,
   account identifiers, IP addresses or absolute file paths. Read them
   from environment variables via os.environ / process.env.

4. Never write a real credential into any file in this repository --
   not in code, comments, notebooks, tests, fixtures or documentation.
   Use placeholders only.

5. Every environment variable the code reads must appear in .env.example
   with a dummy value. Mark sensitive ones as __SECRET__replace_me.
   Update .env.example whenever you add a variable.

6. Keep the app stateless. Do not write files that need to survive a
   restart. Persist to the warehouse or object storage instead.
   Temporary files must go to a path from the TMPDIR env var.

7. Log to stdout/stderr only. Never write to a log file.

8. Pin every dependency to an exact version, in whatever file your
   chosen stack uses. All of these are equally acceptable:
     - requirements.txt with == on every line
     - pyproject.toml with a committed uv.lock or poetry.lock
     - package.json with a committed package-lock.json or pnpm-lock.yaml
     - go.mod and go.sum, Cargo.toml and Cargo.lock
   No version ranges, no unpinned packages, and commit the lockfile.

9. CREATE and maintain a Dockerfile at the repository root. This
   repository deliberately ships without one, because a Dockerfile
   depends on this app's real entrypoint, dependencies and system
   packages. Write it alongside the app, and update it whenever the
   app's start command or dependencies change. It must:
     - build with a single `docker build .` from a clean checkout
     - use a slim, version-pinned base image (never :latest)
     - install dependencies BEFORE copying application source
     - create and switch to a non-root user before the app starts
     - EXPOSE the port the app listens on (above 1024)
     - start the app with exec so it receives SIGTERM
   The DAI Platform team reviews the Dockerfile before the first
   deployment and may adjust it. Do not be surprised if it changes.

10. Maintain a .dockerignore excluding .env, .git, data files,
    notebooks, virtual environments and node_modules.

11. Maintain a .gitignore excluding .env, .venv/, __pycache__/,
    node_modules/, *.csv, *.parquet, *.xlsx and data/.

12. Start quickly and stop cleanly. Do not load large datasets at import
    time -- load them inside a cached function so the app can answer its
    health check immediately. Start the app with exec in the Dockerfile
    CMD (CMD ["sh","-c","exec streamlit run app.py ..."]) so the app,
    not the shell, receives SIGTERM.


### Microsoft SSO -- mandatory for every app

13. This app must sign users in with Microsoft Entra ID. Never build a
    username-and-password login, and never leave the app open.
      - read the client ID, tenant ID and client secret from
        configuration. Never hardcode any of them.
      - NEVER put any SSO setting behind a NEXT_PUBLIC_ or VITE_ prefix.
        Those are compiled into the browser bundle and readable by
        anyone with developer tools open. This is the most expensive
        mistake available in this project.
      - the login must run server-side. The browser never holds the
        client secret.
      - add every SSO setting to .env.example, marking the sensitive
        ones __SECRET__replace_me.
      - when you implement or change it, TELL ME the exact OAuth
        callback path, because it has to be registered with IT and it
        is matched character for character.
      - for Streamlit, use the built-in st.login() support. It needs
        streamlit>=1.42 and Authlib>=1.3.2, both pinned, and it reads
        .streamlit/secrets.toml rather than environment variables. That
        file must be git-ignored -- never commit it. The callback path
        is /oauth2callback.

### Usage tracking -- the platform standard
14. For any usage tracking or analytics (OpenPanel, "who uses this
    dashboard", page views, events), use the apply-event-tracking skill in
    .claude/skills/apply-event-tracking. Its event names, guards and
    privacy rules are the standard: never invent event names, never send
    data values, names or emails in event properties, never call the
    analytics SDK outside the skill's events module. It covers npm-built
    web frontends; for Streamlit, ask the DAI Platform team.

### Performance rules
- Do the aggregation in SQL in the warehouse, not in the application.
- Cache query results with a sensible TTL, using whatever caching your
  chosen framework provides.
- Never load a full table into memory. Always filter and limit in SQL.

### Project specifics (platform)
- Stack: Next.js 16.4.3 (App Router, TypeScript 5.9.3, React 18.3.1) on Node.js 24.22.1 (minimum; `engines` + `.nvmrc`) — one container, port 3000, health check `GET /healthz`.
- Data sources: ClickHouse (internal) on Kubernetes, Snowflake `MIGRATION.CONTROL_TOWER` on Vercel until the move (`lib/db.ts`).
- SSO: NextAuth Azure AD, callback `/api/auth/callback/azure-ad` (staging: `https://poros-staging.paradev.io/ct-manuf/api/auth/callback/azure-ad`).
- Staging URL: `https://poros-staging.paradev.io/ct-manuf` — a host shared with other dashboards, one path each. The image is built with `NEXT_PUBLIC_BASE_PATH=/ct-manuf`. **Every root-relative URL that is not `next/link` / `router` / `redirect()` — `fetch`, `<a href>`, `<img src>`, `signIn`/`signOut` `callbackUrl` — goes through `withBase()` (`lib/basePath.ts`)**, or it hits another dashboard. Page CSP (nonce) is set in `middleware.ts`; never add `'unsafe-inline'` to `script-src` — inline scripts take `nonce={nonce}` from the `x-nonce` header (see `app/layout.tsx`). Manifests: infra repo, see `k8s/README.md`.
- Notification store: Vercel Blob (`BLOB_READ_WRITE_TOKEN`) — keeps the pod stateless.

### When I ask for a change
- Update .env.example if you introduce a new setting.
- Update README.md if you change how it runs locally.
- If a change requires reaching a new external service, say so
  explicitly -- it needs a firewall rule before it will work.
- After any significant change, re-verify all twelve rules above.

---

## Source-of-Truth Hierarchy

Documentation tells you intent. Source code tells you implementation. When they conflict, trust the code.

| Layer | Authority |
|---|---|
| `docs/` directory | Single canonical documentation layer — always start here |
| Source files (`lib/`, `app/`, `components/`) | Implementation truth — always wins over docs |
| `PRODUCT.md`, `DESIGN.md`, `paradise.md` | Impeccable skill artifacts — do not edit manually; treat as background context only |

For any documentation question, the answer lives in `docs/`. Do not use root-level markdown files other than this one as reference — they are either Impeccable artifacts or historical.

For implementation details not covered by docs: read the source directly.
- Query behavior → `lib/queries/`
- Alert thresholds → `lib/kpi/alerts.ts`
- Exact design token values → `tailwind.config.ts`, `globals.css`, component source

## Documentation Map

| File | Contents |
|---|---|
| `docs/PROJECT_OVERVIEW.md` | Purpose, users, pages, routes, terminology |
| `docs/BUSINESS_LOGIC.md` | KPI definitions, formulas, thresholds, filter rules |
| `docs/ARCHITECTURE.md` | Tech stack, API routes, data flow, caching, AI routing |
| `docs/DATA_MODEL.md` | Snowflake tables, columns, date keys, known limitations |
| `docs/FEATURES.md` | Feature inventory — implemented / partial / planned |
| `docs/UI_UX.md` | Design system, page structure, components, Monitor layout |
| `docs/TECHNICAL_DECISIONS.md` | Architecture decisions and superseded choices |
| `docs/KNOWN_ISSUES.md` | Bugs, limitations, technical debt |
| `docs/OWNERSHIP.md` | Folder per metric — who owns what, shared files, parallel work |
| `docs/SECURITY.md` | Auth rules, API security, secrets checklist, incident response |
| `docs/CHANGELOG.md` | Chronological project history |

## Critical Rules

### KPIs — do not modify without explicit instruction
- **KPI structure is fixed**: Lead Time · Yield/Loss · Right First Time (RFT) · Output (row 1) / OEE · OPE · Productivity (row 2)
- **Formulas documented in `docs/BUSINESS_LOGIC.md`**, implemented in `lib/queries/`. Change both if you change either.
- **Alert thresholds are in `lib/kpi/alerts.ts`** — documented in `docs/BUSINESS_LOGIC.md`.
- **OPE = OEE × 0.8** — derived estimate, not a Snowflake query.

### Layout — do not change without explicit instruction
- No layout changes unless user explicitly requests them.
- Dashboard (`/dashboard`) has a Strategic / Tactical toggle. Tactical = "Lead time per stage" actual vs standard chart (`LeadTimeStageStdChart`, real data via `/api/lead-time/stages`, "Open stage detail" → `/lead-time`), then "Lead time breakdown per plant" table (`LeadTimePlantTable`, same route; red = above network, on-time = gross ≤ 13 days; columns Plant · Gross · Nett · process · On-time — process columns add up to Gross or Nett per the section's Gross / Nett toggle (`ltSplitSql`, since 2026-11-02); **Group Process / Process** toggle — 6 groups PO · Weighing · Mixing · Filpac · Receive NDC · WIP, or one column per activity in `ACTIVITY_SEQUENCE` order with WIP top 5 + Others and a column picker, since 2026-10-13). (The old Tactical KPI table was removed 2026-09-27.) Tactical Lead Time toggles sit next to the **Lead Time section title** (since 2026-10-13, not in the Header): PO Created / PO Released (gross figures; `basis` on `/api/lead-time/stages` + `/api/lead-time/distribution`), Days / Hours (all Lead Time visuals), Gross / Nett (card + histogram, `metric` on `/api/lead-time/distribution`). The Strategic Overview Lead Time card is fixed to PO Created (since 2026-10-06).
- **AI Summary + KPI alert bar (`AlertPanel`) only on Overview Strategic** (and the Strategic Monitor); the chat (`FloatingChat`) is on every page — Overview, Lead Time, Settings (since 2026-10-13).
- Header filters (Overview, Lead Time) only run after **Apply** (draft + Apply / Discard in `Header.tsx`); pass `initialFilters` when a page restores filters. Style = labelled fields PERIOD · START DATE · END DATE · PLANT · RESOLUTION + Apply → (`docs/UI_UX.md` → Header).
- Sidebar menu can be hidden (button left of the logo), animated; the logo block (`SidebarBrand`) is one fixed element top-left and the top bar never moves (CSS on `html[data-sidebar]`, `globals.css`). Every page with `<Header>` must also render `<Sidebar>`. Spec: `docs/UI_UX.md` → Sidebar.
- Overview KPI cards: Productivity has an E2E / Mixing / Filpac toggle (real data, `getStageProductivity()`); OEE has an OEE / OEE SKU toggle where OEE SKU is locked (`locked: true` option in `SegmentedToggle`).
- Lead Time (`/lead-time`, rebuilt 2026-10-13): title · Header filters (no view toggle) · Lead Time filter card (Scope · Basis · Unit · No. PO · Activity · Line category · Line · SKU group · SKU · Variant) · tabs **Analysis / Pareto / Ranking**. Spec: `docs/FEATURES.md` → Lead Time Page.
- **Page filter cards are sticky, never disabled (user 2026-12-18)**: "freeze" = stays at the top while scrolling (`StickyFilterBar`, Lead Time + Output). Output filter card = FG / Bulk toggle · No. PO · Activity · Line category · Line · SKU group · SKU · Variant · Brand · Material form (`OUTPUT_DIM_COLUMNS`; Activity / Line category FG-only via the PO, locked on Bulk). Productivity has no page yet (skipped 2026-12-18).
- **Loading states (user rule 2026-12-18)**: no visual is blank or says "No data" while it loads — first load = skeleton + `Spinner`, refetch = old content at 45% (`refetchStyle`) + `Spinner` (`components/ui/Loading.tsx`, `docs/UI_UX.md` → Loading states).
- Trend line charts (Overview `TrendChart`, `LeadTimeTrendChart`) have a Weekly / Monthly dropdown (`ToggleSelect` + `GRAIN_OPTIONS` in `StandardLine.tsx`; Quarterly planned); the query groups per `DATE_TRUNC(week|month)` in Snowflake (`grain` param), never by re-averaging weekly points.

### Design system
- **Font: Lato only** — weights 400 and 700. No Inter, no Space Grotesk. `globals.css` imports Lato from Google Fonts.
- **Shell color: Paragon Blue `#1E4076` (navy)** — header bg, sidebar active item, primary CTAs, AI Summary, aggregate "Total" lines, sparklines. Hover / text on tint `#16305C`, tint bg `#EEF4FB`, tint border `#C3CEE3`; Tailwind `brand-*` scale centers on it (500). Changed from `#215AA8` on 2026-10-06 to match the ParagonCorp design reference. Never used for KPI health signals.
- **Card border: `border-[#EBEBEB]`** on dashboard cards — not `border-slate-200`.
- **Card shape: `rounded-lg`** on dashboard KPI cards; `rounded-xl` on Monitor components.
- **KPI cards: standard anatomy in `docs/UI_UX.md` → KPI Card standard** (since 2026-10-14, blocks in `components/kpi-cards/KpiCardParts.tsx`) — label + ⓘ (definition) · toggles right · 30px value + unit · target line ("Target not defined" when there is none — never drop it) · `StatusPill` · prior-period line · navy sparkline bottom-right (**click = trend chart switches to that KPI**) · `KpiOneLiner` bar (AI tag mandatory) · footer "Open page →" (+ target/total right). **A card shows only its toggled value** — no secondary row; the user clicks the toggle to switch; `compact` scales spacing only, never fonts. New KPI → `RegularKPICard` (the legacy `KPICard.tsx` was removed 2026-12-07).
- **Charts: Nivo only** (`@nivo/line`, `@nivo/bar`, `@nivo/scatterplot`) — do not switch to Recharts or any other library.
- **Line charts: one standard — `docs/UI_UX.md` → Standard Line Chart** (blocks in `components/charts/StandardLine.tsx` + `LineDraw.tsx`; same role as TONES for KPI cards). Every Nivo line chart and KPI sparkline follows it; never define a local theme, tooltip or legend. In short:
  - `LineChartCard` shell; `<LineDraw drawKey>` around `<ResponsiveLine {...LINE_DEFAULTS}>` — `curve="linear"`, 2px, no resting points, dashed horizontal hairline grid only, no axis lines/titles, `animate: false`.
  - Colors: `SERIES_COLORS` (`lib/ui/chartConfig.ts`) by fixed entity order, never by rank; 9th+ series → gray `#98a2b3`; aggregate "Total" / "All plants" → Paragon Blue `#1E4076` (never black).
  - Hover: crosshair + **one** 4px point with white ring on the line under the cursor (`makeActivePointsLayer` reads Nivo's `currentPoint`); tooltip = `LineTooltip` listing every series; sub-lines 9.5px, never wrap.
  - Legend (`LineLegend`): below the plot, centered, 9.5px, dot · name · last value, hover isolates.
  - Motion: lines draw left → right on every data change (800 ms, sparklines 600 ms), never on hover; refetch keeps the old chart at 45% opacity, then draws the new lines.
  - SPC UCL/Mean/LCL only where the calculation exists (Overview TrendChart) — no shaded band. **Every Overview trend metric is a control chart with the same look and the same Overall / By plant toggle** (API returns an exact "All plants" row via GROUPING SETS): **Laney P′** for count proportions — Lead Time (% PO > 13 days) and RFT (% activities without ADJUST) — and **XmR** (`xmrLimits()`, mean ± 2.66 × avg moving range, straight limits) for Output, Productivity (E2E / Mixing / Filpac), OEE, OPE, Yield Loss. Trend metrics = `TREND_KPI_OPTIONS` (`lib/ui/chartConfig.ts`), picked from a `ToggleSelect` dropdown in the header row next to Overall / By plant and the Weekly / Monthly dropdown (since 2026-10-14): Lead Time · Output · Productivity · OEE · Yield · Bulk loss · Yield · Pack loss (locked) · Energy (locked); OPE/RFT code kept but not offered. **Yield · Bulk loss is the exception to the control chart (user request 2026-12-14, CT Manufacturing Reference):** the `/yield` Bulk loss trend with Stage = All (`YieldMetricTrend` → `YieldTrendChart bare`: total loss columns + end-to-end rate line, Daily → Yearly, ClickHouse 2c, By plant locked). **Productivity follows the Productivity card's E2E / Mixing / Filpac toggle** (one "Productivity" entry in the dropdown; `productivityMode` prop → fetches `kpiType` productivity / upstream / downstream; Mixing + Filpac use the card's Σ qty / Σ manhour rule). **Output follows the Output KPI card's FG / Bulk toggle** (state on the page, `outputMode` prop; FG = FG datamart pcs, Bulk = `kpiType=output_bulk`, kg; Overall / By plant). Tooltip values = full numbers with thousand separators (`formatFull`), never abbreviated. Yield Loss By plant is locked (no PLANT column); Output By plant = the plant of each row's form (`outputTrendByPlant()`). Lead Time details: **Laney P′ chart of % PO > 13 days** (limits per point from its PO count, widened by σz; `laneyPLimits()` + `makePChartLayer()` in `StandardLine.tsx`): no resting points; on hover, points outside limits show red (`outOfLimitColor()`). View toggle **Overall** (default — one Paragon Blue "All plants" line, n/late summed over plants, UCL · p̄ · LCL step lines + labels always shown) / **By plant** (one line per plant; the chart still shows one band — the All plants limits — and hovering a plant in the legend swaps it to that plant's own limits + values; red hover points use each plant's own limits). Limit lines: UCL/LCL 1.5px dash 5 3, p̄ 1px dotted. Other KPIs keep fixed mean ± 3σ.
- **Tooltips: `LineTooltip` is the standard for every chart** (line, bar, scatter) — translucent slate card (`TOOLTIP_COLORS` in `StandardLine.tsx`), rows never wrap, optional `subtitle` / `footer` / `nowrap`. Never define a local tooltip — one exception: the Lead Time Distribution box plot tooltip (dark 2-column stat grid, user request 2026-10-14, `docs/UI_UX.md` → Lead Time page).
- **Chart cross-filter (user rule 2026-10-23)**: most charts act as a filter when clicked (a bar, tile, bubble, slice → the other charts and tables of the **same metric section** show only that item). Scope = one metric only (Output filters Output, Lead Time filters Lead Time); only the global Header filters reach every section. Always show how to clear it (click again, chip ✕, Esc). Existing examples: histogram bar → `LeadTimePoTable`, line bubble → SKU per line table, every Output chart → the rest of Output (incl. the mini cards and donuts, `outputParams()`).
- **Filter contract (user rule 2026-11-02) — check it on every new or changed visual:** a visual follows (1) the global Header filters (period, start/end date, plant), (2) every dedicated toggle / filter of its section (e.g. FG / Bulk, Gross / Nett, PO Created / Released, Days / Hours, the Lead Time filter card) and (3) the section's click filter. The value must travel the whole path: props → fetch params → API route → SQL predicate (`periodDateWhere`, `plantWhere` / `ltWhere` / `outputPlantWhere`, `fgRows` / `bulkRows`) → `unstable_cache` key args → `useEffect` deps / `Fade` depKey. A visual whose source cannot honour a filter shows it (locked toggle or a note), never silently ignores it. Never replace a working filter path when restyling a chart. Lead time: every visual takes `scope` (PO Created / Released) and `metric` (gross / nett) — Lead Time page Scope / Basis, Tactical toggles. By-design exceptions: `docs/KNOWN_ISSUES.md` → Filter contract gaps.
- **Tooltips always on top, never clipped (user rule 2026-10-23)**: no tooltip may be cut by a card, `overflow-hidden`, a scroll area or the chart bounds — render it above everything (portal / fixed position / high z-index) and keep it inside the viewport. Check this whenever a chart sits in an `overflow-hidden` card or near a card edge.
- **KPI highlight: `components/kpi-cards/KpiHighlight.tsx`** — rule: clicking one metric (AI Summary number or chat `[kpi:ID]` chip) gives that card a thin translucent blue outline + soft lift and **drops every other KPI card to 35% opacity**; same click again, a click elsewhere or Esc clears it. Senders call `highlightKpi(id)` and spread `KPI_TRIGGER_ATTR`. **Every** KPI card sits inside `<KpiHighlightTarget id>` — data cards use `leadtime | output | productivity` (`KPI_HIGHLIGHT_IDS`, the only clickable IDs; AI Summary gets them from `[kpi:ID]` tags the model writes), no-data cards (OEE, Yield, Energy, VA/NNVA/Waste/Saving) use their own ID so they dim too. When you add, replace or move a KPI card, keep the wrapper; when a KPI gets data, add its ID to `KPI_HIGHLIGHT_IDS`. In dev a console warning shows IDs with no target.
- **KPI card one-liner: `components/kpi-cards/KpiOneLiner.tsx`** — the AI Summary call also returns a `[[CARDS]]` block (`leadtime: … / output: … / productivity: …`, ≤ 14 words). Each one-liner states a **cause**, never the card's own value / target / % change: `cardCauses()` in `lib/ai/kpiNarrative.ts` computes it in code — largest stage + share of gross lead time; plant driving the FG / E2E change (`getPlantDrivers()`, All Plant only; level share when the prior period has no CT data). AISummary hides that block from the paragraph and publishes it with `setKpiOneLiners()`; cards render `<KpiOneLiner>` via the `insightId` prop as their own light-blue bar (`#EEF4FB`, `AiTag` = "AI" in a navy box — same tag on every AI text on cards, mandatory) below the prior-period row. Hidden while loading / on error. Productivity shows it on the E2E view only. Cache `ai_summary_*_v7` (Output always cites FG pcs and Bulk kg).
- **Chart transitions**: every change of a chart (toggle, drill-down, unit, new data) animates, simply — lines `LineDraw`, other charts/tables `Fade` with a `depKey` that includes every toggle, sunburst angle tween 450 ms. Spec: `docs/UI_UX.md` → Chart transitions.
- **Dropdowns: one style everywhere = the Overview dropdowns (user rule 2026-10-23)** — every page, chart, table and form (incl. Settings) uses `ToggleSelect` (`components/ui/ToggleSelect.tsx`: chart/card headers and unlabelled choices) or `SelectField` / `MultiSelectField` (`components/ui/FilterField.tsx`: labelled filter fields). Custom pickers (e.g. a column picker) build on the `FIELD` / `FIELD_ON` / `MENU` / `MENU_ITEM*` classes from `FilterField.tsx`. Never a native `<select>`, never local dropdown styling. The menu must never be clipped by its card (no `overflow-hidden` on a card that holds a dropdown).
- **Toggles: `components/ui/SegmentedToggle.tsx`** is the standard (same style as the Overview KPI card toggles). Chart card titles: 11.5px bold uppercase `text-slate-500`.
- Full design system spec: `docs/UI_UX.md`.

### Data
- Lead Time page: **all real data**. Analysis = `/api/lead-time/analysis` (Lead Time card, composition, sunburst — `components/lead-time/`) + trend; Pareto = `TacticalParetoChart` + `LeadTimePlantTable`; Ranking = Top 10 SKU + scatter. Analysis ends with the distribution histogram (`LeadTimeHistogram`, shared with Tactical) + `LeadTimePoTable` (`/api/lead-time/po-list`): click a bar → table = that bin's POs (`binOf()` = the SQL bin rule). Then `LeadTimePlantTable` and `LeadTimeLineSection` (bubble per line + SKU per line table, `/api/lead-time/lines`; click a bubble → table = that line). Lead Time filters select whole POs (`lib/lead-time/leadTimeFilters.ts`; `ltWhere()` / `ltBinds()` in every lead time query — use them in new ones). Sunburst rules: `components/lead-time/ProcessSunburst.tsx` header. The Lead Time Monitor (`components/lead-time/LeadTimeMonitor.tsx`) is unchanged. POSITION codes → `stageLabel()`, ACTIVITY codes → `activityLabel()`, the 6 groups → `PROCESS_GROUPS` (`lib/lead-time/leadTimeStages.ts`).
- **AI scope**: AI Summary, AI Risks, Chat and alerts (incl. Teams) only cover metrics with data on a page — Lead Time, Output, Productivity. OEE / OPE, Yield Loss (bulk + pack), RFT and Energy are excluded until their cards show data; the lists live in `lib/ai/aiScope.ts`.
- **Lead Time card note = AI draft with a number guard** (`lib/lead-time/leadTimeNote.ts`, `/api/lead-time/note`): the AI writes from the page's variables only; any number not among them → the code-written note stays. Use the same pattern for other AI text on cards.
- **AI narrative (`lib/ai/kpiNarrative.ts`)**: Summary, AI Risks and Chat explain how one KPI drives another, not just read numbers. All three share `KPI_RELATIONSHIPS` (domain map), `NARRATIVE_RULES` and `buildKpiContext(kpi)` — which also adds lead time composition, top stages, upstream vs downstream and **Signals**: direction facts computed in code (e.g. "lead time and FG both rose") so the model cannot invert a link. Change the narrative there, not per prompt.
- **Lead time basis: `lib/lead-time/leadTimeDefinition.ts`** is the only place that defines where gross lead time starts (`LEAD_TIME_START_SQL`, now PO Created) and ends (`NDC_RECEIVED_AT_SQL`), plus `LEAD_TIME_TARGET_DAYS` (13, defined on PO Released → NDC). Never inline `ACTIVITY = 'PO'` start/stop SQL or the number 13 again. Switch to Released only after the identifier is confirmed — checklist in `docs/BUSINESS_LOGIC.md` → Lead Time basis.
- **Data source: `lib/db.ts`** — import `executeQuery` from `@/lib/db`, never from `lib/warehouse/snowflake` directly. `DATA_SOURCE=snowflake|clickhouse`; SQL stays in Snowflake syntax and is translated for ClickHouse (`lib/warehouse/clickhouseDialect.ts`). After adding or changing a query, run `npx tsx scripts/checks/check-clickhouse-sql.ts`; if it fails, extend the translator. **OEE reads Snowflake, every other metric (Output included) reads ClickHouse (user rule 2026-12-18)**: OEE queries use `executeSnowflakeQuery` (`DATAMART.SMART_MANUFACTURE.DETAIL_OEE_15_MINUTES`; the service user `WEB_CT_MANUF` needs a grant on it), everything else `executeQuery`.
- **Dashboard access: `lib/auth/access.ts`** (Settings → Admin, since 2026-11-03) — admins (`ADMIN_EMAILS` ∪ admins added in the page) pick Everyone / Only people on the list; checked in the `signIn` and `jwt` callbacks (`lib/auth/auth.ts`). Admin checks are async: always `await isServerAdmin()`. Spec: `docs/SECURITY.md` → Dashboard access list.
- **Teams notifications: `lib/notifications/`** — store (Vercel Blob if `BLOB_STORE_ID` (OIDC) or `BLOB_READ_WRITE_TOKEN`, else JSON file), WIB schedule math, delivery for the runner (`/api/cron/notifications`, Bearer `CRON_SECRET`) and dashboard sends. Cards in `lib/notifications/teamsCard.ts`: alerts = severity header + facts + 2-sentence AI; summaries = friendly story (greeting, story without numbers, ⏱️/📦/⚙️ bullets, focus line) from facts computed in code — emojis allowed **only** in Teams summaries (user request, exception to antislop). A single-plant summary compares the plant with the network. Per recipient: plant, alerts Off / As they happen / Daily digest, summary Off / Daily / Weekly. Sends come from the connected sender (Settings → Sender). Vercel Hobby = runner once a day 07:00 WIB; Kubernetes = every 15 min. Spec: `docs/ARCHITECTURE.md` → Scheduled notifications.
- **Production day = 07:00 → 07:00 WIB (user rule 2026-11-02)**: every date filter and week / month bucket on a timestamp column goes through `prodDate()` (`lib/kpi/productionDay.ts`, also `periodDateWhere`), and client / server date presets use `prodDay()` / `prodToday()` / `prodYearStart()` — never `col::DATE` on a timestamp or `new Date()` for "today". DATE-only columns (Output `CORRECTION_DATE`) stay as they are. Spec: `docs/BUSINESS_LOGIC.md` → Filters.
- All Snowflake queries use parameterized bindings (`?` placeholders) — no string interpolation for user input.
- **Lead time SQL reads `LT_TABLE`** (`lib/queries/`), never `CT_MANUF_LEADTIME` directly: it sets `PLANT` = the PO's last plant (highest `ACTIVITY_SEQUENCE`), so cross-plant POs count once, in one plant. Use it in new lead time queries too.
- **Output datamarts** (`PRODUCTION_OUTPUT_FG_SAP` / `_OLAH_SAP`) have no PLANT column: **Output's plant = the plant of the row's form** (`OUTPUT_FORM_PLANT` / `OUTPUT_PLANT_SQL` in `lib/queries/`: LIQUID → J2, SEMISOLID → J4, POWDER → J1, J6 → J6; user rule 2026-11-02). Plant filter (`outputPlantWhere()`), Output per Plant donut, Metric Trend By plant and the AI plant drivers all use it. Label it **plant** in the UI, never "form". Bulk Loss still ignores plant. Tactical Output **FG / Bulk** toggle switches every Output visual; each variant reads only its datamart — FG `fgRows()` (pcs, line = filling / packing `LINE_NAME`, SKU group via the PO), Bulk `bulkRows()` (kg, theoretical = `THEORETICAL_QUANTITY`) — so every breakdown adds up to the card. Never break FG Output down from `LT_TABLE` / `CT_MANUF_TRENDS` again. Spec: `docs/BUSINESS_LOGIC.md` → Output.
- **Yield page (`/yield`, since 2026-12-09)** reads ClickHouse `DETAIL_UPSTREAM_BULK_LOSS` / `DETAIL_DOWNSTREAM_BULK_LOSS` (`lib/queries/yield.ts`; buckets, reasons, checks and the cross-filter in `lib/yield/yieldFilters.ts`). Loss rate = Σ loss ÷ Σ input, never an average of order rates; downstream rows are summed per FG order and FG-level columns are never summed across refill rows. Plant = the table's own factory column. Layout = the "CT Manufacturing Reference" design (Bulk loss / Pack loss coming soon, each defined on hover of its toggle option — not added up; Overview / Upstream / Downstream). Cards: row 1 = loss only in `RegularKPICard` (total bulk loss: target not defined; loss rates: `status={bulkLossStatus()}`, target ≤ 3%), rows below = volumes / counts in `TKpiCard` (`hideStatus`) — one card format per row. Overview Strategic Yield Loss card (`YieldKPICard`, Bulk / Pack toggle) and Tactical Yield section (`YieldSection`) read the same `/api/yield` bundles; both-stage numbers come from `components/yield/yieldSummary.ts`: end-to-end rate = (upstream + downstream loss) ÷ **upstream consumption only** (downstream consumption is the same bulk again — never add it to the divisor, never average the two rates). The Overview Metric Trend "Yield · Bulk loss" uses 2c too (since 2026-12-14); the bulk loss alerts still use `OLAH_SAP` (2b); AI scope still excludes Yield — `docs/BUSINESS_LOGIC.md` → 2c. **Since 2026-12-14 (CT Manufacturing Reference)**: filter card = Line · Order type · Consumption source + SKU group (Upstream tab) / Packing type + FG product attributes Brand · Category · Subcategory · Format · Subformat · Variant · Product code · Product name (Downstream tab, `DN_PRODUCT_DIMS`); MRP controller no longer offered. Filter options **cascade** (since 2026-12-17): each field lists only values that exist under the header filters (period, plant) and every other selected Yield filter of the same stage — a field never filters itself (`getYieldOptions(f, dims)`, `/api/yield/options` takes the filters). Each tab offers only its own stage's values (Line / Order type / Consumption source: `up:` / `dn:` prefixed on the stage tabs, plain = both stages on Overview; `stageValue()`). Dims travel as one canonical `dimsKey()` in every `/api/yield/*` cache key — add new dims to `YIELD_DIM_KEYS`, never as positional args. **Loss Pareto** (Upstream: SKU group / Line / Bulk code / Bulk name; Downstream: packing type × product attributes / Line; top 10 + Others, cumulative line, 80% line, click = pick dim `group`) and **Loss by product** (Downstream, DIRECT / REFILL / Total) read `/api/yield/breakdown`. **Yield page AI**: each tab has an AI Summary, AI Risks & Recommendations and card one-liners from facts computed in code (`lib/yield/yieldInsight.ts`); the AI (`/api/yield/insight`, `lib/yield/yieldInsightAI.ts`) may only use those numbers, else the code-written text shows. One-liners are code-written causes. This Yield page AI is separate from the global AI scope below (Overview Summary / Risks / Chat / alerts still exclude Yield). **Loss value in IDR (since 2026-12-17)**: both tables carry `*_VALUE_IN_IDR` (total + per loss reason = loss grams × bulk price per gram). The Yield Unit toggle is Tonnes / Kg / **IDR**: IDR switches every loss amount to Rupiah (`useWeight().loss / lossCard / lossVal`, `fmtIdr` / `fmtIdrFull` in `lib/yield/yieldFormat.ts`) — cards, Where the bulk goes (loss tree by value), trend columns, Pareto and Loss by product (ranked by value, `measure=idr` on `/api/yield/breakdown`), order list column Loss (Rp); **loss rates in IDR mode = Σ loss value ÷ Σ consumption value** (consumption grams × the order's price per gram, `IN_V` in the order source; `useWeight().rate(parts)` — every rate on the page and the trend line); **every** weight follows the toggle too — consumption, delivered, ready for packing, samples, FG delivered, refill not consumed, bulk sisa (qty × the order's price per gram: `IN_V`, `DELIV_V`, `PACK_V`, `SAMPLE_V`, `SISA_*_V`), avg overfill as Rp / pc, the checks' share of loss value; order counts stay counts; status still vs the 3% target. Overview: Strategic Yield Loss card has a **t / IDR** toggle (state on the page, shared with Metric Trend Yield · Bulk loss); Tactical Yield section has its own t / IDR toggle (cards, trend, plant rates). **AI Summary, AI Risks and card one-liners come in two versions** following the toggle: weight (Tonnes / Kg) and IDR (`yieldFacts(tab, up, dn, basis)` runs the same rules on a value view of the bundles; overfill g/pc and the high-loss share stay by weight). Overview: Yield Loss card footer shows the loss value; Metric Trend Yield · Bulk loss has a t / IDR switch.
- **Lead time split per process: `ltSplitSql()`** (`lib/queries/`) — gross time goes to the activity that started last; nett = the same rule from the first Weighing to Receive NDC with PO and WIP left out (user definition 2026-11-03, `NETT_START_AT_SQL` in `lib/lead-time/leadTimeDefinition.ts`), so process / group columns always add up to Gross LT / Nett LT. Nett per PO anywhere = `ltNettPerPoSql()` / `ltNettJoin()` — never `SUM(NET_LEADTIME)` again. Plant table, PO table, sunburst, Pareto, box plot, VA / NNVA / UNVA composition and Top SKU use it; any new per-process lead time breakdown must too. Spec: `docs/BUSINESS_LOGIC.md` → Lead time split per process.

### Language
- All UI copy is in **English** on every page (changed 2026-09-26 at the user's request) — including alert messages, AI Summary / AI Risks output, Teams/email notifications, and the chat default reply language (chat still replies in the user's language if they write in another one).
- `lib/ui/i18n.tsx` keeps the `id` dictionary in code, but `I18nProvider` is fixed to `"en"` (a stored `"id"` preference is ignored, `setLang` is a no-op) and the Settings → Display language picker is hidden (`SHOW_LANGUAGE_PICKER = false`).

### Deployment
- Production: Vercel from branch `main`.

## Development Behavior

**Folder per metric (since 2026-12-08, `docs/OWNERSHIP.md`):** each metric has its own folder — `components/lead-time/`, `components/output/`, `components/productivity/`, `components/oee/`, `components/yield/` (+ `lib/lead-time/`, `lib/output/`, `lib/queries/<metric>.ts`, `app/api/...` routes). New code for one metric goes in that metric's folder, never back into `TacticalView.tsx` (tabs only) or a page file (pages only arrange components). Shared folders (`components/tactical/`, `kpi-cards/`, `ui/`, `charts/`, `lib/queries/shared.ts` + `trends.ts`, `lib/ui/i18n.tsx`, `chartConfig.ts`) are used by every metric — change them carefully and say so.

Before modifying code:
1. Read the relevant `docs/` document for the area you're touching.
2. Inspect the current implementation in the affected file.
3. Check whether the change conflicts with any documented rule above.
4. Make the smallest change that solves the problem — do not refactor surrounding code.
5. After a significant architectural decision, update the relevant `docs/` file.
6. Never rely on this conversation's history when the docs provide current information.

## Anti-Slop Rules

For all UI/design work in this project, read and follow:
- Core rules: `.claude/skills/antislop/antislop.md`
- UI depth: `.claude/skills/antislop/antislop-ui.md`
- Copywriting: `.claude/skills/antislop/antislop-copywriting.md`

Before starting any UI work:
1. Read the core antislop.md rules.
2. Ask the user: should antislop apply DURING or AFTER the work?
3. Do not start until the user answers.
