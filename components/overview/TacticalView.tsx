"use client";

import { withBase } from "@/lib/basePath";
import { useRef, useState, useEffect, useCallback, useMemo } from "react";
import { ChevronDown, Check } from "lucide-react";
import { Fade } from "@/components/ui/Fade";
import { FloatingTooltip } from "@/components/ui/FloatingTooltip";
import { outputParams, priorYearParams, togglePick, pickOpacity, type OutputPick, type OutputPickDim } from "@/components/output/outputPick";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { cn } from "@/lib/ui/utils";
import { StatusDot } from "@/components/ui/StatusDot";
import { LeadTimePlantTable, type PlantBreakdown, type PlantActivity } from "@/components/lead-time/LeadTimePlantTable";
import type { StageStdPoint } from "@/components/lead-time/LeadTimeStageStdChart";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { ToggleSelect } from "@/components/ui/ToggleSelect";
import { LINE_THEME, LineTooltip, TOOLTIP_COLORS, hexToRgba, isoWeekLabel } from "@/components/charts/StandardLine";
import { PLANT_COLORS, SERIES_COLORS } from "@/lib/ui/chartConfig";
import { LEAD_TIME_TARGET_DAYS } from "@/lib/lead-time/leadTimeDefinition";
import { outputAchievementStatus } from "@/lib/kpi/alerts";
import { StatusPill } from "@/components/kpi-cards/KpiCardParts";
import { LeadTimeGaugeBar } from "@/components/lead-time/LeadTimeGaugeBar";
import { ResponsiveBar, type BarCustomLayerProps, type BarDatum } from "@nivo/bar";
import { STAGE_ORDER, stageLabel, PROCESS_GROUPS } from "@/lib/lead-time/leadTimeStages";
import { useT, type TranslationKey } from "@/lib/ui/i18n";
import { dimsKey, dimsToParams, type LtDims } from "@/lib/lead-time/leadTimeFilters";
import { FIELD, FIELD_ON, MENU, MENU_ITEM, MENU_ITEM_ON, MENU_ITEM_OFF, MultiSelectField } from "@/components/ui/FilterField";
import { LeadTimeHistogram } from "@/components/lead-time/LeadTimeHistogram";
import { OutputMixRow } from "@/components/output/OutputMixRow";

// ── Types ─────────────────────────────────────────────────────────────────────

interface KPI {
  leadTime: {
    grossDays: number; nettDays: number;
    grossTrend: number | null; nettTrend: number | null;
    sparkline: number[];
    composition?: {
      vaDays: number; nnvaDays: number; unvaDays: number; wipDays: number;
      vaPrev: number; nnvaPrev: number; unvaPrev: number; wipPrev: number;
      vaTrend: number | null; nnvaTrend: number | null;
      unvaTrend: number | null; wipTrend: number | null;
      vaMonthly: number[]; nnvaMonthly: number[];
      unvaMonthly: number[]; wipMonthly: number[];
      vaWeekly: number[]; nnvaWeekly: number[];
      unvaWeekly: number[]; wipWeekly: number[];
    };
    groupProcess?: { activity: string; avgDays: number; pct: number; poCount: number }[];
    maxGrossDays?: number;
    avgPoStageDays?: number;
    poCount?: number;
    onTimeCount?: number;
    atRiskCount?: number;
    lateCount?: number;
  };
  output: {
    fgQty: number; fgPrev?: number; bulkQty: number; bulkPrev?: number;
    fgTrend: number | null; bulkTrend: number | null;
    sparkline: number[]; bulkSparkline: number[];
    skuCount?: number; poCount?: number;
    byForm?: { form: string; qty: number }[];
    plantDrivers?: { plant: string; fg: number; fgPrev?: number | null }[];
  };
  productivity: {
    e2e: number; e2ePrev?: number; e2eTrend?: number | null; sparkline: number[];
    stages?: Record<"mixing" | "filpac", { value: number; prev?: number; trend: number | null; sparkline: number[] }>;
  };
  oee: { value: number; quality: number; performance: number; trend: number | null; sparkline: number[] };
  yield: { bulkLossPct: number; packLossPct: number; bulkLossTrend: number | null; packLossTrend: number | null };
}

export interface TacticalFilters {
  plant: string;
  startDate: string;
  endDate: string;
  period?: string;
  /** Lead Time page filters (lib/lead-time/leadTimeFilters.ts) — the Lead Time page reuses TacticalParetoChart */
  lt?: LtDims;
}

interface TacticalViewProps {
  kpi: KPI | null;
  loading: boolean;
  plantLT: { plants: PlantBreakdown[]; targetDays: number; activities: PlantActivity[] } | null;
  stageStd: StageStdPoint[];
  stageLoading: boolean;
  ltBasis: "created" | "released";
  onLtBasisChange: (b: "created" | "released") => void;
  tacticalFilters: TacticalFilters;
}

// Lead Time section toggles (next to the section title): unit and gross / nett.
type LtUnit = "days" | "hours";
type LtMeasure = "gross" | "nett";
const ltFactor = (u: LtUnit) => (u === "hours" ? 24 : 1);
/** Value in the chosen unit: days with 2 decimals, hours with 1. */
const fmtLt = (days: number, u: LtUnit) => (days * ltFactor(u)).toFixed(u === "hours" ? 1 : 2);

// ── Tabs ──────────────────────────────────────────────────────────────────────

const TABS = [
  { id: "leadtime",     label: "Lead Time"   },
  { id: "output",       label: "Output"       },
  { id: "productivity", label: "Productivity" },
  { id: "yield",        label: "Yield"        },
  { id: "oee",          label: "OEE"          },
  { id: "energy",       label: "Energy",   locked: true },
] as const;
type TabId = typeof TABS[number]["id"];

// ── Tone system ───────────────────────────────────────────────────────────────

const TONE_TREND = {
  on:      { color: "#067647", label: "On Track"     },
  risk:    { color: "#b45309", label: "At Risk"      },
  off:     { color: "#d92d20", label: "Off Track"    },
  neutral: { color: "#667085", label: "No Data"      },
} as const;

const TONE_LT = {
  on:      { color: "#067647", label: "On Track"     },
  risk:    { color: "#b45309", label: "At Risk"      },
  off:     { color: "#d92d20", label: "Off Track"    },
  neutral: { color: "#667085", label: "No Data"      },
} as const;

type ToneKey = keyof typeof TONE_TREND;

function ltToneKey(days: number, target = LEAD_TIME_TARGET_DAYS): ToneKey {
  if (!days) return "neutral";
  if (days <= target) return "on";
  if (days <= target * 1.15) return "risk";
  return "off";
}

function trendToneKey(trend: number | null, inverse = false): ToneKey {
  if (trend === null) return "neutral";
  const t = inverse ? -trend : trend;
  if (t > 0) return "on";
  if (t >= -5) return "risk";
  return "off";
}

// ── Sparkline ─────────────────────────────────────────────────────────────────

function Spark({ data }: { data: number[] }) {
  if (data.length < 2) return null;
  const min = Math.min(...data), max = Math.max(...data);
  const range = max - min || 1;
  const W = 60, H = 22;
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * W},${H - ((v - min) / range) * H}`).join(" ");
  return (
    <svg width={W} height={H} className="shrink-0 opacity-60">
      <polyline fill="none" stroke="#1E4076" strokeWidth={1.5} strokeLinejoin="round" points={pts} />
    </svg>
  );
}

// ── Tactical KPI Card — compact, works in 4–5 column grids ───────────────────

interface TKpiCardProps {
  label: string;
  value: string | null;
  unit?: string;
  trend?: number | null;
  /** Lower is better: flips trend direction for tone + arrow color */
  inverse?: boolean;
  sparkline?: number[];
  /** Label shown below sparkline e.g. "weeks" or "months" */
  sparkUnit?: string;
  /** Pass grossDays to use lead-time target-based tone ("On Track"/"At Risk"/"Off Track") */
  ltDays?: number;
  /** Absolute delta vs prior period — shown instead of trend % when provided */
  deltaAbsValue?: number | null;
  /** Unit shown alongside deltaAbsValue e.g. "days", "pcs/mh" */
  deltaUnit?: string;
  /** Override the sub-label below the value row (default: "vs prior period" / "vs target") */
  subLabel?: string;
  footerLeft?: string;
  noData?: boolean;
  /** Stacked PO-count gauge: on-time / at-risk / late vs 13-day target. */
  gaugeCounts?: { onTime: number; atRisk: number; late: number } | null;
  gaugePoCount?: number;
  gaugePoStageLabel?: string;
  /** Unit of the target delta / sub-label when ltDays is set */
  ltUnit?: LtUnit;
}

function TKpiCard({
  label, value, unit, trend = null, inverse = false,
  sparkline, sparkUnit, ltDays, deltaAbsValue, deltaUnit, subLabel, footerLeft, noData = false,
  gaugeCounts, gaugePoCount, gaugePoStageLabel, ltUnit = "days",
}: TKpiCardProps) {
  const resolvedKey: ToneKey =
    noData || value === null ? "neutral" :
    ltDays !== undefined ? ltToneKey(ltDays) :
    trendToneKey(trend, inverse);

  const toneDict = ltDays !== undefined ? TONE_LT : TONE_TREND;
  const tone = toneDict[resolvedKey];
  const statusLabel = noData || value === null
    ? "No Data"
    : trend === null && ltDays === undefined
      ? "No Prior Data"
      : tone.label;

  const isUp = trend != null && trend > 0;
  const trendGood = inverse ? !isUp : isUp;
  const hasSpark = !noData && sparkline != null && sparkline.length >= 2;

  return (
    <div style={{
      background: "white",
      border: "1px solid #EBEBEB",
      borderRadius: 8,
      display: "flex",
      flexDirection: "column",
      overflow: "visible",
      fontFamily: "Lato, sans-serif",
      height: "100%",
    }}>
      <div style={{ flex: 1, padding: "11px 13px 0", display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 6 }}>
          {/* Left column */}
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{
              fontSize: 11.5, fontWeight: 700, letterSpacing: "0.06em",
              color: "#64748b", textTransform: "uppercase",
              whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
            }}>
              {label}
            </span>

            <div style={{ display: "flex", alignItems: "baseline", gap: 5, flexWrap: "wrap" }}>
              <span style={{
                fontSize: 30, fontWeight: 700, letterSpacing: "-0.015em",
                color: noData || value === null ? "#d0d5dd" : "#101828",
                fontVariantNumeric: "tabular-nums", lineHeight: 1,
              }}>
                {noData || value === null ? "—" : value}
              </span>
              {unit && <span style={{ fontSize: 12, color: "#98a2b3" }}>{unit}</span>}
              {!noData && ltDays !== undefined ? (() => {
                const d = ltDays - LEAD_TIME_TARGET_DAYS;
                const over = d > 0;
                return (
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: over ? "#d92d20" : "#067647", fontVariantNumeric: "tabular-nums" }}>
                    {over ? "↗ +" : "↘ −"}{fmtLt(Math.abs(d), ltUnit)} {ltUnit}
                  </span>
                );
              })() : !noData && deltaAbsValue != null ? (() => {
                const over = inverse ? deltaAbsValue < 0 : deltaAbsValue > 0;
                return (
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: over ? "#067647" : "#d92d20", fontVariantNumeric: "tabular-nums" }}>
                    {deltaAbsValue > 0 ? "↗ +" : "↘ "}{deltaAbsValue > 0 ? deltaAbsValue.toFixed(2) : Math.abs(deltaAbsValue).toFixed(2)} {deltaUnit ?? ""}
                  </span>
                );
              })() : !noData && trend !== null && (
                <span style={{ fontSize: 11.5, fontWeight: 700, color: trendGood ? "#067647" : "#d92d20", fontVariantNumeric: "tabular-nums" }}>
                  {isUp ? "↗" : "↘"} {(trend > 0 ? "+" : "") + trend.toFixed(1)}%
                </span>
              )}
            </div>

            <div style={{ fontSize: 11, color: "#98a2b3" }}>
              {subLabel ?? (ltDays !== undefined
                ? `vs ${LEAD_TIME_TARGET_DAYS * ltFactor(ltUnit)}-${ltUnit === "hours" ? "hour" : "day"} target`
                : deltaAbsValue != null || trend !== null ? "vs prior period" : "")}
            </div>

            <StatusDot color={tone.color} label={statusLabel} />

            {/* PO count inline (no gauge): sits right under status dot, no gap */}
            {!noData && gaugeCounts == null && gaugePoCount != null && (
              <span style={{ fontSize: 10.5, color: "#667085", fontVariantNumeric: "tabular-nums", marginTop: 4 }}>
                {gaugePoCount.toLocaleString()} PO completed in period
              </span>
            )}
          </div>

          {/* Sparkline + period label */}
          {hasSpark && (
            <div style={{ paddingTop: 4, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 3 }}>
              <Spark data={sparkline!} />
              {sparkUnit && (
                <span style={{ fontSize: 10, color: "#a3a8b5" }}>
                  {sparkline!.length} {sparkUnit}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {gaugeCounts != null && !noData && (
        <div style={{ padding: "4px 13px 0" }}>
          <LeadTimeGaugeBar counts={gaugeCounts} />
        </div>
      )}

      {!noData && gaugeCounts != null && (gaugePoCount != null || gaugePoStageLabel) ? (
        <div style={{ padding: "4px 13px 10px", display: "flex", flexDirection: "column", gap: 2 }}>
          {gaugePoCount != null && (
            <span style={{ fontSize: 10.5, color: "#667085", fontVariantNumeric: "tabular-nums" }}>
              {gaugePoCount.toLocaleString()} PO completed in period
            </span>
          )}
          {gaugePoStageLabel && (
            <span style={{ fontSize: 10.5, color: "#667085", fontVariantNumeric: "tabular-nums" }}>
              {gaugePoStageLabel}
            </span>
          )}
        </div>
      ) : (
        <div style={{ height: 10 }} />
      )}

      <div style={{
        borderTop: "1px solid #eceef2", padding: "6px 13px",
        fontSize: 11, color: "#667085",
        whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
      }}>
        {footerLeft ?? ""}
      </div>
    </div>
  );
}

// Stacked PO-count gauge: shows how many completed POs are on-time / at-risk / late vs 13-day target.
// ── Donut chart (SVG, no @nivo/pie) ───────────────────────────────────────────

interface DonutSegment { color: string; value: number; label: string; sub?: string }

function PieChart({ segments, size = 120, unit = "days", fmt, onSelect, opacityOf }: {
  segments: DonutSegment[]; size?: number;
  unit?: string;
  fmt?: (v: number) => string;
  /** Cross-filter: click a slice */
  onSelect?: (label: string) => void;
  /** Cross-filter: dim slices that are not picked */
  opacityOf?: (label: string) => number;
}) {
  const cx = 50, cy = 50, r = 46;
  const total = segments.reduce((s, seg) => s + Math.max(0, seg.value), 0);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [tooltip, setTooltip] = useState<{ x: number; y: number } | null>(null);

  if (total <= 0) {
    return (
      <svg width={size} height={size} viewBox="0 0 100 100">
        <circle cx={cx} cy={cy} r={r} fill="#eef0f3" />
      </svg>
    );
  }

  const slices: React.ReactNode[] = [];
  let startAngle = -Math.PI / 2;
  segments.forEach((seg, i) => {
    const frac = Math.max(0, seg.value) / total;
    const sweep = frac * 2 * Math.PI;
    const endAngle = startAngle + sweep;
    const midAngle = startAngle + sweep / 2;
    const hovered = hoveredIdx === i;
    // Hovered slice pops out slightly along its midpoint direction
    const ox = hovered ? Math.cos(midAngle) * 4 : 0;
    const oy = hovered ? Math.sin(midAngle) * 4 : 0;
    const rx = cx + ox, ry = cy + oy;
    const x1 = rx + r * Math.cos(startAngle);
    const y1 = ry + r * Math.sin(startAngle);
    const x2 = rx + r * Math.cos(endAngle);
    const y2 = ry + r * Math.sin(endAngle);
    const large = sweep > Math.PI ? 1 : 0;
    const d = `M ${rx} ${ry} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`;
    slices.push(
      <path
        key={i}
        d={d}
        fill={seg.color}
        stroke="white"
        strokeWidth={1.2}
        opacity={opacityOf ? opacityOf(seg.label) : 1}
        style={{ cursor: "pointer", transition: "d 0.12s ease, opacity 0.15s ease" }}
        onClick={onSelect ? () => onSelect(seg.label) : undefined}
        onMouseEnter={(e) => { setHoveredIdx(i); setTooltip({ x: e.clientX, y: e.clientY }); }}
        onMouseMove={(e) => setTooltip({ x: e.clientX, y: e.clientY })}
        onMouseLeave={() => { setHoveredIdx(null); setTooltip(null); }}
      />
    );
    startAngle = endAngle;
  });

  const hovSeg = hoveredIdx !== null ? segments[hoveredIdx] : null;
  const hovPct = hovSeg ? (Math.max(0, hovSeg.value) / total * 100) : 0;

  return (
    <>
      <svg width={size} height={size} viewBox="0 0 100 100">{slices}</svg>
      {tooltip && hovSeg && (
        <FloatingTooltip x={tooltip.x} y={tooltip.y}>
        <div style={{
          background: TOOLTIP_COLORS.bg,
          border: `1px solid ${TOOLTIP_COLORS.border}`,
          backdropFilter: "blur(4px)",
          borderRadius: 8,
          padding: "8px 10px",
          minWidth: 140,
          boxShadow: "0 6px 20px -6px rgba(16,24,40,0.28)",
          fontFamily: "Lato, sans-serif",
          animation: "chart-tooltip-in 0.15s ease-out",
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, whiteSpace: "nowrap" }}>
            <span style={{ width: 6, height: 6, borderRadius: 999, background: hovSeg.color, flexShrink: 0 }} />
            <span style={{ fontSize: 11.5, fontWeight: 700, color: TOOLTIP_COLORS.title, flex: 1 }}>
              {hovSeg.label}{hovSeg.sub ? <span style={{ fontWeight: 400, color: TOOLTIP_COLORS.muted, fontSize: 10.5 }}> · {hovSeg.sub}</span> : null}
            </span>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: TOOLTIP_COLORS.value, fontVariantNumeric: "tabular-nums" }}>
              {fmt ? fmt(hovSeg.value) : hovSeg.value.toFixed(2)}
            </span>
            {unit && <span style={{ fontSize: 10.5, color: TOOLTIP_COLORS.muted }}>{unit}</span>}
          </div>
          <p style={{ margin: "2px 0 0 14px", fontSize: 9.5, color: TOOLTIP_COLORS.muted, fontVariantNumeric: "tabular-nums" }}>
            {hovPct.toFixed(1)}% of total
          </p>
        </div>
        </FloatingTooltip>
      )}
    </>
  );
}

function DonutCard({
  title, segments, footer, loading, unitSuffix = "d",
}: { title: string; segments: DonutSegment[]; footer?: string; loading?: boolean; unitSuffix?: string }) {
  const total = segments.reduce((s, seg) => s + Math.max(0, seg.value), 0);
  return (
    <div style={{
      background: "white", border: "1px solid #EBEBEB", borderRadius: 8,
      padding: "11px 13px", display: "flex", flexDirection: "column",
      height: "100%", fontFamily: "Lato, sans-serif",
    }}>
      <span style={{
        fontSize: 11.5, fontWeight: 700, letterSpacing: "0.06em",
        color: "#64748b", textTransform: "uppercase",
      }}>
        {title}
      </span>
      {loading ? (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div style={{ width: 120, height: 120, borderRadius: "50%", background: "#f3f4f6" }} />
        </div>
      ) : total <= 0 ? (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "#98a2b3", fontSize: 11 }}>
          No data
        </div>
      ) : (
        <div style={{ marginTop: 8, display: "flex", gap: 14, alignItems: "center", flex: 1 }}>
          <div style={{ flexShrink: 0 }}>
            <PieChart segments={segments} size={120} />
          </div>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 5, minWidth: 0 }}>
            {segments.map((seg, i) => {
              const pct = (Math.max(0, seg.value) / total * 100);
              return (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: seg.color, flexShrink: 0 }} />
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
                    <span style={{ color: "#334155", fontWeight: 700, display: "block" }}>{seg.label}</span>
                    {seg.sub && <span style={{ color: "#98a2b3", fontSize: 9.5, display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{seg.sub}</span>}
                  </span>
                  <span style={{ color: "#101828", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                    {seg.value.toFixed(unitSuffix === "h" ? 1 : 2)}{unitSuffix}
                  </span>
                  <span style={{ color: "#98a2b3", fontVariantNumeric: "tabular-nums", width: 40, textAlign: "right" }}>
                    {pct.toFixed(0)}%
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {footer && (
        <div style={{
          borderTop: "1px solid #eceef2", marginTop: 10, paddingTop: 6,
          fontSize: 11, color: "#667085",
          whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
        }}>
          {footer}
        </div>
      )}
    </div>
  );
}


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
  filters, stageStd, stageLoading, unit = "days", onlyActivity, detailHref = "/lead-time?tab=pareto",
  showExtendedFilters = false, scope = "created", metric = "gross", refreshKey = 0,
}: {
  filters: TacticalFilters; stageStd: StageStdPoint[]; stageLoading: boolean; unit?: LtUnit;
  /** Gross starts at PO Created / Released; bars = gross or nett split (ltSplitSql) — they add up to that lead time */
  scope?: "created" | "released";
  metric?: "gross" | "nett";
  refreshKey?: number;
  /** Show only this ACTIVITY (Lead Time page Activity filter) */
  onlyActivity?: string;
  /** "Open detail →" link; null hides it (already on the detail page) */
  detailHref?: string | null;
  /** Show extra category + WIP toggles (Lead Time Analysis tab) */
  showExtendedFilters?: boolean;
}) {
  const [rawStages, setRawStages] = useState<ParetoStageData[] | null>(null);
  const [loading, setLoading] = useState(true);
  const sort = "pareto" as const;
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
    fetch(withBase(`/api/lead-time/charts?${params}`))
      .then(r => r.json())
      .then(d => setRawStages(d.stages ?? null))
      .catch(() => setRawStages(null))
      .finally(() => setLoading(false));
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
      if (onlyActivity && r.activity !== onlyActivity) return false;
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
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawStages, group, sort, f, onlyActivity, wip, categoryFilter, showExtendedFilters]);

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
        <Fade depKey={`${group}|${sort}|${unit}|${scope}|${metric}|${wip}|${categoryFilter}|${rows.length}|${rows[0]?.stage}`}>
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

// ── Shared chart/section primitives ───────────────────────────────────────────

function ChartPlaceholder({ title, subtitle, height = 220 }: { title: string; subtitle?: string; height?: number }) {
  return (
    <div className="rounded-lg border border-[#EBEBEB] bg-white p-4">
      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-0.5">{title}</p>
      {subtitle && <p className="text-[10px] text-gray-400 mb-3">{subtitle}</p>}
      <div className="rounded-lg bg-gray-50 flex items-center justify-center" style={{ height }}>
        <p className="text-[11px] text-gray-300 font-medium">Coming soon</p>
      </div>
    </div>
  );
}

function SectionHeading({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 flex-wrap">
      <h2 className="text-[17px] font-bold text-gray-800">{title}</h2>
      {right && <div className="flex items-center gap-2 flex-wrap">{right}</div>}
    </div>
  );
}

function SkeletonCard() {
  return <div className="rounded-lg border border-[#EBEBEB] bg-white p-4 h-[140px] animate-pulse bg-gray-50" />;
}

// ── Sections ──────────────────────────────────────────────────────────────────

function momDelta(monthly: number[] | undefined): { abs: number | null; trend: number | null } {
  if (!monthly || monthly.length < 2) return { abs: null, trend: null };
  const cur = monthly[monthly.length - 1];
  const prev = monthly[monthly.length - 2];
  const abs = Number((cur - prev).toFixed(2));
  const trend = prev !== 0 ? Number(((cur - prev) / prev * 100).toFixed(1)) : null;
  return { abs, trend };
}

// Fixed palette for the Group Process donut. Largest = Paragon Blue, remaining = varied hues.
const GROUP_PROCESS_PALETTE = [
  "#1E4076", "#4A6BA3", "#7A94C4", "#2d9a66", "#b45309",
  "#8b5cf6", "#ec4899", "#64748b",
];

interface LtAnalysis {
  gross: { avg: number | null; trend: number | null; poCount: number; prevAvg?: number | null };
  nett: { avg: number | null; trend: number | null; poCount: number; prevAvg?: number | null };
  weekly: { week: string; gross: number | null; nett: number | null }[];
  composition: { va: number; nnva: number; unva: number; wip: number };
  activities: { stage: string; activity: string; gross: number; nett: number }[];
}

/** /api/lead-time/analysis for the Tactical Lead Time section (Header filters + PO Created / Released + Gross / Nett). */
function useLtAnalysis(filters: TacticalFilters, scope: "created" | "released", metric: LtMeasure) {
  const [data, setData] = useState<LtAnalysis | null>(null);
  const params = new URLSearchParams({ plant: filters.plant, startDate: filters.startDate, endDate: filters.endDate, scope, metric });
  if (filters.period) params.set("period", filters.period);
  const url = withBase(`/api/lead-time/analysis?${params}`);
  useEffect(() => {
    let cancelled = false;
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled) setData(d && !d.error ? d : null); })
      .catch(() => { if (!cancelled) setData(null); });
    return () => { cancelled = true; };
  }, [url]);
  return data;
}

function LeadTimeSection({ kpi, loading, plantLT, stageStd, stageLoading, ltBasis, onLtBasisChange, tacticalFilters }: TacticalViewProps) {
  // Toggles next to the title — they apply to this section only (unit everywhere, gross/nett on the card and histogram)
  const [unit, setUnit] = useState<LtUnit>("days");
  const [measure, setMeasure] = useState<LtMeasure>("gross");
  const [selectedPlant, setSelectedPlant] = useState<string | null>(null);
  // Reset plant selection when global filters change
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const filtersKey = `${tacticalFilters.plant}|${tacticalFilters.startDate}|${tacticalFilters.endDate}`;
  useEffect(() => { setSelectedPlant(null); }, [filtersKey]);
  const plantFilters = { ...tacticalFilters, plant: selectedPlant ?? tacticalFilters.plant };
  const f = ltFactor(unit);
  const sfx = unit === "hours" ? "h" : "d";

  // Card trend / sparkline / PO count and both donuts follow PO Created / Released and Gross / Nett
  // (/api/lead-time/analysis, same data as the Lead Time page); the KPI snapshot is PO Created only.
  const analysis = useLtAnalysis(tacticalFilters, ltBasis, measure);

  const comp = analysis?.composition;
  const c = comp ? { vaDays: comp.va, nnvaDays: comp.nnva, unvaDays: comp.unva } : kpi?.leadTime.composition;
  // Network values from plantLT (getLeadTimeByPlant, per PO, gross follows ltBasis); nett does not depend on the basis
  const networkRow = plantLT?.plants.find((p) => p.plant === null);
  const gross = networkRow?.gross ?? kpi?.leadTime.grossDays;
  const nett = networkRow?.nett ?? kpi?.leadTime.nettDays;
  const maxGross = kpi?.leadTime.maxGrossDays ?? 0;
  const poCount = analysis?.gross.poCount ?? kpi?.leadTime.poCount ?? 0;
  // PO & approval = gross share of the PO stage (PO Created only — it is ~0 from PO Released)
  const avgPoStage = analysis
    ? (ltBasis === "created" ? analysis.activities.filter((x) => x.stage === "PO").reduce((t, x) => t + x.gross, 0) : 0)
    : kpi?.leadTime.avgPoStageDays ?? 0;
  const poStagePct = gross && gross > 0 ? (avgPoStage / gross) * 100 : 0;
  // Group Process donut: the ltSplitSql split per group (adds up to the card's gross / nett); PO left out for PO Released
  const groupProcess = analysis
    ? analysis.activities
        .filter((x) => !(ltBasis === "released" && x.stage === "PO"))
        .map((x) => ({ activity: x.stage, avgDays: measure === "nett" ? x.nett : x.gross }))
    : kpi?.leadTime.groupProcess ?? [];

  const vanaSegments: DonutSegment[] = c ? [
    { color: "#067647", label: "VA",   sub: "Value Added",                 value: c.vaDays * f },
    { color: "#f59e0b", label: "NNVA", sub: "Necessary Non-Value Added",   value: c.nnvaDays * f },
    { color: "#d92d20", label: "UNVA", sub: "Unnecessary Non-Value Added", value: c.unvaDays * f },
  ] : [];
  const vanaTotal = vanaSegments.reduce((s, seg) => s + seg.value, 0);
  const vaPct = vanaTotal > 0 && c ? (c.vaDays   / vanaTotal) * 100 : 0;
  const nnPct = vanaTotal > 0 && c ? (c.nnvaDays / vanaTotal) * 100 : 0;
  const unPct = vanaTotal > 0 && c ? (c.unvaDays / vanaTotal) * 100 : 0;

  const groupByProcess = useMemo(() => {
    return PROCESS_GROUPS
      .map((grp) => {
        const matched = groupProcess.filter((g) => (grp.stages as readonly string[]).includes(g.activity));
        const avgDays = matched.reduce((s, r) => s + r.avgDays, 0);
        return { label: grp.label, avgDays, color: "" };
      })
      .filter((g) => g.avgDays > 0)
      .sort((a, b) => b.avgDays - a.avgDays);
  }, [groupProcess]);

  const groupSegments: DonutSegment[] = groupByProcess.map((g, i) => ({
    color: GROUP_PROCESS_PALETTE[i] ?? "#98a2b3",
    label: g.label,
    value: g.avgDays * f,
  }));
  const groupTotal = groupSegments.reduce((s, seg) => s + seg.value, 0);
  const groupLargest = groupSegments[0];
  const groupLargestPct = groupLargest && groupTotal > 0 ? (groupLargest.value / groupTotal) * 100 : 0;

  const nnvaFooter = c
    ? `Largest NNVA: ${nnPct.toFixed(0)}%; UNVA ${unPct.toFixed(0)}%, VA ${vaPct.toFixed(0)}%`
    : "";
  const groupFooter = groupLargest
    ? `${groupLargest.label} largest: ${groupLargest.value.toFixed(unit === "hours" ? 1 : 2)} ${unit} (${groupLargestPct.toFixed(0)}%)`
    : "";

  return (
    <div className="flex flex-col gap-4">
      <SectionHeading
        title="Lead Time"
        right={<>
          <SegmentedToggle<"created" | "released">
            ariaLabel="Lead time start"
            options={[{ key: "created", label: "PO Created" }, { key: "released", label: "PO Released" }]}
            value={ltBasis}
            onChange={onLtBasisChange}
          />
          <SegmentedToggle<LtUnit>
            ariaLabel="Lead time unit"
            options={[{ key: "days", label: "Days" }, { key: "hours", label: "Hours" }]}
            value={unit}
            onChange={setUnit}
          />
          <SegmentedToggle<LtMeasure>
            ariaLabel="Gross or nett lead time"
            options={[{ key: "gross", label: "Gross" }, { key: "nett", label: "Nett" }]}
            value={measure}
            onChange={setMeasure}
          />
        </>}
      />

      <div className="grid grid-cols-3 gap-3">
        {loading ? (
          Array.from({ length: 3 }).map((_, i) => <SkeletonCard key={i} />)
        ) : (
          <>
            {measure === "gross" ? (
              <TKpiCard
                label="Lead Time"
                value={gross != null ? fmtLt(gross, unit) : null}
                unit={unit}
                ltUnit={unit}
                trend={analysis ? analysis.gross.trend : kpi?.leadTime.grossTrend ?? null}
                inverse
                sparkline={(analysis ? analysis.weekly.map((w) => w.gross).filter((v): v is number => v != null) : kpi?.leadTime.sparkline)?.map((v) => v * f)}
                sparkUnit="weeks"
                ltDays={gross ?? undefined}
                footerLeft={`End-to-end gross · ${ltBasis === "released" ? "PO Released" : "PO Created"} → Receive NDC`}
                noData={!kpi}
                // Gauge follows the PO Created / Released toggle (network row of /api/lead-time/stages); KPI snapshot is Released-only
                gaugeCounts={networkRow?.gauge ?? (kpi && poCount > 0 ? { onTime: kpi.leadTime.onTimeCount ?? 0, atRisk: kpi.leadTime.atRiskCount ?? 0, late: kpi.leadTime.lateCount ?? 0 } : null)}
                gaugePoCount={poCount}
                gaugePoStageLabel={avgPoStage > 0
                  ? `PO & approval ${fmtLt(avgPoStage, unit)} ${unit} · ${poStagePct.toFixed(0)}% of gross`
                  : undefined}
              />
            ) : (
              <TKpiCard
                label="Lead Time"
                value={nett != null ? fmtLt(nett, unit) : null}
                unit={unit}
                ltUnit={unit}
                trend={analysis ? analysis.nett.trend : kpi?.leadTime.nettTrend ?? null}
                deltaAbsValue={analysis?.nett.avg != null && analysis.nett.prevAvg != null
                  ? +((analysis.nett.avg - analysis.nett.prevAvg) * f).toFixed(2)
                  : undefined}
                deltaUnit={unit}
                inverse
                sparkline={analysis?.weekly.map((w) => w.nett).filter((v): v is number => v != null).map((v) => v * f)}
                sparkUnit="weeks"
                footerLeft="End-to-end nett · time in active production activities"
                noData={!kpi}
                gaugeCounts={networkRow?.gauge ?? (kpi && poCount > 0 ? { onTime: kpi.leadTime.onTimeCount ?? 0, atRisk: kpi.leadTime.atRiskCount ?? 0, late: kpi.leadTime.lateCount ?? 0 } : null)}
                gaugePoCount={poCount}
                gaugePoStageLabel={avgPoStage > 0
                  ? `PO & approval ${fmtLt(avgPoStage, unit)} ${unit} · excl. from nett`
                  : undefined}
              />
            )}
            <DonutCard
              title="VA · NNVA · UNVA"
              segments={vanaSegments}
              footer={nnvaFooter}
              loading={!kpi}
              unitSuffix={sfx}
            />
            <DonutCard
              title="Group Process"
              segments={groupSegments}
              footer={groupFooter}
              loading={!kpi}
              unitSuffix={sfx}
            />
          </>
        )}
      </div>

      <LeadTimeHistogram filters={plantFilters} basis={ltBasis} metric={measure} unit={unit} />

      <TacticalParetoChart filters={plantFilters} stageStd={stageStd} stageLoading={stageLoading} unit={unit} scope={ltBasis} metric={measure} />

      {/* The table is its own card (ChartCard) with the Group Process / Process toggle */}
      {selectedPlant && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11.5, color: "#1E4076", fontWeight: 600, fontFamily: "Lato, sans-serif" }}>
          <span>Filtered by plant: {selectedPlant}</span>
          <button onClick={() => setSelectedPlant(null)} style={{ color: "#98a2b3", background: "none", border: "none", cursor: "pointer", lineHeight: 1, fontSize: 14 }} aria-label="Clear plant filter">×</button>
        </div>
      )}
      <LeadTimePlantTable
        data={plantLT?.plants ?? null}
        activities={plantLT?.activities ?? []}
        targetDays={plantLT?.targetDays ?? 13}
        loading={stageLoading}
        basis={ltBasis}
        metric={measure}
        unit={unit}
        selectedPlant={selectedPlant}
        onRowClick={(p) => setSelectedPlant(p)}
      />
    </div>
  );
}

function ProductivitySection({ kpi, loading }: Pick<TacticalViewProps, "kpi" | "loading">) {
  const mixing = kpi?.productivity.stages?.mixing;
  const filpac = kpi?.productivity.stages?.filpac;
  return (
    <div className="flex flex-col gap-4">
      <SectionHeading title="Productivity" />

      <div className="grid grid-cols-4 gap-3">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} />)
        ) : (
          <>
            <TKpiCard
              label="Productivity Mixing"
              value={mixing ? mixing.value.toFixed(2) : null}
              unit="kg/manhour"
              trend={mixing?.trend ?? null}
              deltaAbsValue={mixing?.prev != null ? mixing.value - mixing.prev : null}
              deltaUnit="kg/mh"
              sparkline={mixing?.sparkline}
              sparkUnit="weeks"
              footerLeft="Mixing stage"
              noData={!kpi || !mixing}
            />
            <TKpiCard
              label="Productivity Filpac"
              value={filpac ? filpac.value.toFixed(2) : null}
              unit="pcs/manhour"
              trend={filpac?.trend ?? null}
              deltaAbsValue={filpac?.prev != null ? filpac.value - filpac.prev : null}
              deltaUnit="pcs/mh"
              sparkline={filpac?.sparkline}
              sparkUnit="weeks"
              footerLeft="Filling & packing"
              noData={!kpi || !filpac}
            />
            <TKpiCard
              label="Productivity E2E"
              value={kpi ? kpi.productivity.e2e.toFixed(2) : null}
              unit="pcs/manhour"
              trend={kpi?.productivity.e2eTrend ?? null}
              deltaAbsValue={kpi?.productivity.e2ePrev != null ? kpi.productivity.e2e - kpi.productivity.e2ePrev : null}
              deltaUnit="pcs/mh"
              sparkline={kpi?.productivity.sparkline}
              sparkUnit="weeks"
              footerLeft="End-to-end"
              noData={!kpi}
            />
            <TKpiCard
              label="Normal Working Hours"
              value={null}
              unit="hours"
              footerLeft="Basis manhour not yet decided"
              noData
            />
          </>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4">
        <ChartPlaceholder title="Volume Kemas" subtitle="Qty kemas per month, million pcs" />
        <ChartPlaceholder title="Productivity Kemas" subtitle="Pcs per manhour, per month" />
      </div>
      <ChartPlaceholder title="E2E & Normal Working Hour Trend" subtitle="Pcs/manhour per month" height={180} />
    </div>
  );
}

// ── Output Trend chart ────────────────────────────────────────────────────────

type OutputBarDatum = {
  label: string; date: string; Actual: number; theoretical: number; raw: number; rawTheo: number; hasTheo: number;
  /** vs Last year: same bucket one year earlier (M units / raw); hasPrev 0 = no data that bucket */
  LastYear: number; rawPrev: number; hasPrev: number;
} & BarDatum;
const ACTUAL_BAR_COLOR = "#4A6BA3";
/** vs Last year bars (Output Trend + Output per Plant): Paragon Blue tint border, sits beside the current bar */
export const LAST_YEAR_BAR_COLOR = "#C3CEE3";
type YoyMode = "off" | "yoy";
export const YOY_OPTIONS = (t: (k: TranslationKey) => string): { key: YoyMode; label: string }[] => [
  { key: "off", label: t("yoy_current") },
  { key: "yoy", label: t("yoy_compare") },
];

/** Change vs last year as "+12.3%" / "−4.0%"; null when last year is 0 or missing. */
export function yoyChange(cur: number, prev: number | null | undefined): string | null {
  if (!prev) return null;
  const pct = ((cur - prev) / prev) * 100;
  return `${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(1)}%`;
}
const THEO_LINE_COLOR  = "#667085";

function TheoreticalLineLayer({ bars, yScale }: BarCustomLayerProps<OutputBarDatum>) {
  // Drawn only where the source has a theoretical quantity (Bulk); FG has none yet
  const visible = bars.filter((b) => b.data.id === "Actual" && b.data.data.hasTheo === 1);
  if (!visible.length) return null;
  const pts = visible.map((b) => ({
    x: b.x + b.width / 2,
    y: (yScale as (v: number) => number)(b.data.data.theoretical),
  }));
  const d = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  return (
    <g>
      <path d={d} fill="none" stroke={THEO_LINE_COLOR} strokeWidth={1.5} strokeDasharray="6 3" />
      {pts.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={3.5} fill="white" stroke={THEO_LINE_COLOR} strokeWidth={1.5} />
      ))}
    </g>
  );
}

/** Bucket key that lines a bucket up with the same bucket `plusYears` later: month "2026-03", ISO week "2026-W12". */
function bucketKey(date: string, grain: "month" | "week", plusYears = 0): string {
  if (grain === "month") return `${Number(date.slice(0, 4)) + plusYears}-${date.slice(5, 7)}`;
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); // Thursday decides the ISO year
  return `${d.getUTCFullYear() + plusYears}-${isoWeekLabel(date)}`;
}

function bucketEnd(date: string, grain: "month" | "week"): string {
  const d = new Date(date + "T00:00:00Z");
  if (grain === "week") d.setUTCDate(d.getUTCDate() + 6);
  else { d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); }
  return d.toISOString().slice(0, 10);
}

/** "16–22 Mar 2026" / "29 Dec 2025 – 4 Jan 2026" for a week starting on `date`. */
function weekRange(date: string): string {
  const fmt = (iso: string, o: Intl.DateTimeFormatOptions) =>
    new Date(iso + "T00:00:00Z").toLocaleString("en-GB", { ...o, timeZone: "UTC" });
  const end = bucketEnd(date, "week");
  if (date.slice(0, 7) === end.slice(0, 7)) return `${Number(date.slice(8))}–${fmt(end, { day: "numeric", month: "short", year: "numeric" })}`;
  if (date.slice(0, 4) === end.slice(0, 4)) return `${fmt(date, { day: "numeric", month: "short" })} – ${fmt(end, { day: "numeric", month: "short", year: "numeric" })}`;
  return `${fmt(date, { day: "numeric", month: "short", year: "numeric" })} – ${fmt(end, { day: "numeric", month: "short", year: "numeric" })}`;
}

// X-axis labels: horizontal while every label fits ("W52" at 9.5px ≈ 20px + gap), otherwise all at −45°.
const TREND_MARGIN = { top: 8, right: 16, left: 52 };
type TickLayout = "flat" | "tilted";
function tickLayout(plotWidth: number, n: number): TickLayout {
  const step = n > 0 && plotWidth > 0 ? plotWidth / n : Infinity;
  return step >= 24 ? "flat" : "tilted";
}
const TICK_BOTTOM: Record<TickLayout, number> = { flat: 28, tilted: 36 };

export function TacticalOutputTrendChart({ filters, metric, pick, onPick }: {
  filters: TacticalFilters; metric: "fg" | "bulk"; pick: OutputPick | null; onPick: (p: OutputPick) => void;
}) {
  const { t } = useT();
  const [grain, setGrain] = useState<"month" | "week">("month");
  const [rawData, setRawData] = useState<{ date: string; value: number; theo: number | null }[]>([]);
  const [prevData, setPrevData] = useState<{ date: string; value: number }[]>([]);
  const [yoy, setYoy] = useState<YoyMode>("off");
  const [loading, setLoading] = useState(false);
  const unit = metric === "bulk" ? "kg" : "pcs";
  const plotRef = useRef<HTMLDivElement>(null);
  const [plotWidth, setPlotWidth] = useState(0);

  useEffect(() => {
    const el = plotRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setPlotWidth(e.contentRect.width - TREND_MARGIN.left - TREND_MARGIN.right));
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading, rawData.length]);

  useEffect(() => {
    setLoading(true);
    const params = outputParams(filters, pick, "bucket");
    params.set("grain", grain);
    if (metric !== "bulk") params.set("kpiType", "output");
    // FG: released FG per plant series (trends route, "All plants" row); Bulk: realized vs theoretical kg
    const load = (p: URLSearchParams): Promise<{ date: string; value: number; theo: number | null }[]> => metric === "bulk"
      ? fetch(withBase(`/api/dashboard/output-bulk-trend?${p}`))
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => (d?.series ?? []).map((x: { date: string; real: number; theoretical: number | null }) => ({ date: x.date, value: x.real, theo: x.theoretical })))
      : fetch(withBase(`/api/dashboard/trends?${p}`))
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => (d?.trendSeries ?? []).map((row: Record<string, unknown>) => ({ date: String(row.date), value: Number(row["All plants"] ?? 0), theo: null })));
    // vs Last year: the same request with the date range one year back (every other filter unchanged)
    const prevReq = yoy === "yoy" ? load(priorYearParams(params)).catch(() => []) : Promise.resolve([]);
    Promise.all([load(params), prevReq])
      .then(([cur, prev]) => { setRawData(cur); setPrevData(prev); })
      .catch(() => { setRawData([]); setPrevData([]); })
      .finally(() => setLoading(false));
  }, [filters.plant, filters.startDate, filters.endDate, filters.period, metric, grain, pick, yoy]);

  const showYoy = yoy === "yoy";
  const prevByKey = new Map(prevData.map((p) => [bucketKey(p.date, grain, 1), p.value]));
  const barData: OutputBarDatum[] = rawData.map((p) => {
    const dt = new Date(p.date + "T00:00:00Z");
    const label = grain === "week"
      ? isoWeekLabel(p.date)
      : dt.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
    const prev = prevByKey.get(bucketKey(p.date, grain));
    return {
      label, date: p.date, Actual: Number((p.value / 1_000_000).toFixed(2)), theoretical: (p.theo ?? 0) / 1_000_000, raw: p.value, rawTheo: p.theo ?? 0, hasTheo: p.theo == null ? 0 : 1,
      LastYear: Number(((prev ?? 0) / 1_000_000).toFixed(2)), rawPrev: prev ?? 0, hasPrev: prev == null ? 0 : 1,
    };
  });
  const noPrev = showYoy && !barData.some((d) => d.hasPrev === 1);
  const maxVal = Math.max(...barData.map((d) => Math.max(d.Actual, d.theoretical, showYoy ? d.LastYear : 0)), 1);
  // Bars are indexed by date (ISO week labels repeat across years); ticks print the label
  const labelOf = new Map(barData.map((d) => [d.date, d.label]));
  const layout = tickLayout(plotWidth, barData.length);

  return (
    <div className="rounded-lg border border-[#EBEBEB] bg-white p-4" style={{ fontFamily: "Lato, sans-serif" }}>
      <div className="flex items-center justify-between mb-3 gap-3">
        <div className="flex items-center gap-1.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{t("output_trend_title")}</p>
          <InfoTooltip text={t(metric === "bulk" ? "output_trend_tooltip_bulk" : "output_trend_tooltip")} size={13} width={240} />
        </div>
        <div className="flex items-center gap-2">
          <SegmentedToggle<YoyMode> ariaLabel="Compare with last year" options={YOY_OPTIONS(t)} value={yoy} onChange={setYoy} />
          <ToggleSelect<"month" | "week">
            ariaLabel="Trend grain"
            options={[{ key: "month", label: t("toggle_monthly") }, { key: "week", label: t("toggle_weekly") }]}
            value={grain}
            onChange={setGrain}
            align="right"
          />
        </div>
      </div>

      {loading ? (
        <div style={{ height: 240, borderRadius: 6, background: "#f9fafb" }} className="animate-pulse" />
      ) : barData.length === 0 ? (
        <div style={{ height: 240, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <p style={{ fontSize: 11, color: "#98a2b3" }}>{t("output_trend_no_data")}</p>
        </div>
      ) : (
        <Fade depKey={`${metric}|${grain}|${yoy}|${filters.plant}|${filters.startDate}|${filters.endDate}|${pick?.dim === "bucket" ? "" : `${pick?.dim}:${pick?.value}`}`}>
          <div ref={plotRef} style={{ height: 240 }} className="[&_svg_rect]:cursor-pointer">
            <ResponsiveBar<OutputBarDatum>
              data={barData}
              keys={showYoy ? ["LastYear", "Actual"] : ["Actual"]}
              groupMode="grouped"
              innerPadding={showYoy ? 1 : 0}
              indexBy="date"
              theme={LINE_THEME}
              margin={{ ...TREND_MARGIN, bottom: TICK_BOTTOM[layout] }}
              padding={0.3}
              colors={(bar) => hexToRgba(bar.id === "LastYear" ? LAST_YEAR_BAR_COLOR : ACTUAL_BAR_COLOR, pickOpacity(pick, "bucket", bar.data.date))}
              onClick={(bar) => onPick({
                dim: "bucket", value: bar.data.date,
                label: `${t(grain === "week" ? "output_pick_week" : "output_pick_month")}: ${bar.data.label} ${bar.data.date.slice(0, 4)}`,
                start: bar.data.date, end: bucketEnd(bar.data.date, grain),
              })}
              borderRadius={2}
              enableLabel={false}
              enableGridX={false}
              valueScale={{ type: "linear", min: 0, max: maxVal * 1.2 }}
              axisLeft={{
                tickSize: 0, tickPadding: 8,
                format: (v) => Number(v).toFixed(1),
                legend: t(metric === "bulk" ? "output_bulk_unit_mkg" : "output_fg_unit_mpcs"), legendOffset: -44, legendPosition: "middle",
              }}
              axisBottom={{
                tickSize: 0,
                renderTick: (tick) => {
                  const text = labelOf.get(String(tick.value)) ?? String(tick.value);
                  const tilted = layout === "tilted";
                  return (
                    <g transform={`translate(${tick.x},${tick.y + (tilted ? 6 : 12)})`}>
                      <text textAnchor={tilted ? "end" : "middle"} dominantBaseline="central"
                        transform={tilted ? "rotate(-45)" : undefined}
                        style={{ fontSize: 9.5, fill: "#667085", fontFamily: "inherit" }}>{text}</text>
                    </g>
                  );
                },
              }}
              layers={["grid", "axes", "bars", TheoreticalLineLayer]}
              tooltip={({ data: d }) => (
                <LineTooltip
                  title={d.label}
                  subtitle={grain === "week" ? weekRange(d.date) : d.date.slice(0, 4)}
                  rows={[
                    { label: t("chart_actual"), color: ACTUAL_BAR_COLOR, value: Math.round(d.raw).toLocaleString("en-US"), unit },
                    ...(showYoy ? [
                      d.hasPrev === 1
                        ? { label: t("chart_last_year"), color: LAST_YEAR_BAR_COLOR, value: Math.round(d.rawPrev).toLocaleString("en-US"), unit }
                        : { label: t("chart_last_year"), color: LAST_YEAR_BAR_COLOR, value: t("empty_no_data") },
                      ...(yoyChange(d.raw, d.hasPrev === 1 ? d.rawPrev : null) ? [{ label: t("yoy_change"), value: yoyChange(d.raw, d.rawPrev)! }] : []),
                    ] : []),
                    d.hasTheo !== 1
                      ? { label: t("output_legend_theoretical"), color: THEO_LINE_COLOR, value: t("empty_no_data") }
                      : { label: t("output_legend_theoretical"), color: THEO_LINE_COLOR, value: Math.round(d.rawTheo).toLocaleString("en-US"), unit },
                  ]}
                />
              )}
              animate={false}
            />
          </div>
        </Fade>
      )}

      <div style={{ display: "flex", gap: 16, marginTop: 8, justifyContent: "center", fontSize: 10.5, color: "#667085" }}>
        <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <svg width={18} height={10}>
            <line x1={0} y1={5} x2={18} y2={5} stroke={THEO_LINE_COLOR} strokeWidth={1.5} strokeDasharray="5 3" />
            <circle cx={9} cy={5} r={3} fill="white" stroke={THEO_LINE_COLOR} strokeWidth={1.5} />
          </svg>
          {t("output_legend_theoretical")}
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: ACTUAL_BAR_COLOR, display: "inline-block" }} />
          {t("chart_actual")}
        </span>
        {showYoy && (
          <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: LAST_YEAR_BAR_COLOR, display: "inline-block" }} />
            {t("chart_last_year")}
          </span>
        )}
      </div>
      {noPrev && !loading && barData.length > 0 && (
        <p style={{ marginTop: 4, textAlign: "center", fontSize: 10.5, color: "#98a2b3" }}>{t("yoy_no_prev")}</p>
      )}
    </div>
  );
}

// ── Top Line by Output table ──────────────────────────────────────────────────

interface OutputLineRow { line: string; qtyPo: number; qtyReal: number; pctContrib: number }

export function TopLineByOutputTable({ filters, metric, pick, onPick }: {
  filters: TacticalFilters; metric: "fg" | "bulk"; pick: OutputPick | null; onPick: (p: OutputPick) => void;
}) {
  const { t } = useT();
  const [rows, setRows] = useState<OutputLineRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [sortCol, setSortCol] = useState<keyof OutputLineRow>("qtyReal");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  // Table-only line filter: narrows the rows shown, never the fetch — Header filters, FG / Bulk and the
  // section click filter keep flowing through outputParams(); % Contrib stays a share of the whole section.
  const [lineSel, setLineSel] = useState<string[]>([]);
  useEffect(() => { setLineSel([]); }, [metric]); // FG and Bulk have different lines

  useEffect(() => {
    setLoading(true);
    const params = outputParams(filters, pick, "line");
    params.set("metric", metric);
    fetch(withBase(`/api/dashboard/output-line?${params}`))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setRows(d?.lines ?? []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [filters.plant, filters.startDate, filters.endDate, filters.period, metric, pick]);

  const lineOptions = useMemo(
    () => [...new Set(rows.map((r) => r.line))].sort().map((l) => ({ value: l, label: l })),
    [rows],
  );

  const sorted = useMemo(() => {
    const shown = lineSel.length ? rows.filter((r) => lineSel.includes(r.line)) : rows;
    return [...shown].sort((a, b) => {
      const av = a[sortCol] ?? -Infinity, bv = b[sortCol] ?? -Infinity;
      return sortDir === "asc" ? (av > bv ? 1 : -1) : (av < bv ? 1 : -1);
    });
  }, [rows, lineSel, sortCol, sortDir]);

  const toggleSort = (col: keyof OutputLineRow) => {
    if (col === sortCol) setSortDir((d) => d === "asc" ? "desc" : "asc");
    else { setSortCol(col); setSortDir("desc"); }
  };

  const TH = ({ col, label, right }: { col: keyof OutputLineRow; label: string; right?: boolean }) => (
    <th
      onClick={() => toggleSort(col)}
      style={{
        padding: "7px 10px", fontSize: 10.5, fontWeight: 700, color: "white",
        textAlign: right ? "right" : "left", cursor: "pointer",
        background: "#1E4076", whiteSpace: "nowrap", userSelect: "none",
      }}
    >
      {label}{" "}
      <span style={{ opacity: sortCol === col ? 1 : 0.4 }}>{sortCol === col ? (sortDir === "asc" ? "↑" : "↓") : "↕"}</span>
    </th>
  );

  return (
    // No overflow-hidden on the card: it would clip the Line dropdown; the scroll area clips the table instead
    <div className="rounded-lg border border-[#EBEBEB] bg-white" style={{ fontFamily: "Lato, sans-serif" }}>
      <div style={{ padding: "8px 13px 8px", display: "flex", alignItems: "center", gap: 8 }}>
        <p style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "#64748b", flex: 1 }}>
          {t("output_line_title")}
        </p>
        {/* menu opens to the left: the card sits at the right edge of the row */}
        <div className="[&_[role=listbox]]:left-auto [&_[role=listbox]]:right-0">
          <MultiSelectField label={t("th_line")} value={lineSel} options={lineOptions} onChange={setLineSel}
            allLabel="All lines" width={130} loading={loading} hideLabel />
        </div>
        <InfoTooltip text={t(metric === "bulk" ? "output_line_tooltip_bulk" : "output_line_tooltip")} size={13} width={220} />
      </div>
      {loading ? (
        <div style={{ height: 260, background: "#f9fafb" }} className="animate-pulse rounded-b-lg" />
      ) : rows.length === 0 ? (
        <div style={{ height: 260, display: "flex", alignItems: "center", justifyContent: "center", color: "#98a2b3", fontSize: 11 }}>
          {t("output_trend_no_data")}
        </div>
      ) : sorted.length === 0 ? (
        <div style={{ height: 260, display: "flex", alignItems: "center", justifyContent: "center", color: "#98a2b3", fontSize: 11 }}>
          None of the selected lines has output in this period.
        </div>
      ) : (
        <div className="rounded-b-lg" style={{ overflowX: "auto", overflowY: "auto", maxHeight: 320 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead style={{ position: "sticky", top: 0, zIndex: 1 }}>
              <tr>
                <TH col="line"        label={t("th_line")} />
                <TH col="qtyPo"       label={t("output_line_th_qty_po")}      right />
                <TH col="qtyReal"     label={t(metric === "bulk" ? "output_line_th_qty_real_bulk" : "output_line_th_qty_real")}    right />
                <TH col="pctContrib"  label={t("output_line_th_pct_contrib")} right />
              </tr>
            </thead>
            <tbody>
              {sorted.map((row, i) => (
                <tr
                  key={row.line}
                  onClick={() => onPick({ dim: "line", value: row.line, label: `${t("th_line")}: ${row.line}` })}
                  className="cursor-pointer hover:bg-[#EEF4FB]"
                  style={{
                    background: pick?.dim === "line" && pick.value === row.line ? "#EEF4FB" : i % 2 === 0 ? "white" : "#fafafa",
                    borderBottom: "1px solid #f0f1f3",
                    opacity: pickOpacity(pick, "line", row.line), transition: "opacity 0.15s ease",
                  }}
                >
                  <td style={{ padding: "6px 10px", fontWeight: 700, color: "#1E4076" }}>{row.line}</td>
                  <td style={{ padding: "6px 10px", textAlign: "right", color: "#344054", fontVariantNumeric: "tabular-nums" }}>
                    {row.qtyPo.toLocaleString()}
                  </td>
                  <td style={{ padding: "6px 10px", textAlign: "right", color: "#344054", fontVariantNumeric: "tabular-nums" }}>
                    {Math.round(row.qtyReal).toLocaleString()}
                  </td>
                  <td style={{ padding: "6px 10px", textAlign: "right", fontWeight: 700, color: "#344054", fontVariantNumeric: "tabular-nums" }}>
                    {row.pctContrib.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ── Output KPI mini-cards ─────────────────────────────────────────────────────

// Same tones as the Strategic KPI cards (components/kpi-cards/RegularKPICard.tsx)
const ACH_TONES = {
  on:   { color: "#067647", bg: "#f0fdf6", border: "#bbf0d2", labelKey: "status_on_track"  },
  risk: { color: "#b45309", bg: "#fffaeb", border: "#f0d58a", labelKey: "status_at_risk"   },
  off:  { color: "#d92d20", bg: "#fef4f3", border: "#fbd5d1", labelKey: "status_off_track" },
} as const;

export function OutputFGCard({ metric, qty, trend, theoretical, noData }: {
  metric: "fg" | "bulk"; qty: number; trend: number | null; theoretical?: number | null; noData?: boolean;
}) {
  const { t } = useT();
  const toneKey = noData ? "neutral" : trendToneKey(trend, false);
  const tone = TONE_TREND[toneKey];
  // Full number, never abbreviated (user rule 2026-12-07); long values step the font down to stay on one line
  const qtyFull = Math.round(qty).toLocaleString("en-US");
  // Achievement only where the source has a theoretical quantity (Bulk batches); FG has none yet
  const achievement = !noData && theoretical ? (qty / theoretical) * 100 : null;
  const gap = !noData && theoretical ? qty - theoretical : null;
  const achTone = outputAchievementStatus(achievement);
  const unit = metric === "bulk" ? "kg" : "pcs";
  return (
    <div style={{
      background: "white", border: "1px solid #EBEBEB", borderRadius: 8,
      padding: "11px 13px", display: "flex", flexDirection: "column",
      height: "100%", fontFamily: "Lato, sans-serif",
    }}>
      <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: "0.06em", color: "#64748b", textTransform: "uppercase" }}>
        {t(metric === "bulk" ? "output_bulk_card_title" : "output_fg_card_title")}
      </span>
      <div style={{ flex: 1, display: "flex", gap: 10, marginTop: 10, alignItems: "flex-start" }}>
        {/* Left: total (full number on hover) */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: 10, color: "#98a2b3", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.04em" }}>{t("output_fg_label_total")}</span>
          <div style={{ display: "flex", alignItems: "baseline", gap: 4 }}>
            <span style={{
              fontSize: qtyFull.length > 10 ? 24 : 28, fontWeight: 700, lineHeight: 1, fontVariantNumeric: "tabular-nums",
              whiteSpace: "nowrap", color: noData ? "#d0d5dd" : "#101828",
            }}>
              {noData ? "—" : qtyFull}
            </span>
          </div>
          <span style={{ fontSize: 10.5, color: "#98a2b3" }}>{unit}</span>
          <StatusDot color={noData ? "#667085" : tone.color} label={noData ? t("status_no_data") : tone.label} />
        </div>
        {/* Divider */}
        <div style={{ width: 1, background: "#EBEBEB", alignSelf: "stretch", flexShrink: 0 }} />
        {/* Right: achievement */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: 10, color: "#98a2b3", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.04em" }}>{t("output_fg_label_achievement")}</span>
          <span style={{ fontSize: 22, fontWeight: 700, color: achievement == null ? "#d0d5dd" : "#101828", fontVariantNumeric: "tabular-nums", lineHeight: 1 }}>
            {achievement == null ? "—" : `${achievement.toFixed(1)}%`}
          </span>
          {achTone && (
            <StatusPill
              color={ACH_TONES[achTone].color} bg={ACH_TONES[achTone].bg} border={ACH_TONES[achTone].border}
              label={t(ACH_TONES[achTone].labelKey)}
            />
          )}
          <span style={{ fontSize: 11, color: "#98a2b3", fontVariantNumeric: "tabular-nums" }}>
            {t("output_line_th_gap")} {gap == null ? "—" : `${gap >= 0 ? "+" : "−"}${Math.round(Math.abs(gap)).toLocaleString("en-US")} ${unit}`}
          </span>
        </div>
      </div>
      <div style={{
        borderTop: "1px solid #eceef2", marginTop: 10, paddingTop: 6,
        fontSize: 11, color: "#667085",
      }}>
        {t(metric === "bulk" ? "output_bulk_footer" : "output_fg_footer")}
      </div>
    </div>
  );
}

export function OutputCountCard({ metric, skuCount, poCount, noData }: {
  metric: "fg" | "bulk"; skuCount?: number; poCount?: number; noData?: boolean;
}) {
  const { t } = useT();
  const avgPo = (skuCount && skuCount > 0 && poCount) ? (poCount / skuCount).toFixed(0) : null;
  return (
    <div style={{
      background: "white", border: "1px solid #EBEBEB", borderRadius: 8,
      padding: "11px 13px", display: "flex", flexDirection: "column",
      height: "100%", fontFamily: "Lato, sans-serif",
    }}>
      <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: "0.06em", color: "#64748b", textTransform: "uppercase" }}>
        {t(metric === "bulk" ? "output_count_title_bulk" : "output_count_title")}
      </span>
      {noData ? (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "#98a2b3", fontSize: 11 }}>
          {t("empty_no_data")}
        </div>
      ) : (
        <div style={{ flex: 1, display: "flex", alignItems: "center", marginTop: 10 }}>
          <div style={{ flex: 1, display: "flex", alignItems: "baseline", justifyContent: "center", gap: 5 }}>
            <span style={{ fontSize: 30, fontWeight: 700, color: "#101828", fontVariantNumeric: "tabular-nums", lineHeight: 1 }}>
              {(skuCount ?? 0).toLocaleString()}
            </span>
            <span style={{ fontSize: 13, color: "#98a2b3", fontWeight: 700 }}>SKU</span>
          </div>
          <div style={{ width: 1, height: 48, background: "#EBEBEB", flexShrink: 0 }} />
          <div style={{ flex: 1, display: "flex", alignItems: "baseline", justifyContent: "center", gap: 5 }}>
            <span style={{ fontSize: 30, fontWeight: 700, color: "#101828", fontVariantNumeric: "tabular-nums", lineHeight: 1 }}>
              {(poCount ?? 0).toLocaleString()}
            </span>
            <span style={{ fontSize: 13, color: "#98a2b3", fontWeight: 700 }}>PO</span>
          </div>
        </div>
      )}
      <div style={{ borderTop: "1px solid #eceef2", marginTop: 10, paddingTop: 6, fontSize: 11, color: "#667085" }}>
        {avgPo ? `${t("output_count_avg")} ${avgPo} PO / SKU` : "—"}
      </div>
    </div>
  );
}

export function OutputPieCard({ title, pickLabel, segments, noData, pickDim, pick, onPick, unit = "pcs" }: {
  title: string;
  unit?: "pcs" | "kg";
  /** Short name for the filter chip, e.g. "Plant" */
  pickLabel: string;
  segments: { label: string; qty: number; color: string }[];
  noData?: boolean;
  pickDim: OutputPickDim;
  pick: OutputPick | null;
  onPick: (p: OutputPick) => void;
}) {
  const { t } = useT();
  const total = segments.reduce((s, seg) => s + Math.max(0, seg.qty), 0);
  const fmtM = (v: number) => (v / 1_000_000).toFixed(2);
  const donutSegs: DonutSegment[] = segments.map((s) => ({ label: s.label, value: s.qty, color: s.color }));
  return (
    <div style={{
      background: "white", border: "1px solid #EBEBEB", borderRadius: 8,
      padding: "11px 13px", display: "flex", flexDirection: "column",
      height: "100%", fontFamily: "Lato, sans-serif",
    }}>
      <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: "0.06em", color: "#64748b", textTransform: "uppercase" }}>
        {title}
      </span>
      {noData || total <= 0 ? (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "#98a2b3", fontSize: 11 }}>
          {t("empty_no_data")}
        </div>
      ) : (
        <div style={{ marginTop: 8, display: "flex", gap: 10, alignItems: "center", flex: 1 }}>
          <div style={{ flexShrink: 0 }}>
            <PieChart
              segments={donutSegs} size={90} unit={`M ${unit}`} fmt={fmtM}
              onSelect={(label) => onPick({ dim: pickDim, value: label, label: `${pickLabel}: ${label}` })}
              opacityOf={(label) => pickOpacity(pick, pickDim, label)}
            />
          </div>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
            {segments.map((seg, i) => {
              const pct = (Math.max(0, seg.qty) / total * 100);
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => onPick({ dim: pickDim, value: seg.label, label: `${pickLabel}: ${seg.label}` })}
                  className="rounded-sm hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1E4076]"
                  style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, textAlign: "left", opacity: pickOpacity(pick, pickDim, seg.label), transition: "opacity 0.15s ease" }}
                >
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: seg.color, flexShrink: 0 }} />
                  <span style={{ flex: 1, color: "#334155", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {seg.label}
                  </span>
                  <span style={{ color: "#101828", fontWeight: 700, fontVariantNumeric: "tabular-nums", minWidth: 34, textAlign: "right" }}>
                    {pct.toFixed(0)}%
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export interface OutputStats {
  total: number; prevTotal: number; trend: number | null; theoretical: number | null;
  skuCount: number; poCount: number;
  byPlant: { name: string; qty: number }[];
}

/** /api/dashboard/output-stats for one Output visual: header filters + FG / Bulk + the pick (unless `own` made it). */
export function useOutputStats(
  filters: TacticalFilters, metric: "fg" | "bulk", pick: OutputPick | null, own: OutputPickDim | OutputPickDim[],
  /** priorYear: same request one year back (vs Last year); enabled false = no fetch, data null */
  opts: { priorYear?: boolean; enabled?: boolean } = {},
) {
  const { priorYear = false, enabled = true } = opts;
  let params = outputParams(filters, pick, own);
  params.set("metric", metric);
  if (priorYear) params = priorYearParams(params);
  const url = enabled ? withBase(`/api/dashboard/output-stats?${params}`) : "";
  const [state, setState] = useState<{ url: string; data: OutputStats | null; loading: boolean }>({ url: "", data: null, loading: enabled });
  useEffect(() => {
    if (!url) { setState({ url: "", data: null, loading: false }); return; }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: OutputStats | null) => { if (!cancelled) setState({ url, data: d, loading: false }); })
      .catch(() => { if (!cancelled) setState({ url, data: null, loading: false }); });
    return () => { cancelled = true; };
  }, [url]);
  return state;
}

function OutputSection({ kpi, loading, tacticalFilters }: Pick<TacticalViewProps, "kpi" | "loading"> & { tacticalFilters: TacticalFilters }) {
  const { t } = useT();
  const [metric, setMetric] = useState<"fg" | "bulk">("fg");
  // Cross-filter inside Output (CLAUDE.md → Chart cross-filter): one pick, cleared by the same click, ✕ or Esc,
  // and reset when the header filters or FG / Bulk change.
  const [pick, setPick] = useState<OutputPick | null>(null);
  const onPick = useCallback((p: OutputPick) => setPick((cur) => togglePick(cur, p)), []);
  useEffect(() => { setPick(null); }, [tacticalFilters.plant, tacticalFilters.startDate, tacticalFilters.endDate, tacticalFilters.period, metric]);
  useEffect(() => {
    if (!pick) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setPick(null); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [pick]);

  // Mini cards + donut follow the header filters, FG / Bulk and the pick (/api/dashboard/output-stats).
  // The donut that owns the pick keeps all its slices (it highlights instead) — same rule as the other Output charts.
  // Plant = the plant of the row's form (lib/queries/ → OUTPUT_PLANT_SQL); no separate form donut (user 2026-11-02).
  const cards = useOutputStats(tacticalFilters, metric, pick, []);
  const plantStats = useOutputStats(tacticalFilters, metric, pick, "plant");

  const plantSegs = useMemo(() => (plantStats.data?.byPlant ?? [])
    .filter((d) => d.qty > 0)
    .map((d, i) => ({ label: d.name, qty: d.qty, color: PLANT_COLORS[i % PLANT_COLORS.length] as string })), [plantStats.data]);

  return (
    <div className="flex flex-col gap-4">
      <SectionHeading
        title={t("card_output")}
        right={
          <>
            <SegmentedToggle<"fg" | "bulk">
              ariaLabel="Output metric"
              options={[{ key: "fg", label: "FG" }, { key: "bulk", label: "Bulk" }]}
              value={metric}
              onChange={setMetric}
            />
            {pick && (
              <span
                className="inline-flex items-center gap-1.5 rounded-full border border-[#C3CEE3] bg-[#EEF4FB] pl-2.5 pr-1 py-0.5 text-[11px] text-[#16305C]"
                style={{ fontFamily: "Lato, sans-serif" }}
              >
                <span className="text-slate-500">{t("output_pick_filtered")}</span>
                <span className="font-bold max-w-[320px] truncate">{pick.label}</span>
                <button
                  type="button"
                  onClick={() => setPick(null)}
                  aria-label={t("output_pick_clear")}
                  title={t("output_pick_clear")}
                  className="rounded-full w-4 h-4 inline-flex items-center justify-center hover:bg-[#C3CEE3] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1E4076]"
                >
                  ×
                </button>
              </span>
            )}
          </>
        }
      />

      <div className="grid grid-cols-3 gap-3">
        {loading || (cards.loading && !cards.data) ? (
          Array.from({ length: 3 }).map((_, i) => <SkeletonCard key={i} />)
        ) : (
          <>
            <OutputFGCard
              metric={metric}
              qty={cards.data?.total ?? 0}
              trend={cards.data?.trend ?? null}
              theoretical={cards.data?.theoretical}
              noData={!cards.data}
            />
            <OutputCountCard
              metric={metric}
              skuCount={cards.data?.skuCount}
              poCount={cards.data?.poCount}
              noData={!cards.data}
            />
            <OutputPieCard title={t("output_pie_plant")} pickLabel={t("output_pick_plant")} segments={plantSegs} noData={!plantStats.data} unit={metric === "bulk" ? "kg" : "pcs"} pickDim="plant" pick={pick} onPick={onPick} />
          </>
        )}
      </div>

      <div className="grid grid-cols-[3fr_2fr] gap-4">
        <TacticalOutputTrendChart filters={tacticalFilters} metric={metric} pick={pick} onPick={onPick} />
        <TopLineByOutputTable filters={tacticalFilters} metric={metric} pick={pick} onPick={onPick} />
      </div>

      <OutputMixRow filters={tacticalFilters} metric={metric} pick={pick} onPick={onPick} />
    </div>
  );
}

function OEESection() {
  return (
    <div className="flex flex-col gap-4">
      <SectionHeading title="OEE" />
      <div className="grid grid-cols-2 gap-4">
        <ChartPlaceholder title="OEE Composition (Availability · Performance · Quality)" height={260} />
        <ChartPlaceholder title="OEE Trend" subtitle="%, monthly" height={260} />
      </div>
    </div>
  );
}

function YieldSection() {
  return (
    <div className="flex flex-col gap-4">
      <SectionHeading title="Yield" />
      <div className="grid grid-cols-2 gap-3">
        <ChartPlaceholder title="Bulk Loss" height={120} />
        <ChartPlaceholder title="Pack Loss" height={120} />
      </div>
      <ChartPlaceholder title="Loss Trend" subtitle="Bulk loss %, per month" height={180} />
    </div>
  );
}

// ── Main TacticalView ─────────────────────────────────────────────────────────

export function TacticalView(props: TacticalViewProps) {
  const { kpi, loading, plantLT, stageStd, stageLoading, ltBasis } = props;
  const [activeTab, setActiveTab] = useState<TabId>("leadtime");

  const sectionRefs = useRef<Record<TabId, HTMLElement | null>>({
    leadtime: null, productivity: null, output: null,
    oee: null, energy: null, yield: null,
  });

  useEffect(() => {
    const observers: IntersectionObserver[] = [];
    const entries = new Map<TabId, boolean>();

    TABS.forEach(({ id }) => {
      const el = sectionRefs.current[id];
      if (!el) return;
      const obs = new IntersectionObserver(
        ([entry]) => {
          entries.set(id, entry.isIntersecting);
          const first = TABS.find(({ id: tid }) => entries.get(tid));
          if (first) setActiveTab(first.id);
        },
        { threshold: 0.15, rootMargin: "-64px 0px 0px 0px" }
      );
      obs.observe(el);
      observers.push(obs);
    });
    return () => observers.forEach((o) => o.disconnect());
  }, []);

  const scrollTo = useCallback((id: TabId) => {
    const el = sectionRefs.current[id];
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    setActiveTab(id);
  }, []);

  const setRef = useCallback((id: TabId) => (el: HTMLElement | null) => {
    sectionRefs.current[id] = el;
  }, []);

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* ── Sticky tab bar — minimal: text tabs on the page background, navy underline on the active one ── */}
      <div className="sticky top-0 z-20 bg-[#F7F8FA] border-b border-slate-200 shrink-0">
        <div className="flex items-center gap-5 overflow-x-auto">
          {TABS.map((tab) => { const locked = "locked" in tab && tab.locked; return (
            <button
              key={tab.id}
              onClick={() => { if (!locked) scrollTo(tab.id); }}
              disabled={!!locked}
              aria-current={!locked && activeTab === tab.id ? "true" : undefined}
              title={locked ? "Coming soon — data not connected yet" : undefined}
              className={cn(
                "relative flex items-center gap-1.5 py-2 text-[12px] whitespace-nowrap transition-colors shrink-0 focus:outline-none focus-visible:text-[#1E4076]",
                locked
                  ? "text-slate-300 cursor-not-allowed"
                  : activeTab === tab.id
                    ? "text-slate-900 font-semibold"
                    : "text-slate-500 hover:text-slate-800"
              )}
            >
              {tab.label}
              {locked && (
                <span className="text-[8.5px] font-bold uppercase tracking-[0.1em] text-slate-300">Soon</span>
              )}
              {!locked && activeTab === tab.id && (
                <span className="absolute -bottom-px left-0 right-0 h-[2px] bg-[#1E4076] rounded-full" />
              )}
            </button>
          );})}
        </div>
      </div>

      {/* ── Scrollable content ── */}
      <div className="flex-1 overflow-y-auto">
        {/* No side padding: <main> already has px-5, so tabs, section titles and the filter fields line up (as on Strategic) */}
        <div className="flex flex-col gap-8 py-4">
          <section ref={setRef("leadtime")}>
            <LeadTimeSection {...props} />
          </section>
          <section ref={setRef("output")}>
            <OutputSection kpi={kpi} loading={loading} tacticalFilters={props.tacticalFilters} />
          </section>
          <section ref={setRef("productivity")}>
            <ProductivitySection kpi={kpi} loading={loading} />
          </section>
          <section ref={setRef("yield")}>
            <YieldSection />
          </section>
          <section ref={setRef("oee")}>
            <OEESection />
          </section>
          <section ref={setRef("energy")}>
            <div className="flex flex-col gap-4">
              <SectionHeading title="Energy" />
              <div className="rounded-lg border border-[#EBEBEB] bg-gray-50 p-8 flex items-center justify-center">
                <p className="text-[12px] text-gray-300 font-semibold">Energy data coming soon</p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

