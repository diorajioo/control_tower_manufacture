"use client";

import { useMemo, useState, type ReactNode } from "react";

// Sortable table for the Yield page (order list, top materials, brands). Same look as the Output PO table:
// navy sticky header, zebra rows. Clickable rows = cross-filter; the picked row is tinted, the others stay.

export interface YieldCol<T> {
  key: string;
  label: string;
  right?: boolean;
  /** Sort value */
  value: (r: T) => number | string | null;
  render?: (r: T) => ReactNode;
  maxWidth?: number;
}

export type YieldSort = { key: string; dir: "asc" | "desc" };

export function YieldTable<T>({ rows, cols, rowKey, defaultSort, onRowClick, pickedKey, maxHeight = 340, loading, emptyText = "No orders for the selected filters", sort: sortIn, onSort }: {
  rows: T[];
  cols: YieldCol<T>[];
  rowKey: (r: T) => string;
  defaultSort: YieldSort;
  onRowClick?: (r: T) => void;
  pickedKey?: string | null;
  maxHeight?: number;
  loading?: boolean;
  emptyText?: string;
  /** Server-side sort: the rows arrive sorted; a header click calls onSort instead of sorting locally */
  sort?: YieldSort;
  onSort?: (s: YieldSort) => void;
}) {
  const [sortLocal, setSortLocal] = useState(defaultSort);
  const sort = sortIn ?? sortLocal;
  const setSort = onSort ?? setSortLocal;
  const sorted = useMemo(() => {
    if (onSort) return rows;
    const col = cols.find((c) => c.key === sort.key);
    if (!col) return rows;
    return [...rows].sort((a, b) => {
      const av = col.value(a), bv = col.value(b);
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
      return sort.dir === "asc" ? cmp : -cmp;
    });
  }, [rows, cols, sort, onSort]);

  if (loading && rows.length === 0) return <div style={{ height: 240 }} className="bg-[#f9fafb] animate-pulse rounded" />;
  if (rows.length === 0) {
    return <div className="flex items-center justify-center text-[11px] text-[#98a2b3]" style={{ height: 160 }}>{emptyText}</div>;
  }

  return (
    <div className="rounded overflow-auto" style={{ maxHeight, opacity: loading ? 0.45 : 1, transition: "opacity 0.18s ease" }}>
      <table className="w-full border-collapse text-[11px]" style={{ fontFamily: "Lato, sans-serif" }}>
        <thead className="sticky top-0 z-[1]">
          <tr>
            {cols.map((c) => {
              const on = sort.key === c.key;
              return (
                <th
                  key={c.key}
                  aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
                  className="bg-[#1E4076] text-white font-bold text-[10.5px] whitespace-nowrap p-0"
                  style={{ textAlign: c.right ? "right" : "left" }}
                >
                  <button
                    type="button"
                    onClick={() => setSort(on ? { key: c.key, dir: sort.dir === "asc" ? "desc" : "asc" } : { key: c.key, dir: "desc" })}
                    className="w-full px-2.5 py-[7px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                    style={{ textAlign: c.right ? "right" : "left" }}
                  >
                    {c.label} <span style={{ opacity: on ? 1 : 0.4 }}>{on ? (sort.dir === "asc" ? "↑" : "↓") : "↕"}</span>
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => {
            const k = rowKey(r);
            const picked = pickedKey === k;
            return (
              <tr
                key={`${k}-${i}`}
                onClick={onRowClick ? () => onRowClick(r) : undefined}
                onKeyDown={onRowClick ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onRowClick(r); } } : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                aria-selected={onRowClick ? picked : undefined}
                className={`border-b border-[#f0f1f3] ${onRowClick ? "cursor-pointer hover:bg-[#EEF4FB] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#1E4076]" : ""}`}
                style={{ background: picked ? "#EEF4FB" : i % 2 === 0 ? "white" : "#fafafa" }}
              >
                {cols.map((c) => (
                  <td
                    key={c.key}
                    className="px-2.5 py-1.5 text-[#344054] whitespace-nowrap overflow-hidden text-ellipsis"
                    style={{ textAlign: c.right ? "right" : "left", fontVariantNumeric: c.right ? "tabular-nums" : undefined, maxWidth: c.maxWidth }}
                  >
                    {c.render ? c.render(r) : String(c.value(r) ?? "—")}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
