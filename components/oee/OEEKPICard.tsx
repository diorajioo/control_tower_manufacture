"use client";

import type { ReactNode } from "react";
import { KpiOneLiner } from "@/components/kpi-cards/KpiOneLiner";
import { Fade } from "@/components/ui/Fade";
import { KpiLabel, KpiTargetLine, StatusPill, KpiPriorLine, KpiSparkline, KpiFooter } from "@/components/kpi-cards/KpiCardParts";
import { KpiHighlightTarget } from "@/components/kpi-cards/KpiHighlight";
import { useT } from "@/lib/ui/i18n";
import { withBase } from "@/lib/basePath";

// ── Constants ──────────────────────────────────────────────────────────────────

const OEE_TARGET = 65;

const TONES = {
  on:      { color: "#067647", bg: "#f0fdf6", border: "#bbf0d2", labelKey: "status_on_track"  as const },
  risk:    { color: "#b45309", bg: "#fffaeb", border: "#f0d58a", labelKey: "status_at_risk"   as const },
  off:     { color: "#d92d20", bg: "#fef4f3", border: "#fbd5d1", labelKey: "status_off_track" as const },
  neutral: { color: "#667085", bg: "#f8f9fb", border: "#e4e7ec", labelKey: "status_no_data"   as const },
};

// Fixed identity colors per OEE component: bar width carries the value,
// status pill carries the health signal — component colors stay constant.
const COMPONENT_COLOR: Record<"a" | "p" | "q", string> = {
  a: "#d92d20",  // red   — Availability (matches "off-track" tone)
  p: "#f59e0b",  // golden amber — Performance
  q: "#17b26a",  // green — Quality
};

// ── A / P / Q bar — flex: 1 so all three sit side-by-side in a row ───────────

function APQBar({ label, value, component, noData }: {
  label: string;
  value: number;
  component: "a" | "p" | "q";
  noData: boolean;
}) {
  const color = noData ? "#d0d5dd" : COMPONENT_COLOR[component];
  const pct   = Math.min(100, Math.max(0, value));
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 4 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontSize: 9.5, fontWeight: 700, color: noData ? "#d0d5dd" : color, letterSpacing: "0.06em" }}>
          {label}
        </span>
        <span style={{ fontSize: 9.5, fontWeight: 700, color: noData ? "#d0d5dd" : color, fontVariantNumeric: "tabular-nums" }}>
          {noData ? "—" : `${pct.toFixed(1)}%`}
        </span>
      </div>
      <div style={{ height: 6, borderRadius: 3, background: "#f1f5f9" }}>
        <div style={{ height: "100%", borderRadius: 3, background: noData ? "#e2e8f0" : color, width: `${pct}%`, transition: "width 500ms ease" }} />
      </div>
    </div>
  );
}

// ── Props ──────────────────────────────────────────────────────────────────────

export interface OEEKPICardProps {
  oee: {
    value: number; availability: number; performance: number; quality: number;
    prevValue: number; trend: number | null; sparkline: number[];
    byPlant: { PLANT: string }[];
  } | null | undefined;
  toggle: ReactNode;
  onSparkClick?: () => void;
  insightId?: string;
}

// ── Card ───────────────────────────────────────────────────────────────────────

export function OEEKPICard({ oee, toggle, onSparkClick, insightId }: OEEKPICardProps) {
  const { t } = useT();

  const noData = !oee || oee.byPlant.length === 0;
  const z = (n: number) => Math.round(n * 0.8 * 2) / 2;

  const toneKey: keyof typeof TONES = noData ? "neutral"
    : oee.value >= OEE_TARGET ? "on"
    : oee.value >= 55 ? "risk"
    : "off";
  const tone = TONES[toneKey];

  const trend = oee?.trend ?? null;
  const trendToneKey: keyof typeof TONES = noData ? "neutral"
    : trend === null ? "neutral"
    : trend > 0 ? "on"
    : trend >= -5 ? "risk"
    : "off";
  const trendTone = TONES[trendToneKey];

  const ppGap    = noData ? null : oee.value - OEE_TARGET;
  const gapText  = ppGap !== null ? `${ppGap >= 0 ? "+" : ""}${ppGap.toFixed(2)}%` : undefined;
  const gapColor = ppGap !== null ? (ppGap >= 0 ? "#1E4076" : "#d92d20") : "#98a2b3";

  return (
    <KpiHighlightTarget id="oee">
      <div style={{ background: "white", border: "1px solid #EBEBEB", borderRadius: 8, display: "flex", flexDirection: "column", overflow: "hidden", width: "100%", fontFamily: "Lato, sans-serif", height: "100%" }}>
        <div style={{ flex: 1, padding: `${z(14)}px ${z(16)}px 0`, display: "flex", flexDirection: "column", minWidth: 0 }}>

          {/* ── Label ⓘ · toggle ── */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: z(12), minHeight: 24 }}>
            <KpiLabel
              label="OEE"
              info="Overall Equipment Effectiveness from IoT monitoring (AUK system). OEE = Availability × Performance × Quality, averaged over 15-minute intervals across all active machines."
            />
            {toggle}
          </div>

          <Fade depKey={String(oee?.value ?? "nodata")} className="flex-1 min-w-0">
            <div style={{ display: "flex", flexDirection: "column", gap: z(5) }}>

              {/* ── Value ── */}
              <div style={{ display: "flex", alignItems: "baseline", gap: z(6), marginTop: z(8) }}>
                <span style={{ fontSize: 30, fontWeight: 700, letterSpacing: "-0.015em", color: noData ? "#d0d5dd" : "#101828", fontVariantNumeric: "tabular-nums", lineHeight: 1 }}>
                  {noData ? "—" : oee.value.toFixed(2)}
                </span>
                <span style={{ fontSize: 12, color: "#98a2b3" }}>%</span>
              </div>

              {/* ── Gap to target ── */}
              <KpiTargetLine
                delta={gapText}
                color={gapColor}
                text={`vs target ${OEE_TARGET}.00%`}
              />

              {/* ── A / P / Q bars — three equal columns side by side ── */}
              <div style={{ display: "flex", gap: 8, marginTop: z(8), marginBottom: z(4) }}>
                <APQBar label="A" value={oee?.availability ?? 0} component="a" noData={noData} />
                <APQBar label="P" value={oee?.performance  ?? 0} component="p" noData={noData} />
                <APQBar label="Q" value={oee?.quality      ?? 0} component="q" noData={noData} />
              </div>

              {/* ── Status pill (left) · sparkline (right) ── */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: z(8) }}>
                <StatusPill color={tone.color} bg={tone.bg} border={tone.border} label={t(tone.labelKey)} />
                <KpiSparkline
                  data={noData ? [] : (oee?.sparkline ?? [])}
                  caption={`${oee?.sparkline?.length ?? 0} weeks · %`}
                  z={z}
                  onClick={onSparkClick}
                  label="OEE"
                />
              </div>

              {/* ── Prior period ── */}
              <KpiPriorLine
                pct={noData ? null : trend}
                color={trendTone.color}
                emptyText="No prior period data"
              />
            </div>
          </Fade>

          <KpiOneLiner id={insightId} z={z} />
          <div style={{ height: z(12) }} />
        </div>

        <KpiFooter href={withBase("/oee")} z={z} />
      </div>
    </KpiHighlightTarget>
  );
}
