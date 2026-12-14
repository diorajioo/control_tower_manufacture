"use client";

import { withBase } from "@/lib/basePath";
import { createContext, useContext, useEffect, useState } from "react";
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

// ── Unit (Tonnes / Kg) for every weight on the page ──────────────────────────
export type YieldUnit = "t" | "kg";
export const YieldUnitContext = createContext<YieldUnit>("t");
/** Weight formatter for the current unit: tonnes with 1 decimal, or whole kg. */
export function useWeight() {
  const unit = useContext(YieldUnitContext);
  return {
    unit,
    fmt: (kg: number, d = 1) => unit === "t"
      ? `${(kg / 1000).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })} t`
      : `${Math.round(kg).toLocaleString("en-US")} kg`,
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
export function useYieldPareto(stage: YieldStage, f: YieldPageFilters, dims: YieldDims, group: string, flow = "", enabled = true) {
  const p = params(f, dims, stage);
  p.set("kind", "pareto"); p.set("stage", stage); p.set("group", group);
  if (flow) p.set("flow", flow);
  return useJson<YieldPareto>(enabled ? withBase(`/api/yield/breakdown?${p}`) : null);
}

/** Loss by product (downstream, DIRECT / REFILL / total) — /api/yield/breakdown kind=product. */
export function useYieldProducts(f: YieldPageFilters, dims: YieldDims, group: string, enabled = true) {
  const p = params(f, dims, "downstream");
  p.set("kind", "product"); p.set("group", group);
  return useJson<YieldProductTable>(enabled ? withBase(`/api/yield/breakdown?${p}`) : null);
}

export function useYieldOptions(enabled = true) {
  return useJson<YieldOptions>(enabled ? withBase("/api/yield/options") : null);
}
