// Yield page number formats. Cards show tonnes; tooltips show full kg with thousand separators (never abbreviated).

const nf = (d: number) => ({ minimumFractionDigits: d, maximumFractionDigits: d });

export const fmtT = (kg: number, d = 1) => `${(kg / 1000).toLocaleString("en-US", nf(d))} t`;
export const fmtKg = (kg: number) => `${Math.round(kg).toLocaleString("en-US")} kg`;
export const fmtInt = (n: number) => Math.round(n).toLocaleString("en-US");
export const fmtPct = (p: number | null | undefined, d = 2) => (p == null || !isFinite(p) ? "—" : `${p.toFixed(d)}%`);
export const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);
/** Loss rate of a group: Σ loss ÷ Σ input (never an average of order rates). */
export const rateOf = (lossKg: number, inKg: number) => (inKg > 0 ? (lossKg / inKg) * 100 : null);

// ── Loss value (IDR) ──────────────────────────────────────────────────────────
/** Scale for a Rupiah amount: T (trillion), bn (billion), M (million), K (thousand). */
export function idrScale(v: number): { div: number; suffix: string; d: number } {
  const a = Math.abs(v);
  if (a >= 1e12) return { div: 1e12, suffix: "T", d: 2 };
  if (a >= 1e9) return { div: 1e9, suffix: "bn", d: 2 };
  if (a >= 1e6) return { div: 1e6, suffix: "M", d: 1 };
  if (a >= 1e3) return { div: 1e3, suffix: "K", d: 1 };
  return { div: 1, suffix: "", d: 0 };
}
/** "Rp 91.85 bn" — compact Rupiah for cards, labels and footers */
export const fmtIdr = (v: number) => { const s = idrScale(v); return `Rp ${(v / s.div).toLocaleString("en-US", nf(s.d))}${s.suffix ? " " + s.suffix : ""}`; };
/** "Rp 91,852,046,220" — full Rupiah for tooltips and the order list (never abbreviated) */
export const fmtIdrFull = (v: number) => `Rp ${Math.round(v).toLocaleString("en-US")}`;
