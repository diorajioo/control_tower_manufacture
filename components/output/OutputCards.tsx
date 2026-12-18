"use client";

import { pickOpacity, type OutputPick, type OutputPickDim } from "@/components/output/outputPick";
import { StatusDot } from "@/components/ui/StatusDot";
import { outputAchievementStatus } from "@/lib/kpi/alerts";
import { StatusPill } from "@/components/kpi-cards/KpiCardParts";
import { useT } from "@/lib/ui/i18n";
import { type DonutSegment, PieChart, TONE_TREND, trendToneKey } from "@/components/tactical/TacticalCards";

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

export function OutputPieCard({ title, pickLabel, segments, noData, loading = false, pickDim, pick, onPick, unit = "pcs" }: {
  title: string;
  /** Fetch running: pulse placeholder before the first data, never "No data" */
  loading?: boolean;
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
      {loading && (noData || total <= 0) ? (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div className="animate-pulse" style={{ width: 90, height: 90, borderRadius: "50%", background: "#f3f4f6" }} aria-hidden />
        </div>
      ) : noData || total <= 0 ? (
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
