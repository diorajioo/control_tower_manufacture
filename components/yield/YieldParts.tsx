"use client";

import { type ReactNode } from "react";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { SelectField } from "@/components/ui/FilterField";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { DN_PRODUCT_DIMS, SKU_GROUP_HINT, YIELD_DIM_KEYS, orderTypeLabel, unprefix, type CheckDef, type YieldDims, type YieldPick } from "@/lib/yield/yieldFilters";
import { IDR_HINT, type YieldOptions, type YieldUnit } from "@/components/yield/useYield";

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

export function YieldFilterCard({ dims, onChange, options, loading, tab, unit, onUnit }: {
  dims: YieldDims; onChange: (d: YieldDims) => void; options: YieldOptions | null; loading: boolean;
  /** Stage-only filters show on their own tab: SKU group on Upstream; packing type + FG product attributes on Downstream */
  tab: "overview" | "upstream" | "downstream";
  unit: YieldUnit; onUnit: (u: YieldUnit) => void;
}) {
  // MRP controller is no longer offered (CT Manufacturing Reference, 2026-12-14); the dim stays supported in the queries
  const active = YIELD_DIM_KEYS.some((k) => !!dims[k]);
  // Only the values that exist in the open tab's stage: Upstream = mixing lines / SFG order types / upstream sources,
  // Downstream = packing lines / FG order types / downstream sources; Overview = both (lines grouped per stage).
  // On a stage tab the value is stored stage-prefixed ("up:" / "dn:"), so it filters that stage only.
  const pre = tab === "upstream" ? "up" : tab === "downstream" ? "dn" : "";
  const lineOptions = (options?.lines ?? [])
    .filter((v) => !pre || v.startsWith(`${pre}:`))
    .map((v) => ({ value: v, label: v.slice(3), ...(pre ? {} : { group: v.startsWith("up:") ? "Mixing lines · upstream" : "Packing lines · downstream" }) }));
  const staged = (all: string[] | undefined, up: string[] | undefined, dn: string[] | undefined) =>
    pre ? ((pre === "up" ? up : dn) ?? []).map((v) => `${pre}:${v}`) : (all ?? []);
  const typeValues = staged(options?.orderTypes, options?.upOrderTypes, options?.dnOrderTypes);
  const sourceValues = staged(options?.sources, options?.upSources, options?.dnSources);
  /** What the field shows: the stored value when it is one of the options (a plain Overview value shows as this stage's
   *  value when it exists here); otherwise "All" — a value of the other stage does not filter this one. */
  const shown = (v: string | undefined, values: string[]) => {
    if (!v) return "";
    if (values.includes(v)) return v;
    return pre && values.includes(`${pre}:${v}`) ? `${pre}:${v}` : !pre && /^(up|dn):/.test(v) ? v : "";
  };
  return (
    // No overflow-hidden: the dropdown menus must not be clipped
    <div className={`${CARD} px-4 py-2.5 flex items-end gap-3 flex-wrap`} style={FONT}>
      <SelectField
        label="Line" value={shown(dims.line, lineOptions.map((o) => o.value))} allLabel="All lines" width={130} loading={loading}
        hint={"Production line of the order:\n• A mixing line filters upstream\n• A packing line filters downstream\n• The other stage stays unchanged"}
        options={lineOptions}
        onChange={(v) => onChange({ ...dims, line: v })}
      />
      <SelectField
        label="Order type" value={shown(dims.orderType, typeValues)} allLabel="All" width={120} loading={loading}
        hint="SAP process order type: SFG bulk orders (upstream) or FG orders (downstream)."
        options={typeValues.map((v) => ({ value: v, label: orderTypeLabel(unprefix(v)) }))}
        onChange={(v) => onChange({ ...dims, orderType: v })}
      />
      <SelectField
        label="Consumption source" value={shown(dims.source, sourceValues)} allLabel="All" width={150} loading={loading}
        hint={"Where the order's bulk consumption comes from:\n• SAP or FRO = booked consumption\n• Delivered / Target = fallback when consumption is missing or below delivered; loss is then understated"}
        options={sourceValues.map((v) => ({ value: v, label: unprefix(v) }))}
        onChange={(v) => onChange({ ...dims, source: v })}
      />
      {tab === "downstream" && (
        <SelectField
          label="Packing type" value={dims.packingType ?? ""} allLabel="All" width={110} loading={loading}
          hint={"How the bulk is packed (downstream only):\n• DIRECT = bulk filled straight into the FG\n• REFILL = bulk filled into refill packs first, which FG orders then use"}
          options={(options?.packingTypes ?? []).map((v) => ({ value: v, label: v }))}
          onChange={(v) => onChange({ ...dims, packingType: v })}
        />
      )}
      {tab === "upstream" && (
        <SelectField
          label="SKU group" value={dims.skuGroup ?? ""} allLabel="All" width={120} loading={loading} hint={SKU_GROUP_HINT}
          options={(options?.skuGroups ?? []).map((v) => ({ value: v, label: v }))}
          onChange={(v) => onChange({ ...dims, skuGroup: v })}
        />
      )}
      {tab === "downstream" && DN_PRODUCT_DIMS.map((p) => (
        <SelectField
          key={p.key} label={p.label} value={dims[p.key] ?? ""} allLabel="All" width={p.key === "productName" ? 160 : 120}
          loading={loading} hint={p.hint}
          options={(options?.products?.[p.key] ?? []).map((v) => ({ value: v, label: v }))}
          onChange={(v) => onChange({ ...dims, [p.key]: v })}
        />
      ))}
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
        <SegmentedToggle<YieldUnit> ariaLabel="Unit" value={unit} onChange={onUnit}
          options={[{ key: "t", label: "Tonnes" }, { key: "kg", label: "Kg" }, { key: "idr", label: "IDR", hint: IDR_HINT }]} />
      </div>
    </div>
  );
}

// ── Orders needing a second look ──────────────────────────────────────────────

export interface CheckItem { def: CheckDef; count: number | null; sub: string; detail?: string; stageLabel?: string }

/** A rule of several sentences reads as bullet points in its tooltip */
const asPoints = (rule: string) => {
  const parts = rule.split(/(?<=\.)\s+/).filter(Boolean);
  return parts.length > 1 ? parts.map((s) => `• ${s}`).join("\n") : rule;
};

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
              <InfoTooltip size={11} width={300} text={asPoints(c.def.rule)} footer={c.def.code} />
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
