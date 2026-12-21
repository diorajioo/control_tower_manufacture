// Fact lines for the Lead Time page AI summary.
// Every number in the returned strings comes from the passed data — the endpoint validates this.

import { LEAD_TIME_TARGET_DAYS } from "@/lib/lead-time/leadTimeDefinition";
import { PROCESS_GROUPS } from "@/lib/lead-time/leadTimeStages";

interface ActivityRow { stage: string; gross: number; nett: number }
interface LtStats {
  avg: number | null; prevAvg: number | null; poCount: number;
  onTimeCount?: number; atRiskCount?: number; lateCount?: number;
}

export interface LtInsightData {
  targetDays: number;
  gross: LtStats;
  nett: LtStats;
  composition: { va: number; nnva: number; unva: number; wip: number };
  activities: ActivityRow[];
}

export function ltInsightLines(a: LtInsightData): string[] {
  const tgt = a.targetDays ?? LEAD_TIME_TARGET_DAYS;
  const g = a.gross;
  const lines: string[] = [];

  if (g.avg != null) lines.push(`Gross lead time: ${g.avg.toFixed(2)} days (target: ${tgt} days)`);
  if (g.prevAvg != null && g.avg != null) {
    const delta = g.avg - g.prevAvg;
    lines.push(`Gross LT prior period: ${g.prevAvg.toFixed(2)} days (change: ${delta > 0 ? "+" : ""}${delta.toFixed(2)} days)`);
  }
  if (a.nett.avg != null) lines.push(`Nett lead time: ${a.nett.avg.toFixed(2)} days`);
  if (g.poCount > 0) {
    const on   = g.onTimeCount  ?? 0;
    const late = g.lateCount    ?? 0;
    const pct  = ((on / g.poCount) * 100).toFixed(0);
    lines.push(`POs: ${g.poCount} total — ${on} on-time (${pct}%), ${late} late`);
  }

  // Stage breakdown by PROCESS_GROUPS
  const groups = PROCESS_GROUPS.map((grp) => ({
    label: grp.label,
    days:  a.activities
      .filter((x) => (grp.stages as readonly string[]).includes(x.stage))
      .reduce((s, x) => s + Math.max(0, x.gross), 0),
  })).filter((g) => g.days > 0);
  const total = groups.reduce((s, g) => s + g.days, 0);
  if (total > 0) {
    [...groups].sort((a, b) => b.days - a.days).slice(0, 3).forEach((g) => {
      lines.push(`Stage "${g.label}": ${g.days.toFixed(1)} days (${((g.days / total) * 100).toFixed(0)}% of gross)`);
    });
  }

  // Composition
  const { va, nnva, unva } = a.composition;
  const compTotal = va + nnva + unva;
  if (compTotal > 0) {
    lines.push(`Value-added: ${((va / compTotal) * 100).toFixed(0)}%, non-VA: ${((nnva / compTotal) * 100).toFixed(0)}%, waste: ${((unva / compTotal) * 100).toFixed(0)}%`);
  }

  return lines;
}
