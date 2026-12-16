"use client";

import { withBase } from "@/lib/basePath";
import { createContext, useContext, useEffect, useState } from "react";
import { fmtIdr, fmtIdrFull, fmtKg, idrScale, rateOf } from "@/lib/yield/yieldFormat";
import { setPickParams, setYieldDimParams, stageDims, type YieldDims, type YieldGrain, type YieldPick, type YieldStage } from "@/lib/yield/yieldFilters";
import type { YieldDownstreamBundle, YieldOrderRow, YieldPareto, YieldProductTable, YieldTotals, YieldUpstreamBundle } from "@/lib/queries/yield";

export interface YieldPageFilters { plant: string; startDate: string; endDate: string; period: string }

export type UpstreamData = YieldUpstreamBundle & { prev: YieldTotals };
export type DownstreamData = YieldDownstreamBundle & { prev: YieldTotals };
export interface OrdersData { orders: YieldOrderRow[]; total: number; page: number; size: number }
export interface YieldOptions {
  orderTypes: string[]; sources: string[]; mrps: string[]; lines: string[]; packingTypes: string[];
  skuGroups: string[];
  upOrderTypes: string[]; dnOrderTypes: string[]; upSources: string[]; dnSources: string[];
  /** FG product attribute values per dim key (DN_PRODUCT_DIMS) */
  products: Record<string, string[]>;
}
export interface OrdersQuery { page: number; q: string; sort: string; dir: "asc" | "desc" }

// ── Unit (Tonnes / Kg / IDR) for every weight and loss on the page ────────────
// IDR (since 2026-12-17) switches every LOSS amount to its value in Rupiah (loss qty × bulk price per gram) and every
// loss RATE to Σ loss value ÷ Σ consumption value (consumption qty × the order's bulk price per gram) — the rate weighted
// by bulk price. Volume cards (consumption, delivered, bulk sisa) stay in tonnes.
export type YieldUnit = "t" | "kg" | "idr";
/** What a loss rate is computed from — weight (kg) and value (IDR) */
export interface RateParts { lossKg: number; inKg: number; lossIdr?: number; inIdr?: number }
export const YieldUnitContext = createContext<YieldUnit>("t");
export const IDR_HINT = "Everything in Rupiah:\n• Loss = loss qty × bulk price per gram (datamart *_value_in_idr)\n• Consumption, delivered, ready for packing, bulk sisa = qty × the order's bulk price per gram\n• Loss rates = Σ loss value ÷ Σ consumption value, so expensive bulk weighs more\n• Order counts stay counts; per-order rates are the same in both units";
/** Weight + loss formatters for the current unit. Weights: tonnes (1 decimal) or whole kg — tonnes in IDR mode.
 *  Loss: the weight, or its Rupiah value in IDR mode. */
export function useWeight() {
  const mode = useContext(YieldUnitContext);
  const unit: "t" | "kg" = mode === "kg" ? "kg" : "t";
  const isIdr = mode === "idr";
  const fmtW = (kg: number, d = 1) => unit === "t"
    ? `${(kg / 1000).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })} t`
    : `${Math.round(kg).toLocaleString("en-US")} kg`;
  return {
    /** Weight unit: "t" or "kg" ("t" in IDR mode — weights have no value) */
    unit,
    mode,
    isIdr,
    /** Loss formatted in the current mode: weight, or Rupiah in IDR mode */
    loss: (kg: number, idr: number | undefined, d = 1) => (isIdr ? fmtIdr(idr ?? 0) : fmtW(kg, d)),
    /** Loss for a card: number + unit next to it ("91.85" + "Rp bn") */
    lossCard: (kg: number, idr: number | undefined, d = 1) => {
      if (!isIdr) return { value: unit === "t" ? (kg / 1000).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) : Math.round(kg).toLocaleString("en-US"), unit };
      const s = idrScale(idr ?? 0);
      return { value: ((idr ?? 0) / s.div).toLocaleString("en-US", { minimumFractionDigits: s.d, maximumFractionDigits: s.d }), unit: `Rp${s.suffix ? " " + s.suffix : ""}` };
    },
    /** Loss as a chart value: t, kg or Rupiah */
    lossVal: (kg: number, idr: number | undefined) => (isIdr ? (idr ?? 0) : unit === "t" ? kg / 1000 : kg),
    /** Unit label of a loss axis / column ("t", "kg", "Rp") */
    lossUnit: isIdr ? "Rp" : unit,
    /** Loss rate in the current mode: Σ loss ÷ Σ consumption by weight, or by value in IDR mode */
    rate: (x: RateParts | null | undefined) => (!x ? null : isIdr ? rateOf(x.lossIdr ?? 0, x.inIdr ?? 0) : rateOf(x.lossKg, x.inKg)),
    /** Full number for tooltips in the current mode: "12,345 kg" or "Rp 12,345,678" (never abbreviated) */
    full: (kg: number, idr: number | null | undefined) => (isIdr ? fmtIdrFull(idr ?? 0) : fmtKg(kg)),
    /** The number of the current mode: weight (kg) or value (IDR) — card trends, shares */
    m: (kg: number | null | undefined, idr: number | null | undefined) => (isIdr ? idr : kg),
    /** Consumption in the current mode: weight, or its value in IDR mode (rate footers) */
    inAmt: (x: RateParts) => (isIdr ? fmtIdr(x.inIdr ?? 0) : fmtW(x.inKg)),
    fmt: fmtW,
    /** Number only, in the current unit (card value; the unit goes next to it) */
    num: (kg: number, d = 1) => unit === "t"
      ? (kg / 1000).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })
      : Math.round(kg).toLocaleString("en-US"),
    /** Value in the current unit (charts) */
    val: (kg: number) => (unit === "t" ? kg / 1000 : kg),
  };
}

/** Header filters + Yield filter card as query params (MRP / packing type only for downstream requests). */
function params(f: YieldPageFilters, dims: YieldDims, stage?: YieldStage) {
  const p = new URLSearchParams({ plant: f.plant, startDate: f.startDate, endDate: f.endDate, period: f.period });
  setYieldDimParams(p, stage ? stageDims(dims, stage) : dims);
  return p;
}

/** Fetch JSON for a URL; keeps the previous data while the next URL loads (charts dim instead of unmounting). */
function useJson<T>(url: string | null) {
  const [state, setState] = useState<{ data: T | null; loading: boolean; error: boolean }>({ data: null, loading: !!url, error: false });
  useEffect(() => {
    if (!url) { setState((s) => ({ ...s, loading: false })); return; }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: false }));
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: T) => { if (!cancelled) setState({ data: d, loading: false, error: false }); })
      .catch(() => { if (!cancelled) setState((s) => ({ ...s, loading: false, error: true })); });
    return () => { cancelled = true; };
  }, [url]);
  return state;
}

export function useYieldUpstream(f: YieldPageFilters, dims: YieldDims, grain: YieldGrain, enabled = true) {
  const p = params(f, dims, "upstream");
  p.set("grain", grain);
  return useJson<UpstreamData>(enabled ? withBase(`/api/yield/upstream?${p}`) : null);
}

export function useYieldDownstream(f: YieldPageFilters, dims: YieldDims, grain: YieldGrain, enabled = true) {
  const p = params(f, dims, "downstream");
  p.set("grain", grain);
  return useJson<DownstreamData>(enabled ? withBase(`/api/yield/downstream?${p}`) : null);
}

/** Order list URL (JSON page, or format=csv for the whole list). */
export function ordersUrl(stage: YieldStage, f: YieldPageFilters, dims: YieldDims, pick: YieldPick | null, q: Partial<OrdersQuery>, csv = false) {
  const p = params(f, dims, stage);
  p.set("stage", stage);
  setPickParams(p, pick);
  if (q.page) p.set("page", String(q.page));
  if (q.q) p.set("q", q.q);
  if (q.sort) p.set("sort", q.sort);
  if (q.dir) p.set("dir", q.dir);
  if (csv) p.set("format", "csv");
  return withBase(`/api/yield/orders?${p}`);
}

export function useYieldOrders(stage: YieldStage, f: YieldPageFilters, dims: YieldDims, pick: YieldPick | null, q: OrdersQuery, enabled = true) {
  return useJson<OrdersData>(enabled ? ordersUrl(stage, f, dims, pick, q) : null);
}

/** Loss Pareto of a stage (group + optional packing type) — /api/yield/breakdown kind=pareto. */
export function useYieldPareto(stage: YieldStage, f: YieldPageFilters, dims: YieldDims, group: string, flow = "", measure: "kg" | "idr" = "kg", enabled = true) {
  const p = params(f, dims, stage);
  p.set("kind", "pareto"); p.set("stage", stage); p.set("group", group); p.set("measure", measure);
  if (flow) p.set("flow", flow);
  return useJson<YieldPareto>(enabled ? withBase(`/api/yield/breakdown?${p}`) : null);
}

/** Loss by product (downstream, DIRECT / REFILL / total) — /api/yield/breakdown kind=product. */
export function useYieldProducts(f: YieldPageFilters, dims: YieldDims, group: string, measure: "kg" | "idr" = "kg", enabled = true) {
  const p = params(f, dims, "downstream");
  p.set("kind", "product"); p.set("group", group); p.set("measure", measure);
  return useJson<YieldProductTable>(enabled ? withBase(`/api/yield/breakdown?${p}`) : null);
}

/** Filter card values — cascading: only values under the header filters and the other selected Yield filters */
export function useYieldOptions(f: YieldPageFilters, dims: YieldDims, enabled = true) {
  return useJson<YieldOptions>(enabled ? withBase(`/api/yield/options?${params(f, dims)}`) : null);
}
