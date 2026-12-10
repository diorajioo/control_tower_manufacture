"use client";

import { Lock } from "lucide-react";
import { InfoTooltip } from "@/components/ui/InfoTooltip";

// Standard segmented toggle — same style as the Overview KPI card toggles
// (Gross / Nett, Finished Goods / Bulk): gray pill track, active option = white chip with a soft shadow.
// Use this for every new toggle; spec in docs/UI_UX.md → Segmented Toggle.
// `locked` options show a lock icon and cannot be selected (same rule as locked header views: data not connected yet).
// `hint` = definition of that option, shown as a tooltip when the option is hovered (no separate ⓘ).
export function SegmentedToggle<T extends string>({ options, value, onChange, ariaLabel }: {
  options: { key: T; label: string; locked?: boolean; hint?: string }[];
  value: T;
  onChange: (v: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      style={{ background: "#f2f3f6", borderRadius: 7, padding: 3, display: "flex", gap: 2 }}
    >
      {options.map((o) => {
        const active = value === o.key;
        const button = (
          <button
            key={o.key}
            onClick={() => { if (!o.locked) onChange(o.key); }}
            disabled={o.locked}
            title={o.locked && !o.hint ? "Coming soon — data not connected yet" : undefined}
            aria-pressed={active}
            style={{
              fontSize: 11,
              fontWeight: 600,
              padding: "4px 10px",
              borderRadius: 5,
              border: "none",
              cursor: o.locked ? "not-allowed" : "pointer",
              display: "flex",
              alignItems: "center",
              gap: 4,
              background: active ? "white" : "transparent",
              color: o.locked ? "#c5cad8" : active ? "#101828" : "#667085",
              boxShadow: active ? "0 1px 2px rgba(16,24,40,.08)" : "none",
              fontFamily: "Lato, sans-serif",
              transition: "background 0.15s, color 0.15s",
            }}
          >
            {o.locked && <Lock size={9} strokeWidth={2} />}
            {o.label}
          </button>
        );
        return o.hint
          ? <InfoTooltip key={o.key} text={o.hint} width={260}>{button}</InfoTooltip>
          : button;
      })}
    </div>
  );
}
