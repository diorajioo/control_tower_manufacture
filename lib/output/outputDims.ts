// Output page permanent filter dims (multi-select filter card).
// Analogous to LtDims in lib/lead-time/leadTimeFilters.ts.
// Dims are carried in OutputBaseFilters.out and serialised as individual URL params (brand=X&brand=Y).

export interface OutputDims {
  po?: string[];
  activity?: string[];
  lineCategory?: string[];
  line?: string[];
  su_group?: string[];
  sku?: string[];
  variant?: string[];
  brand?: string[];
  form?: string[];
}

/** Lead time rows, used for the dims the Output datamarts do not carry (FG only, matched on the FG PO). */
const LT_SOURCE = "MIGRATION.CONTROL_TOWER.CT_MANUF_LEADTIME";

/**
 * Column definitions, in filter-card order (same order as the Lead Time page: No. PO → Variant, then Brand · Form).
 * fgCol = column of the FG row source (fgRows), bulkCol = column of the bulk row source (bulkRows), null = not available.
 * ltCol = FG only: the dim lives in the lead time rows; an FG row is kept when its PO (SNFG_NAME) has a lead time
 * row with that value (same "whole PO" rule as the Lead Time filters).
 */
export const OUTPUT_DIM_COLUMNS: {
  key: keyof OutputDims;
  fgCol: string | null;
  bulkCol: string | null;
  ltCol?: string;
  label: string;
  allLabel: string;
  width: number;
}[] = [
  { key: "po",           fgCol: "SNFG_NAME",          bulkCol: "NOMO_NAME",          label: "PO No.",        allLabel: "All POs",             width: 128 },
  { key: "activity",     fgCol: null, ltCol: "ACTIVITY",      bulkCol: null,        label: "Activity",      allLabel: "All activities",      width: 150 },
  { key: "lineCategory", fgCol: null, ltCol: "LINE_CATEGORY", bulkCol: null,        label: "Line category", allLabel: "All line categories", width: 150 },
  { key: "line",         fgCol: "LINE_NAME",          bulkCol: "LINE_NAME",          label: "Line",          allLabel: "All lines",           width: 150 },
  { key: "su_group",     fgCol: "SKU_GROUP",          bulkCol: null,                 label: "SKU group",     allLabel: "All SKU groups",      width: 160 },
  { key: "sku",          fgCol: "COITEM_CODE",        bulkCol: "COITEM_BULK_CODE",   label: "SKU",           allLabel: "All SKUs",            width: 170 },
  { key: "variant",      fgCol: "VARIANT_NAME",       bulkCol: "VARIANT_NAME",       label: "Variant",       allLabel: "All variants",        width: 150 },
  { key: "brand",        fgCol: "PRODUCT_BRAND_NAME", bulkCol: "PRODUCT_BRAND_NAME", label: "Brand",         allLabel: "All brands",          width: 150 },
  { key: "form",         fgCol: "MATERIAL_FORM_NAME", bulkCol: "MATERIAL_FORM_NAME", label: "Material form", allLabel: "All forms",           width: 155 },
];

/** True when the dim can filter this metric's rows. */
export const dimAvailable = (c: (typeof OUTPUT_DIM_COLUMNS)[number], bulk: boolean) =>
  bulk ? c.bulkCol !== null : c.fgCol !== null || !!c.ltCol;

/** Active dims (non-empty arrays only), in column order. */
export function activeDims(d: OutputDims): { key: keyof OutputDims; values: string[] }[] {
  return OUTPUT_DIM_COLUMNS
    .filter(({ key }) => (d[key]?.length ?? 0) > 0)
    .map(({ key }) => ({ key, values: d[key]! }));
}

/** Stable cache-key fragment. */
export const dimsKey = (d?: OutputDims): string =>
  JSON.stringify(OUTPUT_DIM_COLUMNS
    .filter(({ key }) => (d?.[key]?.length ?? 0) > 0)
    .map(({ key }) => ({ key, values: [...d![key]!].sort() })));

/** Inverse of dimsKey (cached functions get the key string as an argument). */
export function dimsFromKey(key: string): OutputDims {
  const d: OutputDims = {};
  try {
    for (const { key: k, values } of JSON.parse(key || "[]") as { key: keyof OutputDims; values: string[] }[]) {
      if (OUTPUT_DIM_COLUMNS.some((c) => c.key === k) && Array.isArray(values) && values.length) d[k] = values.map(String);
    }
  } catch { /* bad key → no dims */ }
  return d;
}

/** Append active dims to URLSearchParams (multi-value: each value is a separate entry). */
export function dimsToParams(d: OutputDims | undefined, into: URLSearchParams): URLSearchParams {
  if (!d) return into;
  for (const { key } of OUTPUT_DIM_COLUMNS) {
    const vals = d[key];
    if (vals?.length) for (const v of vals) into.append(key, v);
  }
  return into;
}

/** Read dims from URLSearchParams (multi-value via getAll). */
export function dimsFromParams(sp: URLSearchParams): OutputDims {
  const d: OutputDims = {};
  for (const { key } of OUTPUT_DIM_COLUMNS) {
    const vals = sp.getAll(key).filter((v) => v.trim() && v.length <= 200);
    if (vals.length) (d as Record<string, unknown>)[key] = vals;
  }
  return d;
}

/** SQL WHERE fragments + binds for the given dims (dims a metric does not carry are skipped — the card locks them). */
export function dimsSql(d: OutputDims | undefined, forBulk: boolean): { sql: string; binds: unknown[] } {
  if (!d) return { sql: "", binds: [] };
  const parts: string[] = [];
  const binds: unknown[] = [];
  for (const { key, fgCol, bulkCol, ltCol } of OUTPUT_DIM_COLUMNS) {
    const vals = d[key]?.filter((v) => v.trim() && v.length <= 200);
    if (!vals?.length) continue;
    const marks = vals.map(() => "?").join(", ");
    const col = forBulk ? bulkCol : fgCol;
    if (col) parts.push(`AND ${col} IN (${marks})`);
    else if (!forBulk && ltCol) parts.push(`AND SNFG_NAME IN (SELECT PROCESS_ORDER_FG FROM ${LT_SOURCE} WHERE ${ltCol} IN (${marks}))`);
    else continue;
    binds.push(...vals);
  }
  return { sql: parts.join("\n      "), binds };
}
