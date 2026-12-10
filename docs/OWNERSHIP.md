# Folder ownership — one folder per metric

Since 2026-12-08 the code is split so two people can each work on their own metric without editing the same files.
Work on one metric = edit that metric's folders only. Anything under **Shared** affects every metric: tell the other
owner before you change it.

## Per metric

| Metric | UI (`components/`) | Logic (`lib/`) | SQL (`lib/queries/`) | API routes (`app/api/`) | Page (`app/`) |
|---|---|---|---|---|---|
| **Lead Time** | `lead-time/` — KPI card, category card, Tactical section (`LeadTimeSection`), Pareto (`TacticalParetoChart`), Monitor, every Lead Time page chart and table | `lead-time/` — definition (start, end, 13-day target), filters, stages, card note | `leadTime.ts`, `leadTimePage.ts` | `lead-time/*` | `lead-time/` |
| **Output** | `output/` — KPI card, Tactical section (`OutputSection`), trend, mini cards, per plant, Pareto, PO table, top line table, brand treemap, `useOutputStats`, `outputPick` (cross-filter) | `output/` — `outputSel` | `output.ts`, `outputRows.ts` | `dashboard/output-*`, `output/po-list` | `output/` |
| **Productivity** | `productivity/` — Tactical section | — | `productivity.ts` | via `dashboard/kpi`, `dashboard/trends` (shared) | — |
| **Yield** (bulk loss page) | `yield/` — Yield page tabs (`YieldOverview`, `YieldUpstream`, `YieldDownstream`), `YieldCards`, `YieldVisuals`, `YieldBar`, `YieldTrendChart`, `YieldTable`, `YieldParts`, `useYield`; `YieldSection` = Tactical placeholder | `yield/` — `yieldFilters` (picks, buckets, reasons, checks), `yieldFormat` | `yield.ts` (card + trend still in `quality.ts`) | `yield/*` | `yield/` |
| **OEE** | `oee/` — Tactical placeholder | — | `quality.ts` | via `dashboard/kpi` (shared) | — |

## Shared — coordinate before changing

| Area | Files | Why it is shared |
|---|---|---|
| Overview + Tactical frame | `components/overview/TacticalView.tsx` (tabs, section order), `components/overview/*` (AI Summary, alerts, trend chart) | shows every metric |
| Tactical building blocks | `components/tactical/types.ts` (KPI shape, filters, props), `components/tactical/TacticalCards.tsx` (TKpiCard, donut, section heading, tones) | used by every Tactical section |
| Card system | `components/kpi-cards/` (RegularKPICard, KpiCardParts, KpiHighlight, KpiOneLiner) | every KPI card |
| Controls + charts | `components/ui/`, `components/charts/`, `lib/ui/chartConfig.ts` | design system |
| UI text | `lib/ui/i18n.tsx` | one dictionary for all pages — expect merge conflicts here; add your keys in one block |
| SQL helpers | `lib/queries/shared.ts` (filters, plant, production day), `lib/queries/trends.ts` (Overview trend for every KPI), `lib/queries/index.ts` | used by every query |
| KPI snapshot, thresholds, AI | `lib/kpi/`, `lib/ai/`, `app/api/dashboard/{kpi,trends,summary}` | read every metric |
| Platform | `lib/db.ts`, `lib/warehouse/`, `lib/auth/`, `middleware.ts`, `Dockerfile`, `package.json` + lockfiles | whole app |
| Rules + docs | `CLAUDE.md`, `docs/` | whole team |

## How to work in parallel

- One branch per piece of work, named after the metric: `output/<what>`, `lead-time/<what>`.
- A new visual for one metric goes in that metric's folder. Never add metric code back into `TacticalView.tsx`
  (it only lays out the tabs) or into a page file (pages only arrange components and hold the page filters).
- Need something shared? Add it to the shared file in a small, separate commit and tell the other owner.
- Before merging: `npx tsc --noEmit`, and after a query change `npx tsx scripts/checks/check-clickhouse-sql.ts`.
