// Yield page number formats. Cards show tonnes; tooltips show full kg with thousand separators (never abbreviated).

const nf = (d: number) => ({ minimumFractionDigits: d, maximumFractionDigits: d });

export const fmtT = (kg: number, d = 1) => `${(kg / 1000).toLocaleString("en-US", nf(d))} t`;
export const fmtKg = (kg: number) => `${Math.round(kg).toLocaleString("en-US")} kg`;
export const fmtInt = (n: number) => Math.round(n).toLocaleString("en-US");
export const fmtPct = (p: number | null | undefined, d = 2) => (p == null || !isFinite(p) ? "—" : `${p.toFixed(d)}%`);
export const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);
/** Loss rate of a group: Σ loss ÷ Σ input (never an average of order rates). */
export const rateOf = (lossKg: number, inKg: number) => (inKg > 0 ? (lossKg / inKg) * 100 : null);
