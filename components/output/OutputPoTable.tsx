"use client";

import { withBase } from "@/lib/basePath";
import { dimsKey } from "@/lib/output/outputDims";
import { useEffect, useMemo, useState } from "react";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { MultiSelectField } from "@/components/ui/FilterField";
import { type TacticalFilters } from "@/components/tactical/types";
import { outputParams, type OutputPick } from "@/components/output/outputPick";

// ── OutputPoTable ─────────────────────────────────────────────────────────────
// Per-PO output table: sortable columns, plant multi-select filter, follows
// header filters + FG/Bulk toggle. Max 300 rows, newest first.

interface PoRow {
  po: string; skuCode: string; skuName: string; plant: string;
  qty: number; theoQty: number | null; gap: number | null; date: string; line: string;
}

export function OutputPoTable({ filters, metric, pick }: {
  filters: TacticalFilters;
  metric: "fg" | "bulk";
  pick: OutputPick | null;
}) {
  const [rows, setRows]       = useState<PoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [sortCol, setSortCol] = useState<keyof PoRow>("date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [plantSel, setPlantSel] = useState<string[]>([]);
  useEffect(() => { setPlantSel([]); }, [metric]);

  useEffect(() => {
    setLoading(true);
    // PO table follows the global filters and pick, but owns nothing (always passes pick through)
    const params = outputParams(filters, pick, []);
    params.set("metric", metric);
    // Stale-response guard: a slower earlier response must not land after the current filter's (2026-12-18)
    let cancelled = false;
    fetch(withBase(`/api/output/po-list?${params}`))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => !cancelled && setRows(
        (d?.pos ?? []).map((r: { qty: number; theoQty: number | null } & Record<string, unknown>) => ({
          ...r,
          gap: r.theoQty != null ? r.qty - r.theoQty : null,
        } as PoRow)),
      ))
      .catch(() => { if (!cancelled) setRows([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [filters.plant, filters.startDate, filters.endDate, filters.period, dimsKey(filters.out), metric, pick]);

  const plantOptions = useMemo(
    () => [...new Set(rows.map((r) => r.plant))].filter(Boolean).sort().map((p) => ({ value: p, label: p })),
    [rows],
  );

  const sorted = useMemo(() => {
    const shown = plantSel.length ? rows.filter((r) => plantSel.includes(r.plant)) : rows;
    return [...shown].sort((a, b) => {
      const av = a[sortCol], bv = b[sortCol];
      const na = Number(av), nb = Number(bv);
      const isNum = av != null && bv != null && !isNaN(na) && !isNaN(nb);
      if (isNum) return sortDir === "asc" ? na - nb : nb - na;
      return sortDir === "asc"
        ? String(av ?? "").localeCompare(String(bv ?? ""))
        : String(bv ?? "").localeCompare(String(av ?? ""));
    });
  }, [rows, plantSel, sortCol, sortDir]);

  const toggleSort = (col: keyof PoRow) => {
    if (col === sortCol) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortCol(col); setSortDir("desc"); }
  };

  const TH = ({ col, label, right }: { col: keyof PoRow; label: string; right?: boolean }) => (
    <th
      onClick={() => toggleSort(col)}
      style={{
        padding: "7px 10px", fontSize: 10.5, fontWeight: 700, color: "white",
        textAlign: right ? "right" : "left", cursor: "pointer",
        background: "#1E4076", whiteSpace: "nowrap", userSelect: "none",
      }}
    >
      {label}{" "}
      <span style={{ opacity: sortCol === col ? 1 : 0.4 }}>
        {sortCol === col ? (sortDir === "asc" ? "↑" : "↓") : "↕"}
      </span>
    </th>
  );

  const unit = metric === "bulk" ? "kg" : "pcs";

  return (
    // No overflow-hidden on the card: the Plant dropdown must not be clipped (CLAUDE.md → Tooltips)
    <div className="rounded-lg border border-[#EBEBEB] bg-white" style={{ fontFamily: "Lato, sans-serif" }}>
      <div style={{ padding: "8px 13px", display: "flex", alignItems: "center", gap: 8 }}>
        <p style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "#64748b", flex: 1 }}>
          {metric === "bulk" ? "Output by PO (Bulk)" : "Output by PO (FG)"}
        </p>
        <div className="[&_[role=listbox]]:left-auto [&_[role=listbox]]:right-0">
          <MultiSelectField
            label="Plant" value={plantSel} options={plantOptions} onChange={setPlantSel}
            allLabel="All plants" width={130} loading={loading} hideLabel
          />
        </div>
        <InfoTooltip
          text={`Individual process orders with ${unit} output in the selected period. Max 300 rows, newest first.`}
          size={13} width={260}
        />
      </div>

      {loading ? (
        <div style={{ height: 300, background: "#f9fafb" }} className="animate-pulse rounded-b-lg" />
      ) : rows.length === 0 ? (
        <div style={{ height: 200, display: "flex", alignItems: "center", justifyContent: "center", color: "#98a2b3", fontSize: 11 }}>
          No process orders in the selected period
        </div>
      ) : sorted.length === 0 ? (
        <div style={{ height: 200, display: "flex", alignItems: "center", justifyContent: "center", color: "#98a2b3", fontSize: 11 }}>
          No process orders for the selected plants
        </div>
      ) : (
        <div className="rounded-b-lg" style={{ overflowX: "auto", overflowY: "auto", maxHeight: 320 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead style={{ position: "sticky", top: 0, zIndex: 1 }}>
              <tr>
                <TH col="po"      label="Process Order" />
                <TH col="skuName" label="SKU" />
                <TH col="plant"   label="Plant" />
                <TH col="qty"     label={metric === "bulk" ? "Realized (kg)" : "Released (pcs)"} right />
                {metric === "bulk" && <TH col="theoQty" label="Theoretical (kg)" right />}
                {metric === "bulk" && <TH col="gap"     label="Gap (kg)" right />}
                <TH col="date"    label="Date" />
                <TH col="line"    label="Line" />
              </tr>
            </thead>
            <tbody>
              {sorted.map((row, i) => (
                <tr key={`${row.po}-${i}`} style={{ background: i % 2 === 0 ? "white" : "#fafafa", borderBottom: "1px solid #f0f1f3" }}>
                  <td style={{ padding: "6px 10px", fontWeight: 700, color: "#1E4076", whiteSpace: "nowrap" }}>{row.po}</td>
                  <td style={{ padding: "6px 10px", color: "#344054", maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                      title={`${row.skuCode} · ${row.skuName}`}>
                    {row.skuName || row.skuCode}
                  </td>
                  <td style={{ padding: "6px 10px", color: "#344054" }}>{row.plant}</td>
                  <td style={{ padding: "6px 10px", textAlign: "right", color: "#344054", fontVariantNumeric: "tabular-nums" }}>
                    {Math.round(row.qty).toLocaleString("en-US")}
                  </td>
                  {metric === "bulk" && (
                    <td style={{ padding: "6px 10px", textAlign: "right", color: row.theoQty == null ? "#98a2b3" : "#344054", fontVariantNumeric: "tabular-nums" }}>
                      {row.theoQty == null ? "—" : Math.round(row.theoQty).toLocaleString("en-US")}
                    </td>
                  )}
                  {metric === "bulk" && (
                    <td style={{ padding: "6px 10px", textAlign: "right", fontVariantNumeric: "tabular-nums",
                      color: row.gap == null ? "#98a2b3" : row.gap < 0 ? "#d92d20" : "#344054" }}>
                      {row.gap == null ? "—"
                        : row.gap >= 0 ? `+${Math.round(row.gap).toLocaleString("en-US")}`
                        : `−${Math.round(Math.abs(row.gap)).toLocaleString("en-US")}`}
                    </td>
                  )}
                  <td style={{ padding: "6px 10px", color: "#344054", whiteSpace: "nowrap" }}>{row.date}</td>
                  <td style={{ padding: "6px 10px", color: "#667085", whiteSpace: "nowrap" }}>{row.line}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
