"use client";

import { Fragment, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { refetchStyle } from "@/components/ui/Loading";
import { RefreshCw } from "lucide-react";
import { withBase } from "@/lib/basePath";
import { setKpiOneLiners } from "@/components/kpi-cards/KpiOneLiner";
import { YieldUnitContext } from "@/components/yield/useYield";
import { yieldFacts, type InsightTab, type YieldInsight } from "@/lib/yield/yieldInsight";
import type { YieldDownstreamBundle, YieldUpstreamBundle } from "@/lib/queries/yield";

// Yield page AI (CT Manufacturing Reference, 2026-12-14): AI Summary above the cards, AI Risks & Recommendations below
// them, one-liners on the loss cards. Facts and the fallback text come from lib/yield/yieldInsight.ts (code);
// /api/yield/insight turns them into text with a number guard. While it loads or when it fails, the code-written text
// shows, so the panels never stay empty.

export function useYieldAI(tab: InsightTab, up: YieldUpstreamBundle | null, dn: YieldDownstreamBundle | null,
  /** The tab's data is refetching → the text on screen still describes the old filters: show it as loading */
  dataLoading = false) {
  // Weight version for Tonnes / Kg, Rupiah version for IDR (amounts = loss value, rates = value rates)
  const basis = useContext(YieldUnitContext) === "idr" ? "idr" : "weight";
  const facts = useMemo(() => yieldFacts(tab, up, dn, basis), [tab, up, dn, basis]);
  const key = facts ? JSON.stringify(facts.lines) : "";
  const [nonce, setNonce] = useState(0);
  // reqKey = facts + refresh nonce of the answer held; loading while it differs from the current request
  const reqKey = `${key}|${nonce}`;
  const [state, setState] = useState<{ reqKey: string; insight: YieldInsight | null }>({ reqKey: "", insight: null });

  // Card one-liners (code-written causes) for the cards of this tab
  useEffect(() => {
    setKpiOneLiners(facts ? Object.fromEntries(Object.entries(facts.cards).filter(([, v]) => v)) : null);
  }, [facts]);
  useEffect(() => () => setKpiOneLiners(null), []);

  useEffect(() => {
    if (!facts) return;
    let cancelled = false;
    fetch(withBase("/api/yield/insight"), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tab, lines: facts.lines, nonce }),
    })
      .then((r) => (r.ok ? r.json() : { insight: null }))
      .then((d: { insight: YieldInsight | null }) => { if (!cancelled) setState({ reqKey, insight: d.insight }); })
      .catch(() => { if (!cancelled) setState({ reqKey, insight: null }); });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, key, nonce]);

  // Keep the AI text of the same facts while a refresh runs; otherwise the code-written fallback
  const ai = state.reqKey.startsWith(`${key}|`) ? state.insight : null;
  const shown = ai ?? facts?.fallback ?? null;
  return { insight: shown, loading: dataLoading || !facts || state.reqKey !== reqKey, refresh: () => setNonce((n) => n + 1) };
}

/** Numbers (with %, t, × or g per piece) in bold, like the Overview AI Summary */
function withBold(text: string): ReactNode {
  const parts = text.split(/(\d[\d,]*(?:\.\d+)?(?:\s?%|\s?t\b|×|\s?g per piece)?)/g);
  return parts.map((s, i) => (i % 2 === 1 ? <strong key={i} className="font-bold underline decoration-white/50 underline-offset-2">{s}</strong> : <Fragment key={i}>{s}</Fragment>));
}

export function YieldAISummary({ text, loading, onRefresh }: { text: string | null; loading: boolean; onRefresh: () => void }) {
  return (
    <div className="bg-[#1E4076] rounded-lg border border-[#1E4076] px-4 py-3" style={{ fontFamily: "Lato, sans-serif" }}>
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-[10.5px] font-bold uppercase tracking-[0.08em] text-white/70">AI Summary</span>
        <div className="flex-1 min-w-0">
          {text ? (
            <p className="text-[13px] text-white leading-relaxed" style={refetchStyle(loading)}>{withBold(text)}</p>
          ) : (
            <div className="flex gap-1.5 items-center">
              <div className="h-2 bg-white/20 rounded-full w-48 animate-pulse" />
              <div className="h-2 bg-white/20 rounded-full w-32 animate-pulse" />
            </div>
          )}
        </div>
        <button
          type="button" onClick={onRefresh} disabled={loading}
          className="flex shrink-0 items-center gap-1 text-[10px] text-white/85 hover:text-white transition-colors px-1.5 py-0.5 rounded hover:bg-white/15 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          <RefreshCw size={10} className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </div>
    </div>
  );
}

export function YieldAIRisks({ insight, loading, onRefresh }: { insight: YieldInsight | null; loading: boolean; onRefresh: () => void }) {
  const label = "text-[10px] font-bold uppercase tracking-[0.1em] text-[#94a3b8] mb-1.5";
  return (
    <div className="bg-white rounded-lg border border-[#EBEBEB] flex flex-col" style={{ fontFamily: "Lato, sans-serif" }}>
      <div className="px-3.5 py-2 border-b border-[#EBEBEB] flex items-center gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[0.08em]"><span className="text-[#1E4076]">AI</span><span className="text-[#94a3b8]"> Risks &amp; Recommendations</span></span>
        <button type="button" onClick={onRefresh} disabled={loading} title="Refresh AI analysis" aria-label="Refresh AI analysis"
          className="ml-auto text-[#1E4076] hover:text-[#16305C] p-0.5 disabled:opacity-50">
          <RefreshCw size={11} className={loading ? "animate-spin" : ""} />
        </button>
      </div>
      <div className="grid grid-cols-2 max-[900px]:grid-cols-1" style={refetchStyle(loading && !!insight)}>
        <div className="px-3 py-2 border-r border-[#EBEBEB] max-[900px]:border-r-0 max-[900px]:border-b">
          <div className={label}>Top Risks</div>
          {insight ? insight.risks.map((r, i) => (
            <div key={i} className={`rounded-md px-2 py-1.5 mb-1.5 last:mb-0 border ${r.level === "warn" ? "bg-[#FFFBE4] border-[#fcd34d]" : "bg-[#F7F8FA] border-[#EBEBEB]"}`}>
              <div className={`text-[10px] font-bold uppercase tracking-[0.08em] mb-0.5 ${r.level === "warn" ? "text-[#b45309]" : "text-[#64748b]"}`}>{r.title}</div>
              <div className="text-[11.5px] text-[#2A3D4A] leading-snug">{r.desc}</div>
            </div>
          )) : <div className="h-24 rounded-md bg-slate-100 animate-pulse" />}
        </div>
        <div className="px-3 py-2">
          <div className={label}>Required Actions</div>
          {insight ? insight.actions.map((a, i) => (
            <div key={i} className="rounded-md px-2.5 py-1.5 mb-1 last:mb-0 bg-[#F0F6FF] border border-[#EEF4FB]">
              <div className="text-[10px] font-bold uppercase tracking-[0.06em] text-[#1E4076] mb-0.5">{String(i + 1).padStart(2, "0")} · {a.title}</div>
              <div className="text-[11.5px] text-[#2A3D4A] leading-snug">{a.desc}</div>
            </div>
          )) : <div className="h-24 rounded-md bg-slate-100 animate-pulse" />}
        </div>
      </div>
    </div>
  );
}
