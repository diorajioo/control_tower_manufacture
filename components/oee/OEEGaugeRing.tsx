"use client";

// OEE concentric ring gauge — 4 rings outer-to-inner: Quality · Performance · Availability · OEE
// Each ring: track (gray) + arc colored by identity, drawn from 12 o'clock (SVG rotate -90).

const OEE_TARGET = 65;

const RINGS = [
  { key: "quality",      label: "Quality",      color: "#17b26a", r: 78 },
  { key: "performance",  label: "Performance",  color: "#f59e0b", r: 60 },
  { key: "availability", label: "Availability", color: "#d92d20", r: 42 },
  { key: "oee",          label: "OEE",          color: "#1E4076", r: 24 },
] as const;

const SW = 13; // stroke width for each ring
const CX = 90, CY = 86;
const W = 180, H = 190;

function arc(r: number, pct: number) {
  const c = 2 * Math.PI * r;
  const fill = Math.min(1, Math.max(0, pct / 100)) * c;
  return { dasharray: `${fill.toFixed(2)} ${c.toFixed(2)}`, dashoffset: `${(c * 0.25).toFixed(2)}` };
}

export function OEEGaugeRing({
  oee, availability, performance, quality, noData = false,
}: {
  oee: number; availability: number; performance: number; quality: number; noData?: boolean;
}) {
  const vals: Record<string, number> = { oee, availability, performance, quality };

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, fontFamily: "Lato, sans-serif" }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxWidth: 220, flexShrink: 0 }}>
        {/* Target tick at 65% — only on the OEE (innermost) ring */}
        {!noData && (() => {
          const r = 24;
          const angle = ((OEE_TARGET / 100) * 2 * Math.PI) - Math.PI / 2;
          const inner = r - SW / 2 - 2, outer = r + SW / 2 + 2;
          return (
            <line
              x1={CX + inner * Math.cos(angle)} y1={CY + inner * Math.sin(angle)}
              x2={CX + outer * Math.cos(angle)} y2={CY + outer * Math.sin(angle)}
              stroke="#f59e0b" strokeWidth={2} strokeLinecap="round"
            />
          );
        })()}

        {RINGS.map(({ key, color, r }) => {
          const { dasharray, dashoffset } = arc(r, noData ? 0 : vals[key]);
          return (
            <g key={key}>
              {/* Track */}
              <circle cx={CX} cy={CY} r={r} fill="none" stroke="#f1f5f9" strokeWidth={SW} />
              {/* Value arc */}
              <circle
                cx={CX} cy={CY} r={r}
                fill="none"
                stroke={noData ? "#e2e8f0" : color}
                strokeWidth={SW}
                strokeDasharray={dasharray}
                strokeDashoffset={dashoffset}
                strokeLinecap="round"
                style={{ transition: "stroke-dasharray 600ms cubic-bezier(0.22,1,0.36,1)" }}
              />
            </g>
          );
        })}

        {/* Center: OEE value */}
        <text
          x={CX} y={CY - 6}
          textAnchor="middle" dominantBaseline="middle"
          fontSize={22} fontWeight={700} fontFamily="Lato, sans-serif"
          fill={noData ? "#d0d5dd" : "#101828"}
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {noData ? "—" : oee.toFixed(1)}
        </text>
        <text
          x={CX} y={CY + 13}
          textAnchor="middle"
          fontSize={10} fill="#98a2b3" fontFamily="Lato, sans-serif"
        >
          OEE %
        </text>
      </svg>

      {/* Legend: 2×2 grid */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px 20px", width: "100%", maxWidth: 200 }}>
        {RINGS.map(({ key, label, color }) => (
          <div key={key} style={{ display: "flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: noData ? "#e2e8f0" : color, flexShrink: 0 }} />
            <span style={{ fontSize: 9.5, color: "#667085" }}>{label}</span>
            <span style={{ fontSize: 9.5, fontWeight: 700, color: noData ? "#d0d5dd" : "#101828", marginLeft: "auto", fontVariantNumeric: "tabular-nums" }}>
              {noData ? "—" : `${vals[key].toFixed(1)}%`}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
