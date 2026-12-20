# Changelog — Control Tower Manufacturing

Derived from git log and conversation history. Most recent changes first.

---

## 2026-12-18

### Fixed
- Lead Time page: Scope (PO Created / Released), Basis (Gross / Nett) and Unit (Days / Hours) are clickable again — the `frozen` prop from 9602df0 had disabled them; "freeze" meant sticky.
- OEE shows no numbers because the Snowflake service user `WEB_CT_MANUF` has no access to `DATAMART.SMART_MANUFACTURE` (OEE stays on Snowflake by choice; grant requested). OEE queries now exclude blank factory rows with `COALESCE(FACTORY_ID, '') <> ''`; chat OEE uses `prodDate()` instead of `CONVERT_TIMEZONE`.
- "Rate limit exceeded" on the Overview: the general `/api/*` limit (120/min) was counted per IP, so everyone behind one office / proxy IP shared it, and one Overview load (Strategic + Tactical, twice in dev) already sends dozens of calls. Now counted per signed-in user (IP only without a session), 300/min.
- AI Summary no longer caches a summary written from a KPI response with failed queries (`_errors`) — it was showing "0 days / 0 pcs" for 5 hours. Cache keys `ai_summary_*_v9`.
- Lead Time / Output sticky filter: content no longer shows between the Header and the filter card; the bar is now a white band under the Header.
- Output page: the filter card now reloads every chart (the chart effects and `Fade` keys did not include the dims, and the FG trend route ignored them); the KPI cards and plant bar follow it too.

### Fixed (filter audit, all pages)
- Output page: KPI cards, Output per Plant, Bulk trend and the PO table ignored the filter card (routes decoded the dims key with `JSON.parse` instead of `dimsFromKey`). Caches `output-stats-v6`, `output-bulk-trend-v6`, `output-po-list-v4`.
- Lead Time page: Top 10 SKU and the scatter follow Days / Hours; any number of picked activities narrows the sunburst and Pareto (was: exactly one).
- Overview Tactical Lead Time: card and donuts follow the clicked plant row like the histogram and Pareto.
- OEE: a plant without IoT machines (e.g. J6) shows no OEE instead of the network value.
- Saved Header filters: a preset (YTD, This Month…) is re-resolved to today on reopen (`withFreshPresetDates`), on all four pages.
- Stale-response guards on the Lead Time histogram / Pareto and the Output trend, line table, mix, Pareto and PO table.
- Yield: Overview no longer applies hidden stage-only filters; Downstream clicks in a DIRECT / REFILL view keep that packing type in the order list (`pflow`, cache `yield-orders-v6`); Fade keys follow filters on trend, Pareto, Loss by product, plant card, box plot, Lead Time Pareto.

### Added
- Lead Time and Output filter cards stay at the top while scrolling (`components/ui/StickyFilterBar.tsx`).
- Output filter card: Finished Goods / Bulk toggle moved into the card; fields No. PO · Activity · Line category · Line · SKU group · SKU · Variant (as on Lead Time) + Brand · Material form. Activity / Line category = FG via the PO's lead time rows; locked on Bulk. Caches `output-options-v2`, `trends-by-*-v16`, `kpi-by-*-v24` (OEE source change).
- Loading states on every page (`components/ui/Loading.tsx`): first load = skeleton + spinner, refetch = old content at 45% + spinner, never "No data" while loading; filter dropdowns say "Loading options…" instead of "No match".

---

## 2026-12-17

### Added
- Yield filter options cascade: every field lists only the values that exist under the header filters (period, plant) and the other selected Yield filters of the same stage (e.g. plant J1 → only J1 lines, Brand WARDAH → only WARDAH categories / products); a field never filters itself. `/api/yield/options` takes the filters (`yield-options-v5`).
- Yield loss value in IDR: queries read the new `*_VALUE_IN_IDR` columns of `DETAIL_UPSTREAM_BULK_LOSS` / `DETAIL_DOWNSTREAM_BULK_LOSS` (total + per loss reason; YTD ≈ Rp 29.5 bn upstream, Rp 62.4 bn downstream). Yield page Unit toggle Tonnes / Kg / **IDR** — every loss amount in Rupiah (cards and prior period, sparklines, Where the bulk goes with the loss tree by value, trend columns, Loss Pareto and Loss by product ranked by value, order list + CSV column Loss (Rp)); in IDR mode every loss rate = Σ loss value ÷ Σ consumption value (consumption × the order's bulk price per gram) — cards, prior period, sparklines, trend line, plants, Pareto, Loss by product, loss tree; volume cards stay in tonnes. AI Summary, AI Risks and the card one-liners come in two versions — weight (Tonnes / Kg) and IDR (amounts = loss value, rates = value rates) — each with its own facts, number guard and cache entry. IDR also applies to every weight on the Yield page (consumption, delivered, ready for packing, samples, FG delivered, refill not consumed, bulk sisa = qty × bulk price per gram; avg overfill in Rp / pc; checks as share of loss value). Overview Strategic Yield Loss card and Tactical Yield section have a t / IDR toggle (card + Metric Trend share one state). Cache keys `yield-*-v7`. Overview: Yield Loss card footer "Rp … lost", Metric Trend Yield · Bulk loss t / IDR switch. Cache keys `yield-orders-v5`, `yield-breakdown-v3`.

## 2026-12-14

### Changed
- Yield filter card shows only the values of the open tab: Upstream = mixing lines, SFG order types, upstream consumption sources; Downstream = packing lines, FG order types, downstream sources; Overview = both. Line, order type and consumption source picked on a stage tab are stored stage-prefixed (`up:` / `dn:`, `stageValue()` in `lib/yield/yieldFilters.ts`) and filter that stage only; a value picked on Overview filters both.
- Yield feedback: Overview Strategic Yield Loss card has an AI one-liner (code-written cause, e.g. "Packing carries 70% of bulk loss"; shared, additive: `RegularKPICard` `oneLiner` → `KpiOneLiner` `text`); hover definitions on the Yield card, the Yield page cards, charts, filters and checks are bullet points (shared, additive: `InfoTooltip` text lines starting with "• " render as a list); Loss Pareto x-axis names wrap (up to 4 lines, full name on hover) instead of a rotated, cut label.
- Yield page aligned with the updated CT Manufacturing Reference artifact: MRP controller filter removed; **SKU group** filter (Upstream) and **Brand · Category · Subcategory · Format · Subformat · Variant · Product code · Product name** filters (Downstream) on the real datamart columns; **Loss Pareto** on Upstream and Downstream and **Loss by product** on Downstream (`/api/yield/breakdown`, real data — the artifact used placeholders); **AI Summary**, card one-liners and **AI Risks & Recommendations** on every tab (`/api/yield/insight`, number guard, code-written fallback). Yield API cache keys now carry every dim as one `dimsKey()` (`yield-*-v4`, `yield-orders-v4`, `yield-options-v3`).
- Yield charts aligned with the "CT Manufacturing Reference" artifact: **Loss rate by plant** is now a row layout (one bar column per stage / packing type on one shared scale, "no orders" where a plant has none, (Not set) last, All plants as a bold total row; hover = `LineTooltip` via `FloatingTooltip`, click = plant cross-filter); **Loss rate distribution per FG order** shows "DIRECT · n orders" above each 100% bar; Bulk loss trend legend adds how the line is computed (All = "rate = total loss ÷ upstream consumption", Downstream All = "DIRECT + REFILL"; also on the Tactical Yield section); Yield Tactical cards say "No prior period data" when there is no prior value.
- Overview Yield (CT Manufacturing Reference): Metric Trend "Yield Loss" → **Yield · Bulk loss** = the `/yield` Bulk loss trend (total loss columns + end-to-end rate line, Daily → Yearly, ClickHouse 2c; `YieldMetricTrend`, `YieldTrendChart bare`) instead of the `OLAH_SAP` XmR line; **Yield · Pack loss** added locked. Strategic Yield Loss card and the Yield page loss cards say "No prior period data" when there is no prior value (shared, additive: `RegularKPICard` `priorEmptyText` → `KpiPriorLine` `emptyText`; other cards unchanged).

---

## 2026-12-09 (later)

### Changed
- **Yield page rebuilt on the "CT Manufacturing Reference" design**: Bulk loss / Pack loss toggle (Pack loss = coming soon); per tab the reference metrics — Where the bulk goes (stage bar + loss tree with definitions), Bulk loss trend (loss columns + loss-rate lines, Daily → Yearly), Loss rate by plant with All plants, Consumption source mix, Loss rate distribution per FG order, Bulk sisa status, Orders needing a second look with **View POs** drawer (new checks: no consumption, more out than delivered, no actual netto), order list with server paging, search, sort and CSV export. Filters: MRP controller, Line, Order type, Consumption source, Packing type, Unit Tonnes / Kg. Removed from the first version: loss by reason bars, monthly loss by reason, top materials, loss by brand.
- Cards in the Overview formats: loss rates = Strategic card with Target ≤ 3% (`bulkLossStatus()`, `lib/kpi/alerts.ts`), weights / counts = Tactical card.
- Shared, additive: `RegularKPICard` optional `status` (target-based pill; prior line keeps the trend color), `TKpiCard` optional `hideStatus`; ClickHouse translator `DATE_TRUNC('quarter')` → `toStartOfQuarter`.
- ClickHouse executor (`lib/warehouse/clickhouse.ts`, all pages): retries a dropped connection (`ECONNRESET`, `UND_ERR_SOCKET`, …) up to 2 times. Queries are readonly; HTTP / query errors and the 60 s timeout still fail at once.
- Yield: the Bulk loss / Pack loss definitions show on hover of each toggle option (they are separate measures, not added up); the shared ⓘ and the "yield loss = bulk + pack" line are gone. Shared, additive: `SegmentedToggle` option `hint`, `InfoTooltip` `children` (hover target instead of the ⓘ).
- Yield: filter definitions (MRP controller, Line, Order type, Consumption source, Packing type) show on hover of each filter label, the ⓘ on the filter card is gone (shared, additive: `SelectField` `hint`). Bulk loss trend: value labels (loss in the column, rate above the point) and a left axis that no longer repeats ticks; Loss rate by plant: All plants row only with more than one plant; Downstream Consumption footer = DIRECT (FG) · REFILL (refill).
- **Overview Yield on real data (2c)**: Strategic Yield Loss card with Bulk loss / Pack loss toggle (`YieldKPICard`; bulk = end to end, (upstream + downstream loss) ÷ upstream consumption, target ≤ 3%; pack = No Data) and the Tactical Yield section (`YieldSection`: 4 Tactical cards, Bulk loss trend, Loss rate by plant, Open Yield page link; pack = coming soon). Both-stage helpers moved to `components/yield/yieldSummary.ts`; the weekly sparkline now carries week + consumption so stages add up week by week (cache keys `yield-upstream-v3` / `yield-downstream-v3`). Metric Trend "Yield Loss" and bulk loss alerts unchanged (2b).

## 2026-12-09

### Added
- **Yield page `/yield`** (bulk loss, from the "Bulk Loss Monitoring Dashboard" mockup): tabs Overview / Upstream / Downstream, Yield filter card (order type, input source, brand), cross-filter from charts to the material / brand table and order list. Source: ClickHouse `datamart__manufacture.detail_upstream_bulk_loss` / `detail_downstream_bulk_loss` (added to the table allowlist). Queries `lib/queries/yield.ts`, APIs `/api/yield/{upstream,downstream,orders,options}`, UI `components/yield/`, rules `lib/yield/`. Sidebar Yield links to it; middleware guards `/yield`; analytics report `yield`. Formulas: `docs/BUSINESS_LOGIC.md` → 2c.
- `scripts/checks/check-clickhouse-sql.ts` also translates every Yield query (both stages, filter card, every pick).

### Changed
- `DATE_ONLY_COLS` (`lib/queries/shared.ts`) includes `ACTUAL_FINISH_DATE` / `FG_ACTUAL_FINISH_DATE` (Date32, no production-day shift).
- `.env.example`: ClickHouse database names in lowercase (`migration__control_tower`, `datamart__manufacture`) as `docs/ARCHITECTURE.md` requires.

## 2026-12-07

### Changed
- Folders grouped by feature (no behaviour change): `components/{layout,overview,kpi-cards,lead-time,output,chat,monitor,charts,ui,analytics}`, `lib/{queries,lead-time,output,kpi,ai,notifications,auth,warehouse,risk-score,ui}`, `scripts/{checks,dev,risk-score,presentation}`. File names unchanged except `lib/alerts/teams.ts` → `lib/notifications/teamsCard.ts` and `lib/graph/teams.ts` → `lib/notifications/graphTeams.ts`. `lib/db.ts`, `lib/basePath.ts` and `lib/analytics/events.ts` stay put (platform rules, tracking skill). Tree: `docs/ARCHITECTURE.md` → Directory Structure.
- `lib/queries.ts` split into `lib/queries/` (leadTime, leadTimePage, output, productivity, quality, trends, meta + internal shared / outputRows); `index.ts` re-exports the same public names, so `@/lib/queries` imports are unchanged. Generated SQL byte-identical (754 distinct queries).
- Dependencies: next 16.4.6, @vercel/blob 2.9.0, overrides for cross-spawn, undici, zod, follow-redirects, toml (Trivy: 0 critical / 0 high).

### Removed
- Unused (imported nowhere): `KPICard`, `FilterPanel`, `RiskScorePanel`, `StackedBarChart`, `LeadTimeLinearGauge`, `lib/types.ts`, `lib/chat-history.ts`.

## 2026-12-04

### Changed
- Output FG / Bulk and Bulk Loss read the SAP tables `DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_FG_SAP` / `PRODUCTION_OUTPUT_OLAH_SAP` (ClickHouse `datamart__control_tower`, new optional `CLICKHOUSE_DB_DATAMART_CONTROL_TOWER`) instead of `DATAMART.MANUFACTURE.DATAMART_PRODUCTION_OUTPUT_FG` / `_OLAH`. Same columns; `CORRECTION_DATE` is the SAP posting date. Data starts 2026-01-05. Oct 2026: FG 44,984,300 pcs (was 44,265,804), Bulk 2,396,788 kg (was 2,351,111). Output / KPI / trend caches bumped.

## 2026-12-01

### Added
- Snowflake key-pair sign-in (`lib/snowflake.ts`): when `SNOWFLAKE_PRIVATE_KEY` is set (base64 of the `.p8`, or its PEM), the app signs in with `SNOWFLAKE_JWT` instead of the password; `SNOWFLAKE_PRIVATE_KEY_PASSPHRASE` for an encrypted key, optional `SNOWFLAKE_ROLE`. Password sign-in still works while the key is empty. Planned user: `WEB_CT_MANUF`.

## 2026-11-10

### Fixed
- Lead Time page blank on Kubernetes (ClickHouse Code 206 ALIAS_REQUIRED): the three queries that join Nett per PO onto `LT_TABLE` (`getLeadTimeByLineSku`, `getLeadTimeAnalysisStats`, `getLeadTimeAnalysisWeekly`) now alias it (`FROM ${LT_TABLE} lt`). `scripts/check-clickhouse-sql.ts` now fails on any joined subquery without an alias — the local ClickHouse accepted it, the cluster did not.
- E2E Productivity uses one formula everywhere: `QTY_KEMAS` ÷ (upstream + downstream manhour) per row, then average (`E2E_ROW_SQL` / `E2E_VALID_SQL`). Metric Trend, the AI plant drivers and chat still read `AVG(E2E_PRODUCTIVITY)` after the 2026-11-09 card change; they now match the card (Oct 2026: card 123.1, trend All plants 123.09). Caches: KPI v22, trends v12.

## 2026-11-06

### Fixed
- **Metric Trend follows the Productivity card toggle with the card's numbers** (Overview Strategic): the dropdown has one **Productivity** entry; the card's E2E / Mixing / Filpac toggle picks which one it shows (`productivityMode`), and the unit chip follows (pcs/mh · kg/mh · pcs/mh). Mixing and Filpac now use the card's rule (`getStageProductivity`: Σ qty / Σ manhour, kg/mh and pcs/mh) per week / month, with an exact "All plants" line, so Overall is no longer empty and the last point equals the card (checked on Snowflake, weeks of 19 Oct – 2 Nov). The chart no longer treats them as percentages. Trend cache v11.

## 2026-11-03

### Added
- **Dashboard access list** (Settings → Admin): admins choose *Everyone at Paracorp* or *Only people on the list*, add / remove people and other admins. Checked at sign-in and on every session read (removed people are signed out within 30 s); denied accounts see why on the login page. `ADMIN_EMAILS` still works and shows as server config. `lib/access.ts`, `/api/settings/access`.
- **Top Line by Output: Line filter** (multi-select with search, table header). Narrows the rows only: Header filters, FG / Bulk and the Output click filter still reach the table, and % Contrib stays a share of the whole section. Resets on FG / Bulk.

### Fixed
- **Lead Time per Line follows Gross / Nett** (filter contract audit): the bubble's lead time was always gross; `/api/lead-time/lines` now takes `metric` and the y axis shows the average gross or nett per PO of the line (SCI04 YTD: 16.48 d gross, 3.38 d nett). The SKU per Line table keeps the process time at the line.
- **Distribution histogram refetches on Refresh** (Lead Time page).
- **Blob store saves** (access list, Teams settings): every conditional write failed with "ETag mismatch" — the ETag now comes from `head()`, and a real conflict retries. Save errors in Settings → Admin are in plain words.

### Changed
- **Nett lead time redefined** (user definition): first Weighing → last Receive NDC minus WIP time; WAITING counts, PO is outside. POs without Weighing start at their first non-PO / non-WIP activity. Network YTD 5.03 → 2.34 d (J2 2.48, J4 2.59, J6 1.96, J1 1.85). One rule everywhere (`ltSplitSql` NETT_MIN, `ltNettPerPoSql`): card, plant / PO tables (columns add up to Nett), histogram, sunburst, Pareto, box plot, composition, Top SKU, scatter, line bubble, AI context, chat, Teams. Cache keys bumped (lead-time routes, kpi v17, AI summary v8, AI risks v4).
- **Sunburst centre has no total** (Lead Time page): the number read as a second average next to the Lead Time card. Zoomed into a group, the centre shows the group name and "‹ back".
- **Sunburst slice values are back** (time + unit inside each slice wide enough for the text), reverting the 2026-11-02 removal at the user's request.
- **Lead Time per PO** says which lead time its process columns add up to ("Process columns add up to Gross / Nett", like the plant table); the ⓘ no longer claims they can exceed the lead time.

## 2026-11-02

### Fixed
- **Top Line by Output empty on FG**: `/api/dashboard/output-line` ran the FG query but returned no response (the return was lost in 5e3f608 when the Bulk branch was added).

### Changed
- **Production day 07:00 → 07:00 WIB.** Every date filter, Header preset and week / month bucket counts a timestamp before 07:00 in the previous day, so weeks start Monday 07:00 (`lib/productionDay.ts`). "Today" before 07:00 still shows the previous day. Output is unchanged: its `CORRECTION_DATE` has no time.
- **Output FG breakdowns read the FG datamart.** Per line, brand, variant, SKU group, top SKU, form, SKU & PO counts and the Output trend (Overview and Tactical) read `DATAMART_PRODUCTION_OUTPUT_FG` on `CORRECTION_DATE` (`fgRows()`), the same rows as the card, so every breakdown adds up to the card total. Fixes the per-line chart, which counted a PO on every line of its route (LWO01 = 224 M pcs YTD vs 349 M total) and now shows filling / packing lines; rows without a line show as "(Not set)".
- **Output plant = the plant of its form** (LIQUID → J2, SEMISOLID → J4, POWDER → J1, J6), since the datamarts have no PLANT column. Plant filter, Output per Plant donut (replaces the Output per Form donut, which showed the same split), Metric Trend By plant (FG and Bulk) and the AI plant drivers all use it and add up to the card. Before, plant came from the FG process order in the lead time data (FG ~1%, Bulk ~0.4% of kg unmatched).
- **Lead time breakdown adds up.** Plant table, PO table and sunburst share one split (`ltSplitSql`): gross time goes to the activity that started last, nett = NET_LEADTIME of the nett rows, so the process columns add up to Gross LT / Nett LT (J2 YTD was 24.93 d of groups vs 15.75 d gross). The plant table follows the Gross / Nett toggle. Sunburst slices no longer show values.
- **Output follows the plant filter** (FG and Bulk card, sparklines, Tactical Output) through each row's FG process order.
- **Tactical Output FG / Bulk**: every Output visual switches to Bulk (kg) — total + achievement vs theoretical kg, SKU & PO, per plant / form, trend with theoretical kg, per mixing line with theoretical + gap, per brand / variant, top bulk SKU. Mini cards and donuts now follow the Output click filter (`/api/dashboard/output-stats`).
- **Output tooltips**: the Output KPI card shows the exact FG and Bulk values (and prior period) on hover; the brand / variant treemap, trend and SKU table show full numbers.
- **AI Summary** cites Bulk kg next to Released FG (the prompt's "yield/bulk/pack loss" exclusion made the model skip bulk). Cache `ai_summary_*_v7`.
- CLAUDE.md: **Filter contract** rule for every new or changed visual; open gaps in `docs/KNOWN_ISSUES.md`.
- **Metric Trend chart, Output**: follows the Output card's FG / Bulk toggle (Bulk = kg per plant via the batch's PO, "All plants" = the card total); tooltip shows full numbers with thousand separators (incl. Mean / UCL / LCL).
- **Filter contract gaps fixed.** Tactical Lead Time: card trend / sparkline / PO count and both donuts follow PO Created / Released and Gross / Nett (`/api/lead-time/analysis`); the Pareto too. Lead Time page: Pareto, box plot, composition, Top SKU and scatter follow Scope and Basis, all on the `ltSplitSql` split, so VA + NNVA + UNVA and the Pareto bars add up to the lead time; Lead Time per Line follows Scope (was always PO Released); Pareto and scatter refetch on Refresh; the page opens on the saved Header filters and the Monitor button keeps them. AI Risks cache key includes the dates. "PO & approval" on the Lead Time card uses the gross split of the PO stage.

## 2026-11-02 (merge)

### Changed
- **GitHub `main` and GitLab `staging` merged into one tree.** Staging's "Sync from GitHub main" merges had kept staging's files only, so staging never got Next.js 16.4.3, the session-based admin gate, the KPI failure banner or the Settings data-source status, and `main` lacked the Kubernetes staging work (base path, CSP nonce, CSRF guard, Kong sign-in fixes, ClickHouse fixes). Conflicts took the stricter side: Teams alerts rebuilt on the server **and** recipients from server settings only (client-sent recipients ignored, also for admins); no Microsoft token in the session; `session.user.isAdmin` from `isServerAdmin()`.

## 2026-10-28

### Fixed
- **"Last sync" 7 hours in the future on ClickHouse**: ClickHouse returns `LOAD_TIMESTAMP` as WIB wall-clock without an offset (Snowflake adds `+0700`), and the server read it as UTC — the header showed "0s ago" and a load time 7 hours ahead. `/api/dashboard/etl` now reads an offset-less timestamp as WIB.
- **Sign-in on Kubernetes (Kong)**: the session cookie no longer carries Microsoft's access + refresh tokens. Their ~5-8 KB of `Set-Cookie` overflowed Kong's response-header buffer, so the sign-in callback failed with a 502 or, after Kong's retry, `AADSTS54005` (code already redeemed). The cookie now holds identity only; sessions last 7 days from sign-in, absolute (`authAt` + `isSessionFresh()`; next-auth's own expiry slides). Sessions issued before this change are rejected once (sign in again) — this also stops old sessions flagged with a failed refresh from being revived. The Teams sender is connected through a fresh Microsoft sign-in started from Settings; the marker cookie is an HMAC bound to the clicking admin for 10 minutes (`lib/senderMarker.ts`), and `lib/auth.ts` stores the refresh token server-side. Interactive Teams sends use the connected sender / app token / `TEAMS_REFRESH_TOKEN`, no longer the user's own token, and `/api/auth/session` no longer hands the Graph access token to the browser.
- **Output per Brand / Variant and Top SKU failed on ClickHouse** (`/api/dashboard/output-mix` 500, Code 215): `getOutputMix()` wrote `COALESCE(GRP, '(Not set)') AS GRP … GROUP BY COALESCE(GRP, …)`; ClickHouse reads `GRP` in the GROUP BY as the alias, Snowflake as the column. The inner column is now `GRP_RAW`.

## 2026-10-27

### Added
- **Kubernetes staging** at `https://poros-staging.paradev.io/ct-manuf` — the shared dashboard host, one path per app (same pattern as affiliate-analytics). One container (Next.js serves pages, API and SSO). `.gitlab-ci.yml` uses the infra `k8s-monorepo-service` component; Ingress + ConfigMap in the infra repo; production stays on Vercel.
- **Base path** (`NEXT_PUBLIC_BASE_PATH`, build arg): `basePath` in `next.config.mjs`, `withBase()` in `lib/basePath.ts` on every raw `fetch`, `<a href>`, `<img src>` and next-auth `callbackUrl`. SSO callback under it: `/ct-manuf/api/auth/callback/azure-ad`.

### Changed
- **Security (shared host)**: page CSP moved to `middleware.ts` with a per-request nonce + `strict-dynamic` (was `script-src 'unsafe-inline'`); `/api/*` answers with `default-src 'none'; sandbox`; next-auth cookies renamed `ct-manuf.*` and scoped to the base path; sign-in redirects only return into this app (`safeRedirect`, check: `npx tsx scripts/check-base-path.ts`); `/lead-time` and `/monitor` get the server-side session check `/dashboard` had. One-time effect: everyone signs in again (cookie rename).
- **Dockerfile**: uid 1000 (`node`), `HOSTNAME=0.0.0.0` re-set at start (Kubernetes overrides it with the pod name), `NEXT_PUBLIC_BASE_PATH` build arg.
- Teams card links built from `NEXTAUTH_URL`'s origin + base path (`dashboardUrl()`).
- **OpenPanel on Kubernetes**: `NEXT_PUBLIC_OPENPANEL_CLIENT_ID` is a Docker build arg, filled by CI from the variable `OPENPANEL_CLIENT_ID_STAGING` (staging's own OpenPanel project); empty = tracking off. Scroll-depth report names strip the base path (`AnalyticsBoot.reportFromPath`).
- **Security review fixes**: `/api/notifications/teams` rebuilds alert text on the server (`alertsFromKpi(getKpiSnapshot())`) and takes only alert ids from the browser — any signed-in user could send arbitrary card text (links) from the company sender; client-sent recipients are admin-only. `/api/notifications/teams/test` is admin-only. Non-GET `/api/*` (except `/api/auth`) must carry an `Origin` matching the host — CSRF guard, because every `*.paradev.io` site is same-site. `/api/chat` keeps only `user` / `assistant` turns, ≤ 4,000 chars each. CSP `connect-src` trimmed to self + OpenPanel.

### Fixed
- Avatar menu "My profile" / "Settings" pointed to `/settings`, which does not exist — now `/dashboard/settings`.

## 2026-10-14

### Changed
- **KPI card layout** (Overview Strategic + Strategic Monitor, user request, reference = Output card): label + ⓘ definition tooltip · toggles right · value · target line on its own row ("Target not defined" for Output / Productivity / Energy / Lead Time nett) · status as a pill · "↑ x% vs prior period" row · sparkline bottom-right · AI one-liner (AI tag kept) · footer "Open page →". Shared blocks in `components/ui/KpiCardParts.tsx`; spec in `docs/UI_UX.md` → KPI Card standard.
- **Status labels unified** on every KPI card: On Track / At Risk / Off Track (was Up / Declining / Down on trend cards, Above Target on Lead Time) — Overview, Strategic Monitor, Tactical view and Lead Time page. No-data cards (OEE, Yield Loss, Energy) keep every row of the standard.
- **Metric Trend header**: metric pills and the Weekly / Monthly toggle became dropdowns (`ToggleSelect`) in one row with Overall / By plant; the unit pill shows the unit only. Lead Time page trend uses the same Weekly / Monthly dropdown.
- **Lead Time sunburst**: time value inside each slice with "days" / "hours" below it (hidden on narrow slices).
- **Distribution histogram legend** (Tactical + Lead Time page) shows the Mean value and the Mean ±1σ range; the PO table scroll area is 280px, the histogram plot height.
- **Lead Time Distribution** restyled to the user's reference: slate boxes with navy outline, short median dash, whisker Min → P90 (was min → max), log-like y axis with title, slanted labels, amber hover band; statistics table with navy labels, bold Median, red Maximum, muted PO count and a linked hover column; dark tooltip with a 2-column stat grid and the Focus stat outlined (documented exception to `LineTooltip`). Mean dot removed from the chart (still in the table and tooltip). Toggle labels Par / Seq → Pareto / Process order.
- **Lead Time page: distribution per PO + PO table** (Analysis tab, below the box plot): the Tactical histogram (moved to `components/leadtime/LeadTimeHistogram.tsx`, now honours the page filters) and a sortable "Lead Time per PO" table (`/api/lead-time/po-list`, `getLeadTimePoList`); clicking a bar filters the table to that bin. Bins match the SQL exactly (checked: 20,509 POs, every bin equal).
- **Lead Time page bottom**: lead time per plant table (reused from Pareto), "Lead Time per Line" bubble chart (process time at the line vs PO count, bubble = released pcs, mean quadrants, Mixing / Filling Packing) and "Lead Time SKU per Line" table; clicking a bubble filters the table to that line. `ToggleSelect` menus scroll when long.
- **Output KPI card value in millions**, 2 decimals ("284.80 million pcs", Bulk "million kg"; i18n `unit_million`, "juta" in Indonesian) instead of the full number.
- **Header live indicator** counts up from the last data load (`LOAD_TIMESTAMP`): "Last sync" over "14m 32s ago", exact time on hover; the hourly auto-refresh is unchanged.
- **Sparkline click → trend chart**: clicking a KPI card sparkline switches the trend chart tab to that KPI (Overview also scrolls to it).

## 2026-10-13

### Changed
- **Chart transitions**: Lead Time sunburst drill-down tweens slice angles (450 ms; legend + centre fade); histogram and Pareto fade on unit / view changes too; plant table fades on Group Process / Process (`ChartCard` `fadeKey`). Rule in `docs/UI_UX.md` → Chart transitions.
- **Line chart standard consolidated** (`docs/UI_UX.md` → Standard Line Chart): building blocks, look, card, interaction, motion and loading, sparklines, SPC, checklist, anti-patterns — matched to the code (curve is `linear`, not monotoneX; one hover point from `currentPoint`; label `slate-500`). Lead Time card sparkline switched to `linear` like the others. `CLAUDE.md` and the `StandardLine.tsx` header point to it.
- **Line chart hover: one point only** — on the line under the cursor at the hovered x (was one point per series); tooltip unchanged.
- **Line charts draw in left → right** (`LineDraw`, all trend charts + KPI sparklines); Nivo spring morph off (`animate: false`); Weekly ↔ Monthly keeps the old chart dimmed while loading, then the new lines draw in.
- **"AI" tag in a Paragon Blue box on every card** (`AiTag` in `components/ui/KpiOneLiner.tsx`): KPI one-liners (Overview, Strategic Monitor) and the Lead Time card note use the same white-on-navy label.
- **Lead Time card note: AI draft** — the page sends the variables it shows (median, P25–P75, target and gap, PO buckets, change vs prior, largest group process); `/api/lead-time/note` (`lib/leadTimeNote.ts`) has the AI write 1–2 sentences and accepts it only when every number in it is one of those variables; otherwise the code-written note stays. Shown with the "AI" tag; cached per set of variables. AI completion helper moved to `lib/aiComplete.ts` (Teams cards use it too).
- **Overview Tactical Lead Time gauge follows the PO Created / Released toggle** — counts come from the network row of `/api/lead-time/stages` (`getLeadTimeByPlant` returns ONTIME_N / ATRISK_N / LATE_N, cache v8); before, the gauge was always PO Released while the card value followed the toggle. Same counts as the Lead Time page gauge (YTD Created 10,557 / 1,426 / 8,415).
- **Resolution (Daily / Weekly / Monthly) hidden** from the filter bar (`SHOW_RESOLUTION = false` in `Header.tsx`; state and logic kept).
- **InfoTooltip**: labelled `rows` format (label column + text) for long rules; opens below the icon when it would not fit above (measured before showing) — all info tooltips.
- **Lead Time card gauge = Overview Tactical gauge** (`LeadTimeGaugeBar`: POs on time / at risk / late, gross only, follows Scope) + "N PO completed" and "PO & approval" lines; position bar removed. Sunburst card: less padding, compact scrollable legend (max 220 px) so zooming into WIP keeps the card size.
- **Lead Time page rebuilt** (user design): title · Lead Time filter card (Scope · Basis · Unit · No. PO · Activity · Line category · Line · SKU group · SKU · Variant) · tabs Analysis (Lead Time card with position bar, composition, Group process and process sunburst, trend) / Pareto (Pareto lead time + breakdown per plant) / Ranking (Top 10 SKU + scatter). Old Strategic / Tactical / Operational views and their mock data removed. New: `lib/leadTimeFilters.ts`, `ltWhere()` / `ltBinds()` in all 17 lead time queries, `/api/lead-time/analysis`, `/api/lead-time/options`, `components/leadtime/*`, `components/ui/FilterField.tsx` (shared filter field styles + searchable `SelectField`; Header now imports them), `PROCESS_GROUPS` in `lib/leadTimeStages.ts`. Existing lead time routes take the dimension filters (caches bumped).
- **Cross-plant POs belong to their last plant** (user decision): all lead time SQL reads `LT_TABLE` (`PLANT` = plant of the highest `ACTIVITY_SEQUENCE`), incl. `/api/chat` and `/api/risk-score`. Plant rows now add up to the network and the plant filter keeps whole POs. ClickHouse translator: `* EXCLUDE (…)` → `* EXCEPT (…)`. All lead time caches bumped (kpi v13, trends v7, stages v6, distribution v5, charts v10, scatter v4, trend v2, risk-score v2).
- **Lead time breakdown per plant: Group Process / Process views** — columns Plant · Gross LT · Nett LT · process · On-time (Plant, Gross, Nett sticky on horizontal scroll). Group Process = 6 groups: PO · Weighing (TIMBANG) · Mixing (OLAH + CUCI OLAH) · Filpac (KEMAS 1 + KEMAS 2 + CUCI KEMAS) · Receive NDC · WIP. Process = one column per activity under its group, `ACTIVITY_SEQUENCE` order; WIP = 5 largest (network) + "Others (n processes)"; "N of M processes" picker hides columns. Cell = activity net time ÷ plant POs; red tint vs network kept; headers stay navy / light blue. `getLeadTimeByPlant` stage rows are per activity (+ sequence); `/api/lead-time/stages` returns `plants[].activities` and `activities` meta (cache v5). `activityLabel()` in `lib/leadTimeStages.ts`. Duplicate "Lead Time by Plant" wrapper title removed.
- **Tactical Pareto Lead Time**: Seq now follows `ACTIVITY_SEQUENCE` (process flow 1–45, each WIP right after its activity; was `MIN(ACTIVITY_ID)`, which put every WIP at the end — all WIP have id 99). Process mode rotates the x-axis names −35° so all show; axis names gray `#667085`. `getLeadTimeByStageCategory` returns `MIN_SEQUENCE`, `/api/lead-time/charts` `sequence` (cache v9).
- **Overview Tactical section tab bar is minimal** — text tabs on the page background, navy underline on the active tab, locked tab = muted text + "Soon"; Tactical content now lines up with the filter fields (no double side padding).
- **AI Summary and the KPI alert bar show only on Overview Strategic** (not Tactical); the chat is on every page, now also Settings. Teams auto-send of critical alerts is unchanged.
- **Sidebar menu can be hidden** — button left of the logo; the logo block stays in the top-left corner (moves into the Header top bar / Settings corner while hidden), so the top bar is unchanged; remembered across pages (`ct-sidebar-collapsed`).
- **Filter bar = labelled fields** (Overview + Lead Time): PERIOD · START DATE · END DATE · PLANT · RESOLUTION + Apply →; dates always visible, editable only for Custom Range.
- **Overview Tactical: Lead Time toggles next to the section title** — PO Created / Released (moved out of the Header), new Days / Hours (all Lead Time visuals) and Gross / Nett (card + histogram). `getLeadTimeDistributionBins(…, metric)` + `metric` param on `/api/lead-time/distribution` (cache v4); nett histogram mean = KPI nett (YTD 5.02 d).

## 2026-10-12

### Fixed
- **Tactical Lead Time card ≠ "Lead time distribution per PO" mean** (YTD 15.82 vs 15.91 d): the card read the network row of `getLeadTimeByPlant`, which grouped per (plant, PO) and dropped ~167 POs made in one plant and packed in another. Network row and the Overview trend "All plants" line are now computed per PO. Caches `lead-time-stages-v4`, `trends-by-*-v6`. Plant attribution of those POs is still open (`docs/KNOWN_ISSUES.md`).
- ClickHouse translator: `x::TIMESTAMP → toDateTime(x)` (used by the "Today" period since `dfb645b`).

## 2026-10-06

### Changed
- **Teams summary → friendly story format** (user request): greeting · 2–3 sentence story · 3 emoji KPI bullets · focus line, AI returns JSON from facts computed in code, template fallback. Single-plant recipients get their plant vs the network (FG per plant from `CT_MANUF_TRENDS`). New `check:` cause (tiny-share plant driving most of the E2E change → data check). Settings: username-only recipient input (`@paracorpgroup.com` fixed), autosave with Unsaved changes status.
- **Teams alerts: Adaptive Card + AI narrative** instead of an HTML bullet list — header (severity · KPI, message, plant · period · time), facts (value vs target, main driver stage), "Why and what to do" (2 AI sentences from the KPI snapshot), Open dashboard button. Same card for the Graph DM and the legacy webhook. Fixed: AI recommendation was never sent on the Graph path; lead-time increase was colored green; % change shown twice. KPI query + cache moved to `lib/kpiData.ts` (`getKpiSnapshot()`), so the Teams route reads the same snapshot. `withRecommendation` removed; senders pass startDate/endDate.
- **Overview KPI cards show only the toggled value** — secondary row removed from all 6 cards (Lead Time Gross/Nett, Output FG/Bulk + footer "Bulk:/FG:", Productivity Upstream · Downstream, OEE OPE, Yield Loss Bulk · Pack, Energy prior period). Now the KPI card standard: `showSecondary` on `LeadTimeKPICard` / `OutputKPICard` defaults to `false`; Strategic Monitor follows it too.
- **KPI card AI one-liners state a cause, not the card's numbers** — `cardCauses()` (`lib/kpiNarrative.ts`) computes one cause per card: Lead Time = largest stage + share of gross lead time; Output / Productivity = plant driving the Released FG / E2E change (new `getPlantDrivers()`, All Plant only; FG per plant from `CT_MANUF_TRENDS` — shares only, its total runs ~10% above the card; falls back to level share when the prior period has no CT data, e.g. YTD). KPI cache `kpi-by-*-v10`, AI Summary cache `ai_summary_*_v6`.
- **Overview trend tabs follow the KPI cards**: Lead Time · Output · Productivity (new E2E trend query, XmR) · OEE · Yield Loss · Energy (locked). OPE and RFT tabs removed (code kept). `TREND_KPI_OPTIONS`; trend cache `v5`. Stale trend responses are ignored when the tab changes.
- **Control charts: out-of-limit points are red only on hover** (no resting red dots); Lead Time card stage bars and dashboard loading spinner moved to navy `#1E4076`.
- **Overview trend: every metric is a control chart with Overall / By plant** — Laney P′ for Lead Time and RFT, XmR for Output, OEE, OPE, Yield Loss; same red out-of-limit dots / labeled limits as Lead Time; other points only on hover. Trend cache `trends-by-*-v4`. Trend SQL returns an exact "All plants" row (GROUPING SETS); RFT also returns N + count. Yield Loss By plant locked. Output Y axis compact (8.29M).
- **Fixed: Yield Loss trend + sparkline queries** used a non-existent column `BULK_LOSS_QUANTITY` (Snowflake error); now the documented formula `ABS(Σ theoretical − Σ realization) / Σ theoretical × 100`.
- **KPI Card standard rewritten** in `docs/UI_UX.md` to match the current cards (anatomy diagram + rules); `KPICard.tsx` marked legacy.
- **Brand blue → navy `#1E4076`** (ParagonCorp design reference) — every use of `#215AA8` and its tints across app, charts, Tailwind `brand-*` scale and docs: `#215AA8`→`#1E4076`, hovers `#1A4886`/`#1B4B8C` and dark text `#143665`→`#16305C`, tints `#D3DEEE`/`#E9EFF6`/`#EAF0F8`/`#EEF3FA`→`#EEF4FB`, tint borders `#A6BDDC`/`#D5E0EF`→`#C3CEE3`, highlight outline rgba(33,90,168)→rgba(30,64,118). Only the blue changed; status colors unchanged.
- **AI Summary on Paragon Blue** — `#215AA8` background, white text and white underlined KPI numbers (Overview + Strategic Monitor).
- **Overview: PO Created / PO Released toggle moved to Tactical** — the Header basis toggle now shows only in the Tactical view and drives Gross LT + On-time in "Lead time breakdown per plant" (`getLeadTimeByPlant(…, basis)`, `basis` param on `/api/lead-time/stages`, cache `lead-time-stages-v3`). The Strategic Lead Time card is fixed to PO Created.
- **Overview TrendChart, Lead Time: Laney P′ chart of % PO > 13 days** — point on every period, UCL/LCL per point from its PO count (Laney σz), view toggle Overall (default, one line, limits always shown) / By plant (one All plants band; legend hover shows that plant's own limits), red dot outside limits. Trend query returns `N` + `LATE`; cache `trends-by-*-v3`. Legend hover now isolates on the Overview too.

### Added
- **Scheduled Teams summaries + per-recipient schedules** — Settings → Microsoft Teams: per recipient plant, alerts (Off / As they happen / Daily digest + time), summary (Off / Daily / Weekly + weekday, time, Last 7 days / Last 30 days / Year to date); Sender card ("Use my account", framework for a service account); test alert / test summary buttons. Summary card = alert card shape (KPI facts + active alerts, main drivers, 3-sentence AI "What it means"). New: `lib/notifications/` (store on Vercel Blob or file, WIB schedule math, delivery), `/api/cron/notifications` (Bearer `CRON_SECRET`; `vercel.json` cron 07:00 WIB daily), `/api/settings/teams/sender`, `alertsFromKpi()`. Alerts now go only to recipients of the plant they fired for and are deduped per recipient. `@vercel/blob` added; the store is detected by `BLOB_STORE_ID` (Vercel OIDC) or `BLOB_READ_WRITE_TOKEN`.
- **AI one-liner on KPI cards** — Lead Time, Output and Productivity (E2E view) cards show a one-line AI insight as their own bar below the status row (`KpiOneLiner`). Generated in the same AI Summary call (`[[CARDS]]` block after the paragraph, ≤ 12 words each), cache `ai_summary_*_v5`; also on the Strategic Monitor.
- **Apply button for filters (all pages with the Header filter bar: Overview, Lead Time)** — period / plant / date range / data level are a draft until Apply; Discard reverts; invalid custom range blocks Apply. Header takes `initialFilters`, fixing the Overview header showing YTD · All Plant while restored filters were active.
- **Productivity card toggle E2E / Mixing / Filpac (real data)** — `getStageProductivity()`: Mixing kg/mh from `CT_MANUF_OLAH` (RELEASE_BULK once per SFG / Σ MANHOUR), Filpac pcs/mh from `CT_MANUF_KEMAS` deduplicated per `ACTIVITY_ID` (KEMAS has one row per operator). Value, prior-period trend and weekly sparkline per view; KPI cache `kpi-by-*-v9`.
- **OEE card toggle OEE / OEE SKU** — OEE SKU is locked (`locked` option on `SegmentedToggle`); OEE still has no data.

---

## 2026-09-27

### Added
- **Overview Tactical: "Lead time per stage" actual vs standard (real data)** — new `LeadTimeStageStdChart.tsx` above the KPI table. Horizontal bars = days per PO per `POSITION` (single color), tick = standard from `ACTIVITY_LEADTIME_STD` (minutes per row; only TIMBANG / OLAH / CUCI OLAH have usable values), sorted by process sequence (`STAGE_ORDER`), with WIP always last in this chart. "Open stage detail" goes to `/lead-time`. New query `getLeadTimeStageVsStd()` + route `/api/lead-time/stages` (cache `lead-time-stages-v1`), fetched only while Tactical is open.
- **Overview Tactical: "Lead time breakdown per plant" table (real data)** — new `LeadTimePlantTable.tsx` below the stage chart. Rows = Network (ROLLUP) + each `PLANT`; columns = Gross LT · days per PO per stage (same columns/order as the chart, grouped Upstream / Downstream, WIP last) · Nett LT · On-time. Red cell = plant above the network value for that stage (tint up to +30%), explained in the info icon. On-time = % of POs with gross ≤ 13 days (the Lead Time target — no due-date column exists). New query `getLeadTimeByPlant()`; `plants` + `targetDays` added to `/api/lead-time/stages` (cache `lead-time-stages-v2`). Waterfall toggle from the mockup not built yet.
- **Overview Tactical: old KPI table removed** — the Tactical view is now the stage chart + plant breakdown table only. Plant table header: Paragon Blue group row, light-blue stage row.

---

## 2026-09-26

### Security
- **SQL injection fix in `lib/queries.ts`** — `plantWhere()` interpolated the plant string into SQL; it now emits `AND PLANT = ?` with values from `plantBinds()`, appended after the date binds. The raw `startDate`/`endDate` interpolation in `getLeadTimeTrend`, `getTrendsData` and `getTrendKPIByPlant` is now `BETWEEN ?::DATE AND ?::DATE`. Results unchanged.

### Changed
- **Fix (production): Overview trend chart squashed + AI Risks shorter than local** — Row 3 grid now `shrink-0` (taller KPI rows made the flex column squash the 420px row). `/api/ai-risks` and `/api/chat` get `maxDuration = 60` (Vercel default limit cut the streamed answer short); AI Risks caches only complete answers and ignores incomplete cached ones.
- **Lead Time Strategic: mock charts removed** — Top 5 / Bottom 5 SKU by volume tables, On-Time PO Trend and Lead Time Pareto per SKU (static mock) are no longer rendered; components kept for reuse. The page now ends with "Top 10 SKU by lead time".
- **Lead Time page: "Top 10 SKU by lead time" chart (real data)** — below "Lead time per stage". New `LeadTimeTopSkuChart.tsx` + query `getLeadTimeTopSku()` (SKUs with ≥5 POs, info icon explains). Toggle Composition (stacked VA/NNVA/UNVA share of average gross) / Range (P10–P90 + average). `topSkus` added to `/api/lead-time/charts`, cache key `v6`.
- **SKU scatter: lower bound removed** — `getLeadTimeBySku()` now keeps SKUs with fewer than 100 POs (was 10–99); subtitle and info icon updated, `/api/lead-time/charts` cache key `v5`.
- **Lead Time page: "Lead time per stage" Pareto on real data** — replaces the mock "Lead Time per Stage" chart. Stacked VA/NNVA/UNVA bars per `POSITION` (days per PO), sorted descending, cumulative-% line, category filter and Stage / Stage + WIP toggle, auto insight line. New query `getLeadTimeByStageCategory()`, `stages` added to `/api/lead-time/charts` (cache key `v4`), new `components/dashboard/LeadTimeStageChart.tsx` and `lib/leadTimeStages.ts` (English stage names, also used by the trend legend). Mock `StageGroupChart` code kept, not rendered.
- **Number format** — `formatThousands` now uses `en-US` (1,234,567) to match the English UI.
- **Overview KPI cards: 3 per row** — rows 1 and 2 now `grid-cols-3` (was 2 + 4). Row 1: Lead Time · Output · E2E Productivity; row 2: OEE · Yield Loss · Energy. All six use the regular card style: `LeadTimeKPICard` / `OutputKPICard` gained a `compact` prop (padding, gaps and sparkline × 0.8; fonts stay regular; style unchanged) and the other four moved from `LiteKPICard` to the new `components/dashboard/RegularKPICard.tsx` (same style as `OutputKPICard`). No calculation changes. `LeadTimeKPICard` gained `showBreakdown` (default `true`); Overview passes `false` so all six cards share one height — the breakdown code stays for reuse on other pages.
- **Line chart standard locked** — the minimal-modern style in `components/charts/StandardLine.tsx` is now the official line-chart standard (like TONES for KPI cards): rules in `CLAUDE.md`, full spec + build checklist + anti-patterns in `docs/UI_UX.md` → Standard Line Chart. Tooltip sub-lines (Mean · UCL · LCL) 9.5px, no wrap. Outdated dark-tooltip theme notes removed.
- **All UI copy switched to English** (user request) — every page, Settings, alert messages (`lib/alerts.ts`), AI chat labels/quick actions, AI model picker, email + Teams notification templates, notification API errors, print-block message. AI Summary prompt now asks for English (cache key bumped to `ai_summary_text_en`); AI Risks and Teams AI recommendation prompts ask for English; chat defaults to English but replies in the user's language if they write in another one. `lib/i18n.tsx` keeps the `id` dictionary but `I18nProvider` is fixed to `"en"` and the Settings → Display language picker is hidden. Notification timestamps use `en-GB`. Chat follow-up parsing now also matches the English "Want to explore further?" header.

---

## 2026-09-25

### Changed
- **Line charts redesigned (minimal-modern)** — Overview `TrendChart` and Lead Time trend share the new look via `components/charts/StandardLine.tsx`: smooth 2px lines, dashed hairline grid, light tooltip card, dot legend, solid hover points; Overview SPC shaded band removed, UCL/Mean/LCL kept as hairline markers. Calculations and chart sizes unchanged. `d3-shape` added as a direct dependency. Legend moved below the plot (9.5px); Lead Time "Total" series now Paragon Blue.
- **Standard line chart** — `components/charts/StandardLine.tsx` (`LINE_THEME`, `LINE_DEFAULTS`, `LineTooltip`, `LineLegend`, active point/line layers) extracted from the Overview `TrendChart`; `SERIES_COLORS` (8, validated) + overflow/total colors added to `lib/chartConfig.ts`. Overview `TrendChart` refactored onto it (no visual change). Lead Time trend rebuilt from scratch on it as `components/dashboard/LeadTimeTrendChart.tsx`; `LineChartCard` shell + `evenWeekTicks()` + SPC helpers (control zone, UCL/Mean/LCL markers, tooltip limits) added to the standard; used by Overview only — Lead Time trend has no UCL/LCL.
- **Sidebar redesign** (`components/dashboard/Sidebar.tsx`)
  - English labels, grouped nav: Overview · Alert Center | Lead Time · Output · Productivity · Yield · Energy · OEE · Root Cause Analysis | Reports · AI Fusion (BETA); footer Settings · User Management · Guide · Sign Out.
  - Items without a page look normal and respond to hover but do nothing on click (previously Output/Productivity/OEE/Energy linked to 404s).
  - Alert Center badge shows the live alert count (`computeAlerts()`).
- **Lead Time page: Strategic KPI cards on real data**
  - Replaced the 3 mock Strategic cards with 5 `LiteKPICard`s: Lead Time · Value-Added · Necessary Non-Value-Added · Waste · Potential Saving.
  - New query `getLeadTimeComposition()` in `lib/queries.ts` — per-PO `SUM(NET_LEADTIME)` by `ACTIVITY_CATEGORY` (VA/NNVA/UNVA) plus UNVA-WIP, averaged across POs.
  - `/api/dashboard/kpi` now returns `leadTime.composition` (current, previous, trend); cache keys bumped to `v3`.
  - New Strategic charts below the cards: **Tren lead time** (weekly, Total + per `POSITION`, click legend to toggle) and **Lead time dan jumlah PO per SKU** (scatter, canvas). New API `/api/lead-time/charts`, queries `getLeadTimeWeeklyByPosition()` + `getLeadTimeBySku()`, new dependency `@nivo/scatterplot`.
  - Lead time trend: plain lines, points only on the hovered week. SKU scatter limited to SKUs with 10–99 POs (info icon explains). Trend chart restyled to match the Overview TrendChart (hover-to-isolate legend, dark tooltip). All Lead Time page copy switched to English.
  - Filters come from the Lead Time page's own Header filter row (period, custom dates, plant); plant list loaded from `/api/dashboard/plants` (previously hardcoded "Plant 1 / Plant 2 / NDC", and filter changes were ignored).
  - VA / NNVA / Waste / Potential Saving moved to a dedicated `components/dashboard/LeadTimeCategoryCard.tsx`: fixed green / amber / red / green, "% dari total" context line, description, info tooltip, monthly-average sparkline (`getLeadTimeCompositionMonthly()`); cache keys bumped to `v5`. Lead Time card stays `LiteKPICard`.

---

## 2026-09-16

### Changed
- **Monitor: fix layout density for Strategic and Lead Time views** (`e065582`)
  - Strategic: removed `max-h-[260px]` cap from charts row — charts now fill all remaining viewport height.
  - Lead Time: restructured to mirror Strategic layout density — VA/NNVA/UNVA breakdown moved to a compact `shrink-0` stat row; stage chart and Top 5 SKU table share remaining `flex-1` space.

---

## 2026-09-14–16

### Added
- **Monitor Mode: dedicated `/monitor` route** (`31370f7`)
  - New page: `app/monitor/page.tsx` — fullscreen page with bottom navigation bar.
  - New component: `components/monitor/StrategicMonitor.tsx` — self-fetching Strategic layout for Monitor.
  - New component: `components/monitor/LeadTimeMonitor.tsx` — static mock Lead Time layout for Monitor.
  - Fullscreen API: `requestFullscreen()` on mount, `router.back()` on Escape.
  - Bottom nav: live WIB clock · filter context · Strategic/Lead Time page pills · exit button.
  - Filters passed as URL params from each page's monitor button.
  - Cross-page navigation without exiting fullscreen.

### Changed
- **Removed in-place Monitor Mode from `/dashboard`** (`cd29ee5`, `31370f7`)
  - Removed: `MonitorSubStat`, `MonitorStat`, `MonitorView` components from dashboard page.
  - Removed: `isMonitorMode`, `isTVMode` state, TV auto-rotate timer, fullscreenchange effects.
  - Monitor button now calls `router.push('/monitor?page=strategic&...')`.

- **Removed Monitor Mode from `/lead-time`** (`cd29ee5`, `31370f7`)
  - Removed: `isMonitorMode` state and all conditional renders based on it.
  - Monitor button now calls `router.push('/monitor?page=lead-time')`.

---

## 2026-09-14

### Changed
- **Strategic/Tactical restructure** (`cd29ee5`)
  - Dashboard nav item renamed: "Overview" → "Strategic".
  - Strategic/Tactical toggle removed from `/dashboard`. Dashboard always shows Strategic layout.
  - `views={[]}` passed to Header — toggle hidden when `resolvedViews.length < 2`.
  - `activeView` state removed from `app/dashboard/page.tsx`.
  - OEE KPI card added back to Equipment section → 3-col grid (OEE · OPE · Productivity) always.
  - `/lead-time` retains its own Strategic/Tactical/Operational view toggle.

### Fixed
- **Syntax error: orphaned `)` in Hero OEE block** (`52097bf`)
  - Cause: After removing `{activeView === "strategic" && (`, the closing `)}` became orphaned.
  - Fix: Changed `)}` → `}` at end of Hero OEE JSX block.

---

## 2026-09-13

### Changed
- **PRODUCT.md: updated pages map, Header universalization, Lead Time structure, brand tokens** (`ba1da21`)
  - Lead Time views documented (Strategic / Tactical / Operational).
  - Brand token descriptions corrected to Paradise v2 values.

---

## 2026-09-11–12

### Changed
- **Lead Time: Pareto runtime crash fix + consistent filter bars** (`936df43`)
- **Lead Time: replace all SVG charts with Nivo** (`f9c0a6d`)
  - Consistent proportions across chart types.
- **Lead Time: apply Paradise v2, restructure Strategic view** (`42eff53`)
  - Paragon Blue accent, card tokens, font Lato.
- **Lead Time: remove per-view filter bars** (`7c25f59`)
  - Filters now handled by universal Header.
- **Header: universalize view toggle + apply to Lead Time page** (`2d92f2b`)
  - View toggle now driven by `views` prop. Lead Time uses `LEAD_TIME_VIEWS` array.
  - Header hidden-toggle behavior: only shows when `resolvedViews.length >= 2`.
- **Lead Time: remove view title/breadcrumb headers** (`4f04d67`)
  - Pages start directly with cards.
- **Lead Time: complete Header feature parity** (`d738672`)
  - Monitor mode button, countdown timer, notification bell added to Lead Time header.

---

## 2026-09-09–10

### Added
- **Charts: Paradise tokens, compact layout, consistent title style** (`2877670`)
  - TrendChart and StackedBarChart updated to match `text-[10.5px]` card label style.
  - Shared KPI selector — both charts sync KPI selection.
  - 2W (even ISO week) tick filter for X-axis.
- **Dashboard: Monitor Mode, Lead Time page, AI chat, Security Overlay** (`6eed6e2`)
  - Initial implementation of all major features.
  - Lead Time page: first version with mock data.
  - AI Analyst floating chat.
  - Security overlay component.

---

## 2026-09-07–08

### Added
- **Design: apply Paradise Design System v2** (`6ceef49`)
  - Font changed from Inter to Lato.
  - Shell color: navy `#1E4076` → Paragon Blue `#215AA8`.
  - Card radius: `rounded-xl` → `rounded-lg`.
  - Border: `border-slate-200` → `border-[#EBEBEB]`.
  - Warning color: `#f59e0b` → `#D1A400`.
  - AI Summary: navy gradient → white card with AILabel gradient chip.

### Added
- **Public assets: Paragon Corp logo** (`3463089`)

---

## Earlier (August–September 2026)

### Added
- **Teams: server-side dedup + unified recipient resolution** (`72f682b`)
- **Teams settings: server-side sync across devices** (`6ffe1ec`)
- **Teams: enforce enabled flag as master switch** (`db50730`)

### Fixed
- **Teams: various fixes — GUID lookup, UPN format, OAuth scopes** (`d142c58`, `5c27f48`, `047267d`, `234fcb2`, `bb8bf98`, `fc87e34`)

### Changed
- **Login page: full redesign** (`97d53fa`, `7530116`, `0312de6`, `dde6348`)
  - Typewriter animation, floating KPI icon cards, Microsoft SSO button.

---

## Earlier (Initial Build)

### Added
- Initial Next.js 14 App Router setup
- Snowflake SDK integration
- Azure AD auth via NextAuth.js
- KPI dashboard: Lead Time, Yield, RFT, Output, OEE, OPE, Productivity
- Nivo charts: TrendChart (line + SPC), StackedBarChart (bar by plant)
- Alert system with threshold detection
- Microsoft Teams notifications via Graph API
- Groq AI Summary and AI Analyst chat
- Security headers, rate limiting middleware
- `QUERIES.md` KPI query documentation
- `DESIGN.md` Paradise v2 design system documentation
- `data_security.md` security framework
