"use client";

// Yield page (/yield) — bulk loss and pack loss (separate measures with their own definitions; layout of the "CT Manufacturing Reference" design).
// Bulk loss: Header filters (period, dates, plant · Apply) · Yield filter card (MRP controller, line, order type,
// consumption source, packing type, unit) · tabs Overview / Upstream / Downstream. In a stage tab, clicking a chart
// narrows that tab's order list (chip ✕, same click again or Esc clears it). "View POs" opens the orders of a check.
// Pack loss: coming soon. Data: /api/yield/* (lib/queries/yield.ts). Spec: docs/FEATURES.md → Yield Page.

import { withBase } from "@/lib/basePath";
import { prodToday, prodYearStart } from "@/lib/kpi/productionDay";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header, withFreshPresetDates } from "@/components/layout/Header";
import { FloatingChat } from "@/components/chat/FloatingChat";
import { LossPartToggle, type LossPart } from "@/components/yield/YieldKPICard";
import { trackFilterApplied, trackReportViewed, trackTabSwitched } from "@/lib/analytics/events";
import { cn } from "@/lib/ui/utils";
import { PackLossCard, PickChip, YieldFilterCard } from "@/components/yield/YieldParts";
import { YieldOverview } from "@/components/yield/YieldOverview";
import { YieldUpstream } from "@/components/yield/YieldUpstream";
import { YieldDownstream } from "@/components/yield/YieldDownstream";
import { PoDrawer } from "@/components/yield/YieldVisuals";
import {
  YieldUnitContext, ordersUrl, useYieldDownstream, useYieldOptions, useYieldOrders, useYieldUpstream,
  type OrdersQuery, type YieldPageFilters, type YieldUnit,
} from "@/components/yield/useYield";
import { dimsKey, togglePick, type CheckDef, type YieldDims, type YieldGrain, type YieldPick, type YieldStage } from "@/lib/yield/yieldFilters";

const DEFAULT_FILTERS: YieldPageFilters = {
  plant: "All Plant",
  startDate: prodYearStart(),
  endDate: prodToday(),
  period: "YTD",
};

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "upstream", label: "Upstream" },
  { id: "downstream", label: "Downstream" },
] as const;
type TabId = (typeof TABS)[number]["id"];


const FIRST_PAGE: OrdersQuery = { page: 0, q: "", sort: "loss", dir: "desc" };

export default function YieldPage() {
  const { status } = useSession();
  const router = useRouter();
  const authed = status === "authenticated";
  const [lastUpdated, setLastUpdated] = useState<Date>();
  const [filters, setFilters] = useState<YieldPageFilters>(() => {
    try {
      const stored = typeof window === "undefined" ? null : localStorage.getItem("ct-filters");
      if (!stored) return DEFAULT_FILTERS;
      const s = JSON.parse(stored) as Partial<YieldPageFilters>;
      return withFreshPresetDates({
        plant: s.plant ?? DEFAULT_FILTERS.plant,
        startDate: s.startDate ?? DEFAULT_FILTERS.startDate,
        endDate: s.endDate ?? DEFAULT_FILTERS.endDate,
        period: s.period ?? DEFAULT_FILTERS.period,
      });
    } catch { return DEFAULT_FILTERS; }
  });
  const [plants, setPlants] = useState<string[]>(["All Plant"]);
  const [part, setPart] = useState<LossPart>("bulk");
  const [tab, setTab] = useState<TabId>("overview");
  const [dims, setDims] = useState<YieldDims>({});
  const [grain, setGrain] = useState<YieldGrain>("month");
  const [unit, setUnit] = useState<YieldUnit>("t");
  const [pick, setPick] = useState<YieldPick | null>(null);
  const [listQuery, setListQuery] = useState<OrdersQuery>(FIRST_PAGE);
  const [drawer, setDrawer] = useState<{ stage: YieldStage; def: CheckDef } | null>(null);
  const [drawerQuery, setDrawerQuery] = useState<OrdersQuery>(FIRST_PAGE);
  const onPick = useCallback((p: YieldPick) => setPick((cur) => togglePick(cur, p)), []);

  // Any filter change clears the click filter and goes back to page 1; Esc clears the click filter
  useEffect(() => { setPick(null); }, [filters.plant, filters.startDate, filters.endDate, filters.period, dimsKey(dims)]);
  useEffect(() => { setListQuery((q) => ({ ...q, page: 0 })); }, [filters, dims, pick, tab]);
  useEffect(() => {
    if (!pick || drawer) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") setPick(null); };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [pick, drawer]);

  useEffect(() => { if (status === "unauthenticated") router.replace(withBase("/login")); }, [status, router]);
  useEffect(() => { setLastUpdated(new Date()); }, []);
  useEffect(() => {
    if (!authed) return;
    trackReportViewed("yield");
    fetch(withBase("/api/dashboard/plants"))
      .then((r) => r.json())
      .then((d) => { if (Array.isArray(d?.plants)) setPlants(d.plants); })
      .catch(() => {});
  }, [authed]);

  const switchTab = (next: TabId) => {
    setTab(next);
    setPick(null);
    setListQuery(FIRST_PAGE);
    trackTabSwitched({ report: "yield", tab: next });
  };
  const openDrawer = useCallback((stage: YieldStage, def: CheckDef) => { setDrawerQuery(FIRST_PAGE); setDrawer({ stage, def }); }, []);
  const closeDrawer = useCallback(() => setDrawer(null), []);

  // Overview needs both stages; a stage tab only its own. The order list only in the open stage tab.
  const bulk = authed && part === "bulk";
  // Overview offers only Line · Order type · Consumption source: a SKU group / Packing type / product filter set on a
  // stage tab stays saved for that tab but does not filter Overview, where it is not shown (2026-12-18)
  const viewDims: YieldDims = tab === "overview" ? { line: dims.line, orderType: dims.orderType, source: dims.source } : dims;
  const up = useYieldUpstream(filters, viewDims, grain, bulk && tab !== "downstream");
  const dn = useYieldDownstream(filters, viewDims, grain, bulk && tab !== "upstream");
  const stage: YieldStage = tab === "downstream" ? "downstream" : "upstream";
  const orders = useYieldOrders(stage, filters, dims, pick, listQuery, bulk && tab !== "overview");
  const drawerPick: YieldPick | null = drawer ? { dim: "check", value: drawer.def.key, label: drawer.def.label } : null;
  const drawerOrders = useYieldOrders(drawer?.stage ?? "upstream", filters, dims, drawerPick, drawerQuery, !!drawer);
  const options = useYieldOptions(filters, viewDims, authed);

  if (status === "loading") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FA]">
        <div className="w-6 h-6 border-2 border-[#1E4076] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const failed = part === "bulk" && ((tab !== "downstream" && up.error && !up.data) || (tab !== "upstream" && dn.error && !dn.data));
  const tabProps = {
    filters, dims: viewDims,
    grain, onGrain: setGrain, pick, onPick,
    orders: orders.data, ordersLoading: orders.loading, query: listQuery, onQuery: setListQuery,
    csvUrl: ordersUrl(stage, filters, dims, pick, listQuery, true),
    onView: (def: CheckDef) => openDrawer(stage, def),
  };

  return (
    <YieldUnitContext.Provider value={unit}>
      <div className="flex h-screen overflow-hidden bg-[#F7F8FA]">
        <Sidebar />

        <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
          <Header
            plants={plants}
            initialFilters={filters}
            onFilterChange={({ plant, startDate, endDate, period }) => {
              const next = { plant, startDate, endDate, period: period ?? "" };
              setFilters(next);
              try {
                const prev = JSON.parse(localStorage.getItem("ct-filters") ?? "{}");
                localStorage.setItem("ct-filters", JSON.stringify({ ...prev, ...next }));
              } catch { /* ignore */ }
              setLastUpdated(new Date());
              trackFilterApplied("yield", "apply", { period: period ?? "", plant: plant ?? "All" });
            }}
            views={[]}
            activeView=""
            onViewChange={() => {}}
            onRefresh={() => setLastUpdated(new Date())}
            isLoading={false}
            lastUpdated={lastUpdated}
            alertCount={0}
            alerts={[]}
            pageTitle="Yield"
          />

          <main className="flex-1 overflow-y-auto min-h-0 px-5 py-4 flex flex-col gap-4">
            <div className="flex items-center gap-2" style={{ fontFamily: "Lato, sans-serif" }}>
              <LossPartToggle value={part} onChange={setPart} />
            </div>

            {part === "pack" ? <PackLossCard /> : (
              <>
                <YieldFilterCard
                  dims={dims} onChange={setDims} options={options.data} loading={options.loading}
                  tab={tab} unit={unit} onUnit={setUnit}
                />

                <div className="border-b border-slate-200 flex items-center gap-5" role="tablist">
                  {TABS.map((t) => (
                    <button
                      key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => switchTab(t.id)}
                      className={cn("relative pb-2 text-[13px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1E4076]",
                        tab === t.id ? "text-slate-900 font-semibold" : "text-slate-500 hover:text-slate-800")}
                    >
                      {t.label}
                      {tab === t.id && <span className="absolute -bottom-px left-0 right-0 h-[2px] bg-[#1E4076] rounded-full" />}
                    </button>
                  ))}
                  <div className="flex-1" />
                  <div className="pb-1.5"><PickChip pick={pick} onClear={() => setPick(null)} /></div>
                </div>

                {failed && (
                  <div role="alert" className="rounded-lg border border-[#fbd5d1] bg-[#fef4f3] px-4 py-3 text-[12px] text-[#b42318]">
                    Bulk loss data could not be loaded. The Yield tables live in the ClickHouse warehouse; check the data source connection and try again.
                  </div>
                )}

                <div className="pb-4">
                  {tab === "overview" && (
                    <YieldOverview
                      up={up.data} dn={dn.data} upLoading={up.loading} dnLoading={dn.loading} grain={grain} onGrain={setGrain}
                      onView={openDrawer}
                    />
                  )}
                  {tab === "upstream" && <YieldUpstream data={up.data} loading={up.loading} {...tabProps} />}
                  {tab === "downstream" && <YieldDownstream data={dn.data} loading={dn.loading} {...tabProps} />}
                </div>
              </>
            )}
          </main>
        </div>

        {drawer && (
          <PoDrawer
            title={`${drawer.stage === "upstream" ? "Upstream" : "Downstream"} · ${drawer.def.label}`}
            rule={drawer.def.rule} code={drawer.def.code} stage={drawer.stage}
            data={drawerOrders.data} loading={drawerOrders.loading} query={drawerQuery} onQuery={setDrawerQuery}
            csvUrl={ordersUrl(drawer.stage, filters, dims, drawerPick, drawerQuery, true)}
            onClose={closeDrawer}
          />
        )}

        <FloatingChat filters={filters} />
      </div>
    </YieldUnitContext.Provider>
  );
}
