"use client";

import { withBase } from "@/lib/basePath";
import { useRef, useState, useEffect, useCallback, useMemo } from "react";
import { ChevronDown, Check } from "lucide-react";
import { Fade } from "@/components/ui/Fade";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { cn } from "@/lib/ui/utils";
import { type StageStdPoint } from "@/components/lead-time/LeadTimeStageStdChart";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { LINE_THEME, LineTooltip } from "@/components/charts/StandardLine";
import { ResponsiveBar, type BarCustomLayerProps, type BarDatum } from "@nivo/bar";
import { STAGE_ORDER, stageLabel, PROCESS_GROUPS } from "@/lib/lead-time/leadTimeStages";
import { dimsKey, dimsToParams } from "@/lib/lead-time/leadTimeFilters";
import { FIELD, FIELD_ON, MENU, MENU_ITEM, MENU_ITEM_ON, MENU_ITEM_OFF } from "@/components/ui/FilterField";
import { type LtUnit, type TacticalFilters, ltFactor } from "@/components/tactical/types";

// ── Pareto Lead Time chart (Tactical) ─────────────────────────────────────────
// Replaces LeadTimeStageStdChart. Fetches /api/lead-time/charts (stages key).
// Toggle 1: Group Process (POSITION/attached) vs Process (individual activity/stage).
// Toggle 2: Pareto (desc by total) vs Sequence (STAGE_ORDER).

type ParetoStageData = { stage: string; activity: string; activityId: number; sequence: number | null; attached: string; category: "VA" | "NNVA" | "UNVA"; days: number };

interface ParetoRow extends BarDatum {
  stage: string;
  label: string;
  VA: number; NNVA: number; UNVA: number;
  total: number;
  cumPct: number;
}

const PARETO_CAT_COLORS = { VA: "#067647", NNVA: "#f59e0b", UNVA: "#d92d20" } as const;
const PARETO_CUMUL_COLOR = "#16305C";
const PARETO_STD_COLOR = "#101828";
const PARETO_MARGIN = { top: 10, right: 48, bottom: 40, left: 40 };
// Process mode has ~40 bars: names are rotated −35° so every one shows (extra bottom / left room for the slant)
const PARETO_MARGIN_PROCESS = { top: 10, right: 48, bottom: 96, left: 56 };
const PARETO_TICK_FILL = "#667085";

const paretoSeq = (stage: string) => {
  if (stage === "WIP") return STAGE_ORDER.length + 1;
  const i = (STAGE_ORDER as readonly string[]).indexOf(stage);
  return i === -1 ? STAGE_ORDER.length : i;
};

export function TacticalParetoChart({
  filters, stageStd, stageLoading, unit = "days", onlyActivities, detailHref = "/lead-time?tab=pareto",
  showExtendedFilters = false, scope = "created", metric = "gross", refreshKey = 0,
}: {
  filters: TacticalFilters; stageStd: StageStdPoint[]; stageLoading: boolean; unit?: LtUnit;
  /** Gross starts at PO Created / Released; bars = gross or nett split (ltSplitSql) — they add up to that lead time */
  scope?: "created" | "released";
  metric?: "gross" | "nett";
  refreshKey?: number;
  /** Show only these ACTIVITY codes (Lead Time page Activity filter) */
  onlyActivities?: string[];
  /** "Open detail →" link; null hides it (already on the detail page) */
  detailHref?: string | null;
  /** Show extra category + WIP toggles (Lead Time Analysis tab) */
  showExtendedFilters?: boolean;
}) {
  const [rawStages, setRawStages] = useState<ParetoStageData[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState<"pareto" | "sequence">("pareto");
  const [group, setGroup] = useState<"group" | "process">("group");
  const [wip, setWip] = useState<"tahap" | "with-wip">("with-wip");
  const [categoryFilter, setCategoryFilter] = useState<"all" | "VA" | "NNVA" | "UNVA">("all");
  const [catOpen, setCatOpen] = useState(false);
  const catRef = useRef<HTMLDivElement>(null);
  const [cumHover, setCumHover] = useState<{ row: ParetoRow; clientX: number; clientY: number } | null>(null);

  useEffect(() => {
    if (!catOpen) return;
    const h = (e: MouseEvent) => { if (catRef.current && !catRef.current.contains(e.target as Node)) setCatOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [catOpen]);

  useEffect(() => {
    const params = new URLSearchParams({ plant: filters.plant, startDate: filters.startDate, endDate: filters.endDate });
    if (filters.period) params.set("period", filters.period);
    params.set("scope", scope);
    params.set("metric", metric);
    dimsToParams(filters.lt, params);
    setLoading(true);
    // Stale-response guard: a slower earlier response must not land after the current filter's (2026-12-18)
    let cancelled = false;
    fetch(withBase(`/api/lead-time/charts?${params}`))
      .then(r => r.json())
      .then(d => { if (!cancelled) setRawStages(d.stages ?? null); })
      .catch(() => { if (!cancelled) setRawStages(null); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.plant, filters.startDate, filters.endDate, filters.period, dimsKey(filters.lt), scope, metric, refreshKey]);

  const f = ltFactor(unit);
  const stdMap = useMemo(() => new Map(stageStd.map(s => [s.stage, s.std * f])), [stageStd, f]);

  const stageToProcessGroup = (stage: string): string => {
    const grp = PROCESS_GROUPS.find((g) => (g.stages as readonly string[]).includes(stage));
    return grp ? grp.label : stage;
  };

  const rows = useMemo((): ParetoRow[] => {
    const src = (rawStages ?? []).filter((r) => {
      if (onlyActivities?.length && !onlyActivities.includes(r.activity)) return false;
      // "Tahap" = exclude WIP rows; "Tahap dan WIP" = include (default)
      if (showExtendedFilters && wip === "tahap" && r.stage === "WIP") return false;
      // Category filter: only rows of the selected category
      if (showExtendedFilters && categoryFilter !== "all" && r.category !== categoryFilter) return false;
      return true;
    });

    // In group mode with "with-wip": WIP rows use their own stage key so WIP appears as a separate bar.
    // In group mode with "stages": WIP rows were already filtered out above.
    // In process mode: always key by activity.
    const groupKey = (r: ParetoStageData) => {
      if (group !== "group") return r.activity;
      if (showExtendedFilters && wip === "with-wip" && r.stage === "WIP") return r.stage;
      return stageToProcessGroup(r.attached);
    };

    // Seq = process flow: lowest ACTIVITY_SEQUENCE per bar.
    const seqOf = new Map<string, number>();
    for (const r of src) {
      const key = groupKey(r);
      const seq = r.sequence ?? Infinity;
      if (seq < (seqOf.get(key) ?? Infinity)) seqOf.set(key, seq);
    }

    const byKey = new Map<string, Record<"VA" | "NNVA" | "UNVA", number>>();
    for (const r of src) {
      const key = groupKey(r);
      if (!byKey.has(key)) byKey.set(key, { VA: 0, NNVA: 0, UNVA: 0 });
      byKey.get(key)![r.category] += r.days;
    }
    const list: ParetoRow[] = Array.from(byKey.entries())
      .map(([stage, v]) => ({
        stage,
        label: group === "group" ? stage : stageLabel(stage),
        VA: v.VA * f, NNVA: v.NNVA * f, UNVA: v.UNVA * f,
        total: (v.VA + v.NNVA + v.UNVA) * f, cumPct: 0,
      }))
      .filter(r => r.total > 0.005 * f);

    list.sort(sort === "pareto"
      ? (a, b) => b.total - a.total
      // Fallback for rows without ACTIVITY_SEQUENCE: STAGE_ORDER (group) / end of the axis (process)
      : (a, b) => (seqOf.get(a.stage) ?? (group === "group" ? 1000 + paretoSeq(a.stage) : 9999))
                - (seqOf.get(b.stage) ?? (group === "group" ? 1000 + paretoSeq(b.stage) : 9999)));

    const grand = list.reduce((s, r) => s + r.total, 0);
    let run = 0;
    for (const r of list) { run += r.total; r.cumPct = grand > 0 ? (run / grand) * 100 : 0; }
    return list;
  }, [rawStages, group, sort, f, onlyActivities, wip, categoryFilter, showExtendedFilters]);

  const CumulativeLayer = useCallback(({ bars, innerWidth, innerHeight }: BarCustomLayerProps<ParetoRow>) => {
    const centers = new Map<string, number>();
    for (const b of bars) centers.set(String(b.data.indexValue), b.x + b.width / 2);
    const pts = rows
      .map(r => ({ row: r, x: centers.get(r.label), y: innerHeight * (1 - r.cumPct / 100) }))
      .filter((p): p is { row: ParetoRow; x: number; y: number } => p.x !== undefined);
    return (
      <g style={{ pointerEvents: "none" }}>
        {[0, 25, 50, 75, 100].map(t => (
          <text key={t} x={innerWidth + 8} y={innerHeight * (1 - t / 100)} dominantBaseline="middle"
            style={{ fontSize: 10, fill: "#a0a6b1", fontFamily: "inherit" }}>{t}%</text>
        ))}
        {pts.length > 1 && (
          <polyline points={pts.map(p => `${p.x},${p.y}`).join(" ")}
            fill="none" stroke={PARETO_CUMUL_COLOR} strokeWidth={1.75} strokeLinejoin="round" />
        )}
        {pts.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y}
            r={cumHover?.row.label === p.row.label ? 4.5 : 3.5}
            fill="white" stroke={PARETO_CUMUL_COLOR} strokeWidth={1.75} />
        ))}
        {pts.map((p, i) => (
          <circle key={`h${i}`} cx={p.x} cy={p.y} r={9} fill="transparent"
            style={{ pointerEvents: "all", cursor: "default" }}
            onMouseEnter={(e: React.MouseEvent<SVGCircleElement>) => setCumHover({ row: p.row, clientX: e.clientX, clientY: e.clientY })}
            onMouseLeave={() => setCumHover(null)} />
        ))}
      </g>
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, cumHover]);

  const StdLayer = useCallback(({ bars, yScale }: BarCustomLayerProps<ParetoRow>) => {
    const y = yScale as (v: number) => number;
    const firstByStage = new Map<string, typeof bars[0]>();
    for (const b of bars) { if (!firstByStage.has(b.data.data.stage)) firstByStage.set(b.data.data.stage, b); }
    return (
      <g style={{ pointerEvents: "none" }}>
        {Array.from(firstByStage.values()).map(b => {
          const std = stdMap.get(b.data.data.stage) ?? 0;
          if (std <= 0) return null;
          return (
            <circle key={b.data.data.stage} cx={b.x + b.width / 2} cy={y(std)} r={3.5}
              fill={PARETO_STD_COLOR} stroke="white" strokeWidth={1} />
          );
        })}
      </g>
    );
  }, [stdMap]);

  const isLoading = loading || stageLoading;
  const margin = group === "process" ? PARETO_MARGIN_PROCESS : PARETO_MARGIN;
  const maxTotal = rows.reduce((m, r) => Math.max(m, r.total), 0);
  const yTicks = [0, 0.5, 1, 2, 5, 10, 20, 50, 100].filter(t => t <= maxTotal * 1.1);
  const hasStd = stageStd.some(s => s.std > 0);

  return (
    <div className="rounded-lg border border-[#EBEBEB] bg-white p-4">
      <div className="flex items-center justify-between mb-3 gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Pareto Lead Time</p>
            <InfoTooltip text="Net time per PO per process, summed over POs completed in the period. Bars represent average days (or hours); the standard line is the engineering estimate. Group Process merges related activities into 6 groups." size={13} width={260} />
            {detailHref && <a href={withBase(detailHref)} className="text-[11px] text-[#1E4076] font-semibold hover:underline shrink-0">Open detail →</a>}
          </div>
          <SegmentedToggle<"group" | "process">
            options={[{ key: "group", label: "Group Process" }, { key: "process", label: "Process" }]}
            value={group}
            onChange={setGroup}
          />
          <SegmentedToggle<"pareto" | "sequence">
            options={[{ key: "pareto", label: "Pareto" }, { key: "sequence", label: "Sequence" }]}
            value={sort}
            onChange={setSort}
          />
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {showExtendedFilters && (
            <div className="relative" ref={catRef}>
              <button
                onClick={() => setCatOpen((o) => !o)}
                aria-haspopup="listbox"
                aria-expanded={catOpen}
                className={cn(FIELD, FIELD_ON, "justify-between gap-2 min-w-[80px]")}
              >
                <span>{categoryFilter === "all" ? "All categories" : categoryFilter}</span>
                <ChevronDown size={11} className={cn("text-slate-400 shrink-0 transition-transform duration-150", catOpen && "rotate-180")} />
              </button>
              {catOpen && (
                <div className={cn(MENU, "w-[max(100%,100px)]")} role="listbox">
                  {(["all", "VA", "NNVA", "UNVA"] as const).map((v) => (
                    <button key={v} role="option" aria-selected={categoryFilter === v}
                      onClick={() => { setCategoryFilter(v); setCatOpen(false); }}
                      className={cn(MENU_ITEM, categoryFilter === v ? MENU_ITEM_ON : MENU_ITEM_OFF)}>
                      <span>{v === "all" ? "All categories" : v === "VA" ? "VA – Value Added" : v === "NNVA" ? "NNVA – Non-Value Added" : "UNVA – Waste"}</span>
                      {categoryFilter === v && <Check size={10} className="text-[#1E4076] shrink-0" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {showExtendedFilters && (
            <SegmentedToggle<"tahap" | "with-wip">
              options={[{ key: "tahap", label: "Stages" }, { key: "with-wip", label: "Stages + WIP" }]}
              value={wip}
              onChange={setWip}
            />
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="h-[280px] bg-gray-50 rounded animate-pulse" />
      ) : rows.length === 0 ? (
        <div className="h-[280px] flex items-center justify-center text-[11px] text-gray-400">No data for selected period</div>
      ) : (
        <Fade depKey={`${group}|${sort}|${unit}|${scope}|${metric}|${wip}|${categoryFilter}|${filters.plant}|${filters.period}|${filters.startDate}|${filters.endDate}|${dimsKey(filters.lt)}|${onlyActivities?.join(",")}|${rows.length}|${rows[0]?.stage}`}>
        {/* Fades on Group Process / Process, Par / Seq, WIP, category, unit and new data */}
        <div style={{ height: group === "process" ? 336 : 280, position: "relative" }} onMouseLeave={() => setCumHover(null)}>
          <ResponsiveBar<ParetoRow>
            data={rows}
            keys={["VA", "NNVA", "UNVA"]}
            indexBy="label"
            theme={LINE_THEME}
            margin={margin}
            padding={0.32}
            groupMode="stacked"
            colors={({ id }) => PARETO_CAT_COLORS[id as keyof typeof PARETO_CAT_COLORS]}
            borderRadius={2}
            enableLabel={false}
            enableGridX={false}
            valueScale={{ type: "symlog", constant: 1 }}
            gridYValues={yTicks}
            axisLeft={{ tickSize: 0, tickPadding: 8, tickValues: yTicks, format: (v) => Number(v).toFixed(1) }}
            axisBottom={{
              tickSize: 0,
              renderTick: (t) => group === "process" ? (
                <g transform={`translate(${t.x},${t.y + 8})`}>
                  <text textAnchor="end" dominantBaseline="middle" transform="rotate(-35)"
                    style={{ fontSize: 9.5, fill: PARETO_TICK_FILL, fontFamily: "inherit" }}>
                    {String(t.value)}
                  </text>
                </g>
              ) : (
                <g transform={`translate(${t.x},${t.y + 14})`}>
                  <text textAnchor="middle" dominantBaseline="middle"
                    style={{ fontSize: 10.5, fill: PARETO_TICK_FILL, fontFamily: "inherit" }}>
                    {String(t.value)}
                  </text>
                </g>
              ),
            }}
            layers={["grid", "axes", "bars", StdLayer, CumulativeLayer]}
            tooltip={({ id, data: d }) => {
              const std = stdMap.get(d.stage) ?? 0;
              const catRows = ([
                { label: "VA",   color: PARETO_CAT_COLORS.VA,   value: Number(d.VA).toFixed(2),   unit, strong: id === "VA"   },
                { label: "NNVA", color: PARETO_CAT_COLORS.NNVA, value: Number(d.NNVA).toFixed(2), unit, strong: id === "NNVA" },
                { label: "UNVA", color: PARETO_CAT_COLORS.UNVA, value: Number(d.UNVA).toFixed(2), unit, strong: id === "UNVA" },
              ] as const).filter(r => categoryFilter === "all" || r.label === categoryFilter);
              return (
                <LineTooltip
                  title={d.label}
                  subtitle={d.stage}
                  rows={[
                    ...catRows,
                    ...(std > 0 ? [{ label: "Standard", color: PARETO_STD_COLOR, value: std.toFixed(2), unit }] : []),
                  ]}
                  footer={{ label: "Total · cumulative", value: `${d.total.toFixed(2)} ${unit} · ${Math.round(d.cumPct)}%` }}
                />
              );
            }}
            animate={false}
            role="img"
            ariaLabel="Pareto lead time per stage, stacked by VA, NNVA and UNVA"
          />
        </div>
        {cumHover && (
          <div style={{
            position: "fixed", pointerEvents: "none", zIndex: 9999,
            left: cumHover.clientX,
            top: cumHover.clientY,
            transform: "translate(-50%, calc(-100% - 12px))",
          }}>
            <LineTooltip
              title={stageLabel(cumHover.row.stage)}
              subtitle={cumHover.row.stage}
              rows={[
                { label: "Cumulative", color: PARETO_CUMUL_COLOR, value: `${Math.round(cumHover.row.cumPct)}%` },
                { label: "Total", value: cumHover.row.total.toFixed(2), unit },
              ]}
            />
          </div>
        )}
        </Fade>
      )}

      {rows.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 mt-2">
          <span className="flex items-center gap-1.5 text-[9.5px] text-slate-500">
            <span className="w-2.5 h-2.5 rounded-full border-[1.75px] bg-white" style={{ borderColor: PARETO_CUMUL_COLOR }} />
            Cumulative
          </span>
          {(["VA", "NNVA", "UNVA"] as const).map(k => (
            <span key={k} className="flex items-center gap-1.5 text-[9.5px] text-slate-500">
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: PARETO_CAT_COLORS[k] }} />
              {k}
            </span>
          ))}
          {hasStd && (
            <span className="flex items-center gap-1.5 text-[9.5px] text-slate-500">
              <span className="w-2 h-2 rounded-full" style={{ background: PARETO_STD_COLOR }} />
              Standard
            </span>
          )}
        </div>
      )}
    </div>
  );
}
