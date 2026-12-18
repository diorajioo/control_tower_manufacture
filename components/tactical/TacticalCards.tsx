"use client";

import { useState } from "react";
import { FloatingTooltip } from "@/components/ui/FloatingTooltip";
import { StatusDot } from "@/components/ui/StatusDot";
import { TOOLTIP_COLORS } from "@/components/charts/StandardLine";
import { LEAD_TIME_TARGET_DAYS } from "@/lib/lead-time/leadTimeDefinition";
import { LeadTimeGaugeBar } from "@/components/lead-time/LeadTimeGaugeBar";
import { type LtUnit, fmtLt, ltFactor } from "@/components/tactical/types";

// ── Tone system ───────────────────────────────────────────────────────────────

export const TONE_TREND = {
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

export function trendToneKey(trend: number | null, inverse = false): ToneKey {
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
  /** No status dot — for figures where up / down is neither good nor bad (volumes, counts) */
  hideStatus?: boolean;
}

export function TKpiCard({
  label, value, unit, trend = null, inverse = false,
  sparkline, sparkUnit, ltDays, deltaAbsValue, deltaUnit, subLabel, footerLeft, noData = false,
  gaugeCounts, gaugePoCount, gaugePoStageLabel, ltUnit = "days", hideStatus = false,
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
                <span style={{ fontSize: 11.5, fontWeight: 700, color: hideStatus ? "#667085" : trendGood ? "#067647" : "#d92d20", fontVariantNumeric: "tabular-nums" }}>
                  {isUp ? "↗" : "↘"} {(trend > 0 ? "+" : "") + trend.toFixed(1)}%
                </span>
              )}
            </div>

            <div style={{ fontSize: 11, color: "#98a2b3" }}>
              {subLabel ?? (ltDays !== undefined
                ? `vs ${LEAD_TIME_TARGET_DAYS * ltFactor(ltUnit)}-${ltUnit === "hours" ? "hour" : "day"} target`
                : deltaAbsValue != null || trend !== null ? "vs prior period" : "")}
            </div>

            {!hideStatus && <StatusDot color={tone.color} label={statusLabel} />}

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

export interface DonutSegment { color: string; value: number; label: string; sub?: string }

export function PieChart({ segments, size = 120, unit = "days", fmt, onSelect, opacityOf }: {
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

export function DonutCard({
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
          <div className="animate-pulse" style={{ width: 120, height: 120, borderRadius: "50%", background: "#f3f4f6" }} />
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


// ── Shared chart/section primitives ───────────────────────────────────────────

export function ChartPlaceholder({ title, subtitle, height = 220 }: { title: string; subtitle?: string; height?: number }) {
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

export function SectionHeading({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 flex-wrap">
      <h2 className="text-[17px] font-bold text-gray-800">{title}</h2>
      {right && <div className="flex items-center gap-2 flex-wrap">{right}</div>}
    </div>
  );
}

export function SkeletonCard() {
  return <div className="rounded-lg border border-[#EBEBEB] bg-white p-4 h-[140px] animate-pulse bg-gray-50" />;
}
