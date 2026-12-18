// Output page permanent filter dims (multi-select filter card).
// Analogous to LtDims in lib/lead-time/leadTimeFilters.ts.
// Dims are carried in OutputBaseFilters.out and serialised as individual URL params (brand=X&brand=Y).

export interface OutputDims {
  brand?: string[];
  line?: string[];
  su_group?: string[];
  variant?: string[];
  form?: string[];
}

/** Column definitions: fgCol = column in FG outer query, bulkCol = column in bulk query (null = unavailable). */
export const OUTPUT_DIM_COLUMNS: {
  key: keyof OutputDims;
  fgCol: string;
  bulkCol: string | null;
  label: string;
  allLabel: string;
  width: number;
}[] = [
  { key: "brand",    fgCol: "PRODUCT_BRAND_NAME",  bulkCol: "PRODUCT_BRAND_NAME",  label: "Brand",         allLabel: "All brands",   width: 150 },
  { key: "line",     fgCol: "LINE_NAME",            bulkCol: "LINE_NAME",           label: "Line",          allLabel: "All lines",    width: 150 },
  { key: "su_group", fgCol: "SKU_GROUP",            bulkCol: null,                  label: "SKU Group",     allLabel: "All groups",   width: 160 },
  { key: "variant",  fgCol: "VARIANT_NAME",         bulkCol: "VARIANT_NAME",        label: "Variant",       allLabel: "All variants", width: 150 },
  { key: "form",     fgCol: "MATERIAL_FORM_NAME",   bulkCol: "MATERIAL_FORM_NAME",  label: "Material Form", allLabel: "All forms",    width: 155 },
];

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

/** SQL WHERE fragments + binds for the given dims (forBulk=true skips su_group which has no bulk column). */
export function dimsSql(d: OutputDims | undefined, forBulk: boolean): { sql: string; binds: unknown[] } {
  if (!d) return { sql: "", binds: [] };
  const parts: string[] = [];
  const binds: unknown[] = [];
  for (const { key, fgCol, bulkCol } of OUTPUT_DIM_COLUMNS) {
    const col = forBulk ? bulkCol : fgCol;
    if (!col) continue;
    const vals = d[key]?.filter((v) => v.trim() && v.length <= 200);
    if (!vals?.length) continue;
    parts.push(`AND ${col} IN (${vals.map(() => "?").join(", ")})`);
    binds.push(...vals);
  }
  return { sql: parts.join("\n      "), binds };
}
