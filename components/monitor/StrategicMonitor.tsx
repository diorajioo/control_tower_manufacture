"use client";

import { withBase } from "@/lib/basePath";
import { useEffect, useRef, useState, useCallback } from "react";
import { Droplets, Zap, Users } from "lucide-react";
import { AlertPanel } from "@/components/overview/AlertPanel";
import { TrendChart } from "@/components/overview/TrendChart";
import { LeadTimeKPICard } from "@/components/lead-time/LeadTimeKPICard";
import { OutputKPICard } from "@/components/output/OutputKPICard";
import { RegularKPICard } from "@/components/kpi-cards/RegularKPICard";
import { OEEKPICard } from "@/components/oee/OEEKPICard";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { AIRisksPanel } from "@/components/overview/AIRisksPanel";
import { AISummary } from "@/components/overview/AISummary";
import { SkeletonCard } from "@/components/layout/SkeletonCard";
import { computeAlerts, type KPIAlert } from "@/lib/kpi/alerts";
import { formatThousands } from "@/lib/ui/utils";
import { KpiHighlightTarget } from "@/components/kpi-cards/KpiHighlight";

interface KPIResponse {
  leadTime: {
    grossDays: number; grossReleasedDays?: number; nettDays: number;
    grossTrend: number | null; nettTrend: number | null;
    byPositionNett: { position: string; avgHours: number }[];
    byPositionGross: { position: string; avgHours: number }[];
    sparkline: number[];
  };
  yield: {
    bulkLossPct: number; packLossPct: number; bulkLossKg: number;
    bulkLossTrend: number | null; packLossTrend: number | null; sparkline: number[];
  };
  rightFirstTime: { value: number; trend: number | null; sparkline: number[] };
  output: {
    bulkQty: number; fgQty: number;
    fgPrev?: number; bulkPrev?: number;
    fgTrend: number | null; bulkTrend: number | null;
    sparkline: number[]; bulkSparkline: number[];
  };
  oee: {
    value: number; availability: number; quality: number; performance: number;
    prevValue: number; prevAvailability: number; prevQuality: number; prevPerformance: number;
    byPlant: { PLANT: string; OEE: number; AVAILABILITY: number; QUALITY: number; PERFORMANCE: number }[];
    trend: number | null; sparkline: number[];
  };
  productivity: {
    e2e: number; e2ePrev?: number; upstream: number; downstream: number;
    manhours: number; avgOperators: number; e2eTrend?: number | null; sparkline: number[];
  };
}

export interface MonitorFilters {
  plant: string; period: string; startDate: string; endDate: string; dataLevel: string;
}

export function StrategicMonitor({ filters }: { filters: MonitorFilters; onExit?: () => void }) {
  const [kpi,          setKpi]          = useState<KPIResponse | null>(null);
  const [loading,      setLoading]      = useState(true);
  const [alerts,       setAlerts]       = useState<KPIAlert[]>([]);
  const [kpiType,      setKpiType]      = useState("leadtime");
  const [outputMode,   setOutputMode]   = useState<"fg" | "bulk">("fg");
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const summaryAbort = useRef<AbortController | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({
      plant: filters.plant, startDate: filters.startDate,
      endDate: filters.endDate, period: filters.period,
    });
    try {
      const data = await fetch(withBase(`/api/dashboard/kpi?${params}`)).then((r) => r.json()) as KPIResponse;
      if (!data?.leadTime) return;
      setKpi(data);
      setAlerts(computeAlerts({
        leadTime:       { value: data.leadTime?.grossDays    ?? 0,   trend: data.leadTime?.grossTrend    ?? null },
        yield:          { bulkLossPct: data.yield?.bulkLossPct ?? 0, packLossPct: data.yield?.packLossPct ?? 0, bulkLossTrend: data.yield?.bulkLossTrend ?? null, packLossTrend: data.yield?.packLossTrend ?? null },
        rightFirstTime: { value: data.rightFirstTime?.value  ?? 100, trend: data.rightFirstTime?.trend   ?? null },
        oee:            { value: data.oee?.value              ?? 100, trend: data.oee?.trend              ?? null },
      }));
    } catch { /* silent */ }
    finally { setLoading(false); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.plant, filters.startDate, filters.endDate, filters.period]);

  useEffect(() => {
    fetchData();
    return () => summaryAbort.current?.abort();
  }, [fetchData]);

  const visibleAlerts = alerts.filter((a) => !dismissedIds.has(a.id));
  const critAlerts    = visibleAlerts.filter((a) => a.severity === "critical");
  const handleDismiss = (id: string) => setDismissedIds((prev) => new Set(Array.from(prev).concat(id)));

  return (
    <div className="h-full flex flex-col px-5 py-3 gap-2.5 overflow-hidden">

      <AISummary kpi={kpi} filters={filters} ready={!loading && kpi !== null} />

      {critAlerts.length > 0 && (
        <AlertPanel alerts={critAlerts} onDismiss={handleDismiss} plant={filters.plant} period={filters.period} />
      )}

      {/* Row 1: Lead Time · Output · E2E Productivity */}
      <div className="grid grid-cols-3 gap-2.5 shrink-0">
        {loading ? (
          Array.from({ length: 3 }).map((_, i) => <SkeletonCard key={i} />)
        ) : (
          <>
            <KpiHighlightTarget id="leadtime">
              <LeadTimeKPICard
                compact
                insightId="leadtime"
                showBreakdown={false}
                onSparkClick={() => setKpiType("leadtime")}
                grossDays={kpi?.leadTime?.grossDays ?? 0}
                nettDays={kpi?.leadTime?.nettDays ?? 0}
                grossTrend={kpi?.leadTime?.grossTrend ?? null}
                nettTrend={kpi?.leadTime?.nettTrend ?? null}
                byPositionGross={kpi?.leadTime?.byPositionGross ?? []}
                sparkline={kpi?.leadTime?.sparkline ?? []}
                hasAlert={visibleAlerts.some((a) => a.id.startsWith("leadtime"))}
              />
            </KpiHighlightTarget>
            <KpiHighlightTarget id="output">
              <OutputKPICard
                compact
                insightId="output"
                mode={outputMode}
                onModeChange={setOutputMode}
                onSparkClick={() => setKpiType("output")}
                fgQty={kpi?.output?.fgQty ?? 0}
                bulkQty={kpi?.output?.bulkQty ?? 0}
                fgTrend={kpi?.output?.fgTrend ?? null}
                bulkTrend={kpi?.output?.bulkTrend ?? null}
                sparkline={kpi?.output?.sparkline ?? []}
                bulkSparkline={kpi?.output?.bulkSparkline ?? []}
                fgPrev={kpi?.output?.fgPrev}
                bulkPrev={kpi?.output?.bulkPrev}
              />
            </KpiHighlightTarget>
            <KpiHighlightTarget id="productivity">
              <RegularKPICard
                compact
                label="E2E Productivity"
                insightId="productivity"
                icon={<Users size={13} color="#8b5cf6" strokeWidth={1.75} />}
                value={kpi ? (kpi.productivity?.e2e ?? 0).toFixed(1) : "—"}
                unit="pcs/manhour"
                sparkUnit="pcs/mh"
                trend={kpi?.productivity?.e2eTrend ?? null}
                info="Output per operator manhour, end to end"
                targetText="Target not defined"
                priorSuffix={kpi?.productivity?.e2ePrev ? `(${kpi.productivity.e2ePrev.toFixed(1)})` : undefined}
                onSparkClick={() => setKpiType("productivity")}
                sparkline={kpi?.productivity?.sparkline ?? []}
                footerRight={kpi?.productivity?.manhours ? `${formatThousands(Math.round(kpi.productivity.manhours))} mh` : undefined}
              />
            </KpiHighlightTarget>
          </>
        )}
      </div>

      {/* Row 2: OEE · Yield Loss · Energy */}
      <div className="grid grid-cols-3 gap-2.5 shrink-0">
        {loading ? (
          Array.from({ length: 3 }).map((_, i) => <SkeletonCard key={i} />)
        ) : (
          <>
            <OEEKPICard
              oee={kpi?.oee}
              toggle={
                <SegmentedToggle
                  ariaLabel="OEE view"
                  options={[{ key: "oee", label: "OEE" }, { key: "sku", label: "OEE SKU", locked: true }]}
                  value="oee"
                  onChange={() => {}}
                />
              }
              onSparkClick={() => setKpiType("oee")}
              insightId="oee"
            />
            <KpiHighlightTarget id="yield">
              <RegularKPICard
                compact noData inverse
                label="Yield Loss"
                icon={<Droplets size={13} color="#f59e0b" strokeWidth={1.75} />}
                value="—" unit="%"
                info="Bulk and pack loss as % of input. No data yet: CT_MANUF_KEMAS not connected."
                targetText="Target ≤ 3%"
              />
            </KpiHighlightTarget>
            <KpiHighlightTarget id="energy">
              <RegularKPICard
                compact noData inverse
                label="Energy"
                icon={<Zap size={13} color="#eab308" strokeWidth={1.75} />}
                value="—" unit="kWh/unit"
                info="Energy per unit produced. No data yet: no source table."
                targetText="Target not defined"
              />
            </KpiHighlightTarget>
          </>
        )}
      </div>

      {/* Row 3: Trend chart + AI Risks — fills all remaining vertical space */}
      <div
        className="flex-1 min-h-0 grid gap-2.5"
        style={{ gridTemplateColumns: "2fr 1fr" }}
      >
        {loading ? (
          <>
            <div className="bg-white rounded-lg border border-[#EBEBEB] animate-pulse" />
            <div className="bg-white rounded-lg border border-[#EBEBEB] animate-pulse" />
          </>
        ) : (
          <>
            <TrendChart filters={filters} kpiType={kpiType} onKpiChange={setKpiType} outputMode={outputMode} fillHeight />
            <AIRisksPanel kpi={kpi} alerts={visibleAlerts} filters={filters} ready={!loading && kpi !== null} />
          </>
        )}
      </div>

    </div>
  );
}
