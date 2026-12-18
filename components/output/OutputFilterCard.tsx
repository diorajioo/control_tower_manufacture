"use client";

// Output page filter card — multi-select dims: Brand · Line · SKU Group (FG only) · Variant · Material Form.
// Analogous to LeadTimeFilterCard; options fetched from /api/output/options filtered by header filters + metric.

import { withBase } from "@/lib/basePath";
import { useEffect, useState } from "react";
import { MultiSelectField, type FieldOption } from "@/components/ui/FilterField";
import { OUTPUT_DIM_COLUMNS, type OutputDims } from "@/lib/output/outputDims";

type Options = Partial<Record<keyof OutputDims, FieldOption[]>>;

export function OutputFilterCard({
  base,
  metric,
  dims,
  onDims,
}: {
  base: { plant: string; startDate: string; endDate: string; period?: string };
  metric: "fg" | "bulk";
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

  const active = OUTPUT_DIM_COLUMNS.filter(({ key }) => (dims[key]?.length ?? 0) > 0).length;

  return (
    <div className="rounded-lg border border-[#EBEBEB] bg-white px-3 py-2.5 flex items-end gap-2.5 flex-wrap">
      {OUTPUT_DIM_COLUMNS.map(({ key, label, allLabel, width, bulkCol }) => {
        const unavailable = metric === "bulk" && bulkCol === null;
        if (unavailable) return null;
        return (
          <MultiSelectField
            key={key}
            label={label}
            value={dims[key] ?? []}
            width={width}
            options={options?.[key] ?? []}
            loading={!options}
            allLabel={allLabel}
            onChange={(v) => onDims({ ...dims, [key]: v.length ? v : undefined })}
          />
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
