# Data Model — Control Tower Manufacturing

## Snowflake Connection

- **Account:** yb58945.ap-southeast-3.aws (Jakarta region)
- **Schema 1:** `MIGRATION.CONTROL_TOWER` — manufacturing process data
- **Schema 2:** `DATAMART.CONTROL_TOWER` — production output from SAP (`PRODUCTION_OUTPUT_FG_SAP`, `PRODUCTION_OUTPUT_OLAH_SAP`, since 2026-12-04; same columns as the old `DATAMART.MANUFACTURE.DATAMART_PRODUCTION_OUTPUT_*`, data from 2026-01-05). `CORRECTION_DATE` = SAP posting date. ClickHouse: database `datamart__control_tower`.
- **Schema 3:** `DATAMART.SMART_MANUFACTURE` — OEE from the AUK IoT system (`DETAIL_OEE_15_MINUTES`, per machine per 15 min). **Read from Snowflake by choice (user rule 2026-12-18): OEE = Snowflake, every other metric = ClickHouse** (`executeSnowflakeQuery`). The service user `WEB_CT_MANUF` needs USAGE on `DATAMART.SMART_MANUFACTURE` + SELECT on the table (pending 2026-12-18). The same table exists in ClickHouse (`datamart__smart_manufacture.detail_oee_15_minutes`), where a missing factory is `''` instead of NULL — the queries filter with `COALESCE(FACTORY_ID, '') <> ''`, which works on both. Seen in ClickHouse YTD 2026: J4 Performance averages 128%, pushing J4 OEE above 100% — source data, to check with the data owner.

Connection managed via `lib/warehouse/snowflake.ts` using the `snowflake-sdk`. All queries use parameterized bindings (`?` placeholders) — never string concatenation for user-supplied values.

---

## Tables

### `MIGRATION.CONTROL_TOWER.CT_MANUF_LEADTIME`

Source for: Lead Time, Right First Time (RFT), Lead Time position breakdown.

| Column | Type | Description |
|---|---|---|
| `PROCESS_ORDER_FG` | string | Finished Goods process order ID (grouping key) |
| `ACTIVITY` | string | Activity type. `'PO'` = order start, `'RECEIVE NDC'` = endpoint, `'ADJUST'` = rework |
| `ACTIVITY_TYPE` | string | `'ACTUAL'` = real work, other values indicate planned/estimated |
| `ACTIVITY_START` | timestamp | When the activity started |
| `ACTIVITY_STOP` | timestamp | When the activity ended |
| `NET_LEADTIME` | number | Active lead time in minutes for this activity row |
| `LINE_CATEGORY` | string | Production line category. NULL = non-production activities |
| `POSITION` | string | Production position/stage name |
| `ACTIVITY_LEADTIME_STD` | number | Standard minutes per activity row. Usable only for TIMBANG, OLAH, CUCI OLAH; 0 for PO/WIP/RECEIVE NDC, near-zero (per-unit rate) for KEMAS 1/2 and CUCI KEMAS |
| `PO_FG_DONE_DATE` | date | **Date filter column** — completion date of the process order |
| `PLANT` | string | Plant identifier |

**Gross LT:** spans from `MIN(ACTIVITY_START where ACTIVITY='PO')` to `MAX(ACTIVITY_STOP where ACTIVITY='RECEIVE NDC')` per `PROCESS_ORDER_FG`.

**Nett LT:** first `TIMBANG` start → last `RECEIVE NDC` stop per PO, minus the WIP time inside that window (`docs/BUSINESS_LOGIC.md` → Lead Time). `NET_LEADTIME` is no longer used for nett.

**RFT:** `COUNT(ACTIVITY ≠ 'ADJUST') / COUNT(ACTIVITY)`.

---

### `MIGRATION.CONTROL_TOWER.CT_MANUF_KEMAS`

Source for: Pack Loss, OEE, Downstream Productivity, Sparklines, Manhours.

| Column | Type | Description |
|---|---|---|
| `PROCESS_ORDER_FG` | string | FG process order ID |
| `QTY_FG_GOOD` | number | Accepted good quantity |
| `QTY_FG_RETUR` | number | Rejected/returned quantity |
| `QTY_TOTAL` | number | Total processed quantity |
| `PRODUCTIVITY` | number | Actual productivity (pcs per hour per operator) |
| `ACTIVITY_PRODUCTIVITY_STD` | number | Standard/target productivity |
| `LEADTIME_IN_MINUTE` | number | Actual working time in minutes |
| `OPERATOR_COUNT` | number | Number of operators |
| `KEMAS_COMPLETED_AT` | timestamp | **Date filter column** |
| `PLANT` | string | Plant identifier |

**OEE per row:** `(QTY_FG_GOOD/QTY_TOTAL) × LEAST(PRODUCTIVITY/ACTIVITY_PRODUCTIVITY_STD, 1.0)`

**Pack Loss:** `SUM(QTY_FG_RETUR) / SUM(QTY_TOTAL) × 100`

**Downstream Productivity per PO:** `SUM(QTY_FG_GOOD) / (SUM(LEADTIME_IN_MINUTE)/60) / MAX(OPERATOR_COUNT)`

---

### `MIGRATION.CONTROL_TOWER.CT_MANUF_OLAH`

Source for: Upstream Productivity.

| Column | Type | Description |
|---|---|---|
| `PROCESS_ORDER_SFG` | string | Semi-Finished Goods (Bulk) process order ID |
| `POSITION` | string | Production position/stage |
| `ACTIVITY` | string | Activity name |
| `ACTIVITY_ID` | string | Activity instance ID |
| `RELEASE_BULK` | number | Bulk quantity released (kg). NULL on non-release rows |
| `LEADTIME_IN_MINUTE` | number | Working time in minutes for this activity |
| `OPERATOR_COUNT` | number | Operator count |
| `OLAH_COMPLETED_AT` | timestamp | **Date filter column** |
| `PLANT` | string | Plant identifier |

Upstream productivity is computed via a 3-level LOD aggregate (activity → position → SFG). See `lib/queries/` for full SQL implementation.

---

### `MIGRATION.CONTROL_TOWER.CT_MANUF_E2E`

Source for: E2E Productivity, E2E Sparkline.

| Column | Type | Description |
|---|---|---|
| `E2E_PRODUCTIVITY` | number | Pre-computed end-to-end productivity (pcs/manhour) |
| `KEMAS_COMPLETED_AT` | timestamp | **Date filter column** |
| `PLANT` | string | Plant identifier |

`E2E_PRODUCTIVITY` is pre-computed in Snowflake — we simply `AVG()` it.

---

### `DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_OLAH_SAP`

Source for: Bulk Output (kg), Bulk Loss.

| Column | Type | Description |
|---|---|---|
| `REALIZATION_QUANTITY` | number | Actual bulk produced (kg) |
| `THEORETICAL_QUANTITY` | number | Expected/planned bulk quantity (kg) |
| `CORRECTION_DATE` | date | **Date filter column** |

Other columns used: `SNFG_COMPONENT_NAME` (FG process order → plant via `LT_TABLE`), `NOMO_NAME` (bulk process order), `COITEM_BULK_CODE` / `BULK_NAME` (bulk SKU), `LINE_NAME` (mixing line), `MATERIAL_FORM_NAME`, `PRODUCT_BRAND_NAME`, `VARIANT_NAME`.

⚠️ **No PLANT column.** Output gets the plant of `SNFG_COMPONENT_NAME`'s PO (~92% of rows, 99.6% of kg); Bulk Loss is all plants. Data quirk: a few rows have `MATERIAL_FORM_NAME = 'J6'`.

---

### `DATAMART.MANUFACTURE.DETAIL_UPSTREAM_BULK_LOSS` (ClickHouse `datamart__manufacture`)

Source for: Yield page, Upstream (since 2026-12-09). **One row per SFG process order**; 26,400 rows, finish 2026-01-05 → 2026-12-08. Quantities in **grams** (the app shows kg / t).

| Column | Type | Description |
|---|---|---|
| `PROCESS_ORDER_NUMBER` | String | SFG process order |
| `MATERIAL_NUMBER` / `MATERIAL_NAME` / `BATCH_NUMBER` | String | Bulk material and batch |
| `FACTORY_NAME` | String | Plant (J1 / J2 / J4) |
| `ORDER_TYPE_NAME` | String | Regular / Toll-In / Rework / Pilot Scale "… Order PTI Jatake" |
| `CONSUMPTION_SOURCE_NAME` | String | Input source: SAP Consumption / FRO Consumption / Delivered / Target |
| `ACTUAL_FINISH_DATE` | Date32 | **Date filter column** |
| `CONSUMPTION_QUANTITY_IN_GRAM` | Float64 | Input |
| `DELIVERED_QUANTITY_IN_GRAM`, `READY_FOR_PACKING_QUANTITY_IN_GRAM` | Float64 | Goods receipt; to packing |
| `SAMPLE_RETAIN_STAB_…`, `SAMPLE_RND_…`, `ADHOC_INSPECTION_QUANTITY_IN_GRAM` | Int32 | Samples and inspection |
| `TOTAL_BULK_LOSS_QUANTITY_IN_GRAM`, `TOTAL_BULK_LOSS_RATE` | Float64 | Loss (rate is a fraction per order, not used for totals) |
| `BULK_LOSS_PRODUCTION_REJECT_IN_GRAM`, `…_ADHOC_REJECT_…`, `…_LOADING_UNLOADING_…` | Float64 | Loss reasons |

Also: `MRP_CONTROLLER_NAME` (only "SFG Bulk" / "SFG Interm Bulk"), `STOCK_TYPE_NAME`, `LINE_NAME`, `LOAD_TIMESTAMP`.

---

### `DATAMART.MANUFACTURE.DETAIL_DOWNSTREAM_BULK_LOSS` (ClickHouse `datamart__manufacture`)

Source for: Yield page, Downstream (since 2026-12-09). **One row per FG order (DIRECT) or per FG × refill order (REFILL)**; 25,272 rows for 23,759 FG orders (465 with refill). Quantities in grams; pcs where named.

| Column | Type | Description |
|---|---|---|
| `FG_PROCESS_ORDER_NUMBER` | String | FG process order (repeats on refill rows) |
| `PACKING_TYPE_NAME` | String | `DIRECT` / `REFILL` |
| `FG_*` (material, batch, factory, MRP controller = brand, order type, consumption source, finish date) | — | FG order attributes; `FG_ACTUAL_FINISH_DATE` = **date filter column** |
| `REFILL_*` | — | Refill order attributes and quantities (null on DIRECT rows) |
| `FG_CONSUMPTION_QUANTITY_IN_GRAM` / `REFILL_CONSUMPTION_QUANTITY_IN_GRAM` | Float64 | Input (direct / refill) — FG value repeats on refill rows |
| `FG_DELIVERED_QUANTITY_IN_PCS`, `FG_REJECT_QUANTITY_IN_PCS` | Float64 | FG pcs (repeat on refill rows → MAX per FG order) |
| `TOTAL_BULK_LOSS_QUANTITY_IN_GRAM` | Float64 | Loss per row |
| `BULK_LOSS_OVERFILL_…`, `…_FG_REJECT_…`, `…_LOADING_UNLOADING_…`, `…_BULK_SISA_REJECT_…`, `…_REFILL_NOT_CONSUMED_IN_GRAM` | Float64 | Loss reasons (add up to the total) |
| `BULK_SISA_REUSED_IN_GRAM`, `BULK_SISA_PENDING_IN_GRAM` | Float64 | Leftover bulk, not loss |

Rules for summing these rows: `docs/BUSINESS_LOGIC.md` → 2c. Not in Snowflake as far as known — the Yield page needs `DATA_SOURCE=clickhouse`.

---

### `DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_FG_SAP`

Source for: FG Output (pcs).

| Column | Type | Description |
|---|---|---|
| `QUANTITY` | number | Finished Goods quantity produced (pcs) |
| `CORRECTION_DATE` | date | **Date filter column** |

Other columns used: `SNFG_NAME` (FG process order → plant via `LT_TABLE`), `LINE_NAME`, `MATERIAL_FORM_NAME`, `PRODUCT_BRAND_NAME`.

⚠️ **No PLANT column.** Plant = the plant of `SNFG_NAME`'s PO (~99% of rows).

---

## Date Column Reference

| KPI | Table | Date Column |
|---|---|---|
| Lead Time, RFT | `CT_MANUF_LEADTIME` | `PO_FG_DONE_DATE` |
| Pack Loss, OEE, Downstream Prod, Manhours, OEE Sparkline | `CT_MANUF_KEMAS` | `KEMAS_COMPLETED_AT` |
| E2E Productivity, E2E Sparkline | `CT_MANUF_E2E` | `KEMAS_COMPLETED_AT` |
| Upstream Productivity | `CT_MANUF_OLAH` | `OLAH_COMPLETED_AT` |
| Bulk Loss, Bulk Output | `PRODUCTION_OUTPUT_OLAH_SAP` | `CORRECTION_DATE` |
| FG Output | `PRODUCTION_OUTPUT_FG_SAP` | `CORRECTION_DATE` |

---

## API Response Structure

The `/api/dashboard/kpi` endpoint returns a single JSON object:

```typescript
interface KPIResponse {
  leadTime: {
    grossDays: number;
    nettDays: number;
    grossTrend: number | null;   // % change vs previous period
    nettTrend: number | null;
  };
  yield: {
    bulkLossPct: number;
    packLossPct: number;
    bulkLossKg: number;
    bulkLossTrend: number | null;
    packLossTrend: number | null;
  };
  rightFirstTime: {
    value: number;               // percentage
    trend: number | null;
  };
  output: {
    bulkQty: number;             // kg
    fgQty: number;               // pcs
    fgTrend: number | null;
    bulkTrend: number | null;
  };
  oee: {
    value: number;               // percentage, overall avg
    quality: number;             // percentage
    performance: number;         // percentage
    byPlant: { PLANT: string; OEE: number }[];
    trend: number | null;
    sparkline: number[];         // weekly OEE values
  };
  productivity: {
    e2e: number;                 // pcs/mh
    upstream: number;            // kg/mh
    downstream: number;          // pcs/mh
    manhours: number;            // total hours
    avgOperators: number;
    e2eTrend?: number | null;
    sparkline: number[];         // weekly E2E values
  };
}
```

---

## Known Data Limitations

1. **No PLANT column in OLAH/FG output tables**: Bulk Output, FG Output, and Bulk Loss data cannot be filtered by plant. These always return all-plant totals.

2. **Lead Time page partially uses static mock data**: the Strategic KPI cards read `CT_MANUF_LEADTIME` (`getLeadTimeKPI`, `getLeadTimeComposition` — VA/NNVA/UNVA from `ACTIVITY_CATEGORY`). The Strategic charts (`/api/lead-time/charts`) and `components/monitor/LeadTimeMonitor.tsx` (KPI cards + 4 Strategic charts) are real; the Tactical/Operational views of `app/lead-time/page.tsx` are still hardcoded.

3. **E2E_PRODUCTIVITY is pre-aggregated**: The `CT_MANUF_E2E` table provides pre-computed productivity. We do not know what exact LOD calculation produces it, unlike Upstream Productivity where we control the 3-level aggregate.

4. **Trend comparison requires two-period queries**: Trend % is computed by running each KPI query twice (current period + previous period). There is no dedicated "previous period" column in the source tables.

5. **Azure AD plant-level access control not implemented**: `docs/SECURITY.md §2` describes a future role mapping (`allowedPlants` from AD group membership), but it is not yet implemented. All authenticated users can query any plant.
