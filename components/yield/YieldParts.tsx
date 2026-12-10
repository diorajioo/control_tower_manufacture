"use client";

import { type ReactNode } from "react";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { SelectField } from "@/components/ui/FilterField";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { orderTypeLabel, type CheckDef, type YieldDims, type YieldPick } from "@/lib/yield/yieldFilters";
import type { YieldOptions, YieldUnit } from "@/components/yield/useYield";

// Building blocks of the Yield page (app/yield): card shell, empty note, pick chip, filter card, check cards, pack loss.

const FONT = { fontFamily: "Lato, sans-serif" } as const;
export const CARD = "rounded-lg border border-[#EBEBEB] bg-white";

// ── Card shell ────────────────────────────────────────────────────────────────

/** White card with the standard chart title row (11.5px bold uppercase), hint, info ⓘ and right-hand actions. */
export function YieldCard({ title, hint, info, actions, loading, children, className = "" }: {
  title: string; hint?: string; info?: string; actions?: ReactNode; loading?: boolean; children: ReactNode; className?: string;
}) {
  return (
    <div className={`${CARD} p-4 flex flex-col min-w-0 ${className}`} style={FONT}>
      <div className="flex items-center gap-1.5 mb-3 min-h-[26px] flex-wrap">
        <p className="text-[11.5px] font-bold uppercase tracking-[0.06em] text-slate-500">{title}</p>
        {info && <InfoTooltip text={info} size={13} width={280} />}
        {loading && <span className="w-3 h-3 border border-[#1E4076] border-t-transparent rounded-full animate-spin inline-block" />}
        {hint && <span className="text-[11px] text-[#98a2b3] ml-1">{hint}</span>}
        <div className="flex-1" />
        {actions}
      </div>
      {children}
    </div>
  );
}

export function EmptyNote({ text = "No orders for the selected filters", height = 200 }: { text?: string; height?: number }) {
  return (
    <div className="flex items-center justify-center" style={{ height }}>
      <p className="text-[11px] text-[#98a2b3]">{text}</p>
    </div>
  );
}

export function Skeleton({ height }: { height: number }) {
  return <div className="rounded bg-[#f9fafb] animate-pulse" style={{ height }} />;
}

// ── Pick chip ─────────────────────────────────────────────────────────────────

export function PickChip({ pick, onClear }: { pick: YieldPick | null; onClear: () => void }) {
  if (!pick) return null;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C3CEE3] bg-[#EEF4FB] pl-2.5 pr-1 py-0.5 text-[11px] text-[#16305C]" style={FONT}>
      <span className="text-slate-500">Order list filtered by</span>
      <span className="font-bold max-w-[320px] truncate">{pick.label}</span>
      <button
        type="button" onClick={onClear} aria-label="Clear filter" title="Clear filter (Esc)"
        className="rounded-full w-4 h-4 inline-flex items-center justify-center hover:bg-[#C3CEE3] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1E4076]"
      >×</button>
    </span>
  );
}

// ── Yield filter card ─────────────────────────────────────────────────────────

export function YieldFilterCard({ dims, onChange, options, loading, showPackingType, unit, onUnit }: {
  dims: YieldDims; onChange: (d: YieldDims) => void; options: YieldOptions | null; loading: boolean;
  /** Packing type exists on FG orders only — shown on the Downstream tab */
  showPackingType: boolean;
  unit: YieldUnit; onUnit: (u: YieldUnit) => void;
}) {
  const active = !!(dims.orderType || dims.source || dims.mrp || dims.line || dims.packingType);
  const lineOptions = (options?.lines ?? []).map((v) => {
    const up = v.startsWith("up:");
    return { value: v, label: v.slice(3), group: up ? "Mixing lines · upstream" : "Packing lines · downstream" };
  });
  return (
    // No overflow-hidden: the dropdown menus must not be clipped
    <div className={`${CARD} px-4 py-2.5 flex items-end gap-3 flex-wrap`} style={FONT}>
      <SelectField
        label="MRP controller" value={dims.mrp ?? ""} allLabel="All" width={150} loading={loading}
        hint="SAP MRP controller (planner) of the FG order. FG orders only, so it filters the downstream figures; upstream SFG bulk orders have none and stay unchanged."
        options={(options?.mrps ?? []).map((v) => ({ value: v, label: v }))}
        onChange={(v) => onChange({ ...dims, mrp: v })}
      />
      <SelectField
        label="Line" value={dims.line ?? ""} allLabel="All lines" width={130} loading={loading}
        hint="Production line of the order. A mixing line filters upstream, a packing line filters downstream; the other stage is unchanged."
        options={lineOptions}
        onChange={(v) => onChange({ ...dims, line: v })}
      />
      <SelectField
        label="Order type" value={dims.orderType ?? ""} allLabel="All" width={120} loading={loading}
        hint="SAP process order type: SFG bulk orders (upstream) or FG orders (downstream)."
        options={(options?.orderTypes ?? []).map((v) => ({ value: v, label: orderTypeLabel(v) }))}
        onChange={(v) => onChange({ ...dims, orderType: v })}
      />
      <SelectField
        label="Consumption source" value={dims.source ?? ""} allLabel="All" width={150} loading={loading}
        hint="Where the order's bulk consumption comes from: SAP or FRO booking, or a fallback (Delivered / Target) when consumption is missing or below delivered — loss is then understated."
        options={(options?.sources ?? []).map((v) => ({ value: v, label: v }))}
        onChange={(v) => onChange({ ...dims, source: v })}
      />
      {showPackingType && (
        <SelectField
          label="Packing type" value={dims.packingType ?? ""} allLabel="All" width={110} loading={loading}
          hint="DIRECT = bulk filled straight into the FG; REFILL = bulk filled into refill packs first, which FG orders then use. Downstream only."
          options={(options?.packingTypes ?? []).map((v) => ({ value: v, label: v }))}
          onChange={(v) => onChange({ ...dims, packingType: v })}
        />
      )}
      {active && (
        <button
          type="button" onClick={() => onChange({})}
          className="h-7 px-2.5 text-[11px] font-semibold text-[#1E4076] hover:text-[#16305C] rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1E4076]"
        >
          Reset
        </button>
      )}
      <div className="flex-1" />
      <div>
        <span className="block mb-0.5 text-[9.5px] font-bold uppercase tracking-[0.08em] text-slate-500">Unit</span>
        <SegmentedToggle<YieldUnit> ariaLabel="Weight unit" value={unit} onChange={onUnit} options={[{ key: "t", label: "Tonnes" }, { key: "kg", label: "Kg" }]} />
      </div>
    </div>
  );
}

// ── Orders needing a second look ──────────────────────────────────────────────

export interface CheckItem { def: CheckDef; count: number | null; sub: string; detail?: string; stageLabel?: string }

/** One card per check: name (+ rule on hover), count, note, "View POs" (opens the PO list). */
export function CheckCards({ items, onView }: { items: CheckItem[]; onView: (item: CheckItem) => void }) {
  return (
    <div className="grid gap-2.5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }}>
      {items.map((c) => {
        const review = c.def.owner.startsWith("Review");
        return (
          <div key={`${c.stageLabel ?? ""}${c.def.key}`} className="rounded-lg border border-[#EBEBEB] bg-white px-3 py-2.5 flex flex-col gap-1" style={FONT}>
            <span className="flex items-center gap-1.5 text-[11px] text-[#475467]">
              {c.stageLabel ? `${c.stageLabel} · ` : ""}{c.def.label}
              <InfoTooltip size={11} width={300} text={c.def.rule} footer={c.def.code} />
            </span>
            <span className="text-[22px] font-bold leading-none tabular-nums text-[#101828]">{c.count == null ? "—" : c.count.toLocaleString("en-US")}</span>
            <span className="text-[11px] font-bold" style={{ color: review ? "#b45309" : "#067647" }}>{c.sub}</span>
            {c.detail && <span className="text-[10.5px] text-[#667085] tabular-nums">{c.detail}</span>}
            <button
              type="button" onClick={() => onView(c)} disabled={!c.count}
              className="mt-1 self-start h-6 px-2.5 rounded-md border border-[#C3CEE3] bg-[#EEF4FB] text-[10.5px] font-semibold text-[#16305C] hover:bg-[#DDE7F5] disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1E4076]"
            >
              View POs
            </button>
          </div>
        );
      })}
    </div>
  );
}

// ── Pack loss (coming soon) ───────────────────────────────────────────────────

export function PackLossCard() {
  return (
    <YieldCard title="Pack loss" hint="Coming soon">
      <p className="text-[12px] text-[#475467]">
        The pack loss view will sit here, next to bulk loss. Definition, data source and layout are still to be agreed.
      </p>
    </YieldCard>
  );
}
