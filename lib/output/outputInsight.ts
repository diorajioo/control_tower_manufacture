// Fact lines for the Output page AI summary.
// Every number in the returned strings comes from the passed data — the endpoint validates this.

import type { OutputStats } from "@/components/output/useOutputStats";

export function outputInsightLines(fg: OutputStats | null, bulk: OutputStats | null): string[] {
  const lines: string[] = [];

  if (fg) {
    lines.push(`Released FG: ${fg.total.toLocaleString()} pcs`);
    if (fg.trend != null) lines.push(`FG vs prior period: ${fg.trend > 0 ? "+" : ""}${fg.trend.toFixed(1)}%`);
    if (fg.prevTotal) lines.push(`FG prior period: ${fg.prevTotal.toLocaleString()} pcs`);
    if (fg.poCount)   lines.push(`FG PO count: ${fg.poCount}`);
    if (fg.byPlant?.length) {
      const sorted = [...fg.byPlant].sort((a, b) => b.qty - a.qty);
      const totalQty = sorted.reduce((s, p) => s + p.qty, 0);
      lines.push(`Top FG plant: ${sorted[0].name}, ${sorted[0].qty.toLocaleString()} pcs (${totalQty > 0 ? ((sorted[0].qty / totalQty) * 100).toFixed(0) : 0}%)`);
      if (sorted[1]) lines.push(`2nd FG plant: ${sorted[1].name}, ${sorted[1].qty.toLocaleString()} pcs (${totalQty > 0 ? ((sorted[1].qty / totalQty) * 100).toFixed(0) : 0}%)`);
    }
  }

  if (bulk) {
    lines.push(`Bulk output: ${bulk.total.toLocaleString()} kg`);
    if (bulk.trend != null) lines.push(`Bulk vs prior period: ${bulk.trend > 0 ? "+" : ""}${bulk.trend.toFixed(1)}%`);
    if (bulk.prevTotal) lines.push(`Bulk prior period: ${bulk.prevTotal.toLocaleString()} kg`);
    if (bulk.byPlant?.length) {
      const sorted = [...bulk.byPlant].sort((a, b) => b.qty - a.qty);
      const totalQty = sorted.reduce((s, p) => s + p.qty, 0);
      lines.push(`Top bulk plant: ${sorted[0].name}, ${sorted[0].qty.toLocaleString()} kg (${totalQty > 0 ? ((sorted[0].qty / totalQty) * 100).toFixed(0) : 0}%)`);
    }
  }

  return lines;
}
