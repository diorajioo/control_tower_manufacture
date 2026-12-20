"use client";

import { withBase } from "@/lib/basePath";
import { dimsKey } from "@/lib/output/outputDims";
import { useState, useEffect, useMemo } from "react";
import { outputParams, pickOpacity, type OutputPick } from "@/components/output/outputPick";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { useT } from "@/lib/ui/i18n";
import { MultiSelectField } from "@/components/ui/FilterField";
import { type TacticalFilters } from "@/components/tactical/types";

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
    // Stale-response guard: a slower earlier response must not land after the current filter's (2026-12-18)
    let cancelled = false;
    fetch(withBase(`/api/dashboard/output-line?${params}`))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled) setRows(d?.lines ?? []); })
      .catch(() => { if (!cancelled) setRows([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [filters.plant, filters.startDate, filters.endDate, filters.period, dimsKey(filters.out), metric, pick]);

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
