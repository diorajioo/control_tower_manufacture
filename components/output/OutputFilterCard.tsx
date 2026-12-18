"use client";

// Output page filter card (sticky on the page, same layout as LeadTimeFilterCard):
// Finished Goods / Bulk · then No. PO · Activity · Line category · Line · SKU group · SKU · Variant · Brand · Material form.
// Activity and Line category come from the FG PO's lead time rows; they and SKU group do not exist for Bulk and are
// shown locked there (CLAUDE.md → Filter contract). Options from /api/output/options (header filters + metric).

import { withBase } from "@/lib/basePath";
import { useEffect, useState } from "react";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { FIELD_LABEL, MultiSelectField, type FieldOption } from "@/components/ui/FilterField";
import { OUTPUT_DIM_COLUMNS, dimAvailable, type OutputDims } from "@/lib/output/outputDims";

type Options = Partial<Record<keyof OutputDims, FieldOption[]>>;

export function OutputFilterCard({
  base,
  metric,
  onMetric,
  dims,
  onDims,
}: {
  base: { plant: string; startDate: string; endDate: string; period?: string };
  metric: "fg" | "bulk";
  onMetric: (m: "fg" | "bulk") => void;
  dims: OutputDims;
  onDims: (d: OutputDims) => void;
}) {
  const [options, setOptions] = useState<Options | null>(null);

  useEffect(() => {
    let cancelled = false;
    setOptions(null);
    const params = new URLSearchParams({ plant: base.plant, startDate: base.startDate, endDate: base.endDate, metric });
    if (base.period) params.set("period", base.period);
    fetch(withBase(`/api/output/options?${params}`))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled && d && !d.error) setOptions(d); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [base.plant, base.startDate, base.endDate, base.period, metric]);

  const bulk = metric === "bulk";
  const active = OUTPUT_DIM_COLUMNS.filter((c) => dimAvailable(c, bulk) && (dims[c.key]?.length ?? 0) > 0).length;

  return (
    <div className="flex items-end gap-2.5 flex-wrap">
      <div className="shrink-0">
        <span className={FIELD_LABEL}>Output</span>
        <SegmentedToggle<"fg" | "bulk">
          ariaLabel="Output metric"
          options={[{ key: "fg", label: "Finished Goods" }, { key: "bulk", label: "Bulk" }]}
          value={metric}
          onChange={onMetric}
        />
      </div>

      <div className="w-px self-stretch bg-slate-100 mx-0.5" />

      {OUTPUT_DIM_COLUMNS.map((c) => {
        const field = (
          <MultiSelectField
            key={c.key}
            label={c.label}
            value={dimAvailable(c, bulk) ? dims[c.key] ?? [] : []}
            width={c.width}
            options={options?.[c.key] ?? []}
            loading={!options}
            allLabel={c.allLabel}
            onChange={(v) => onDims({ ...dims, [c.key]: v.length ? v : undefined })}
          />
        );
        if (dimAvailable(c, bulk)) return field;
        // Not in the Bulk data: shown, not usable
        return (
          <div key={c.key} title={`${c.label} is not in the Bulk data (Finished Goods only)`} aria-disabled="true">
            <div className="pointer-events-none select-none opacity-40">{field}</div>
          </div>
        );
      })}

      {active > 0 && (
        <button
          onClick={() => onDims({})}
          className="h-7 px-2 rounded-md text-[11px] font-semibold text-slate-500 hover:text-slate-700 hover:bg-slate-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E4076]/40"
        >
          Clear filters ({active})
        </button>
      )}
    </div>
  );
}
