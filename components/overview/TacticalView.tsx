"use client";

import { useRef, useState, useEffect, useCallback } from "react";
import { cn } from "@/lib/ui/utils";
import { LeadTimeSection } from "@/components/lead-time/LeadTimeSection";
import { OEESection } from "@/components/oee/OEESection";
import { OutputSection } from "@/components/output/OutputSection";
import { ProductivitySection } from "@/components/productivity/ProductivitySection";
import { SectionHeading } from "@/components/tactical/TacticalCards";
import { type TacticalViewProps } from "@/components/tactical/types";
import { YieldSection } from "@/components/yield/YieldSection";

// ── Tabs ──────────────────────────────────────────────────────────────────────

const TABS = [
  { id: "leadtime",     label: "Lead Time"   },
  { id: "output",       label: "Output"       },
  { id: "productivity", label: "Productivity" },
  { id: "yield",        label: "Yield"        },
  { id: "oee",          label: "OEE"          },
  { id: "energy",       label: "Energy",   locked: true },
] as const;
type TabId = typeof TABS[number]["id"];

// ── Main TacticalView ─────────────────────────────────────────────────────────

export function TacticalView(props: TacticalViewProps) {
  const { kpi, loading, plantLT, stageStd, stageLoading, ltBasis } = props;
  const [activeTab, setActiveTab] = useState<TabId>("leadtime");

  const sectionRefs = useRef<Record<TabId, HTMLElement | null>>({
    leadtime: null, productivity: null, output: null,
    oee: null, energy: null, yield: null,
  });

  useEffect(() => {
    const observers: IntersectionObserver[] = [];
    const entries = new Map<TabId, boolean>();

    TABS.forEach(({ id }) => {
      const el = sectionRefs.current[id];
      if (!el) return;
      const obs = new IntersectionObserver(
        ([entry]) => {
          entries.set(id, entry.isIntersecting);
          const first = TABS.find(({ id: tid }) => entries.get(tid));
          if (first) setActiveTab(first.id);
        },
        { threshold: 0.15, rootMargin: "-64px 0px 0px 0px" }
      );
      obs.observe(el);
      observers.push(obs);
    });
    return () => observers.forEach((o) => o.disconnect());
  }, []);

  const scrollTo = useCallback((id: TabId) => {
    const el = sectionRefs.current[id];
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    setActiveTab(id);
  }, []);

  const setRef = useCallback((id: TabId) => (el: HTMLElement | null) => {
    sectionRefs.current[id] = el;
  }, []);

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* ── Sticky tab bar — minimal: text tabs on the page background, navy underline on the active one ── */}
      <div className="sticky top-0 z-20 bg-[#F7F8FA] border-b border-slate-200 shrink-0">
        <div className="flex items-center gap-5 overflow-x-auto">
          {TABS.map((tab) => { const locked = "locked" in tab && tab.locked; return (
            <button
              key={tab.id}
              onClick={() => { if (!locked) scrollTo(tab.id); }}
              disabled={!!locked}
              aria-current={!locked && activeTab === tab.id ? "true" : undefined}
              title={locked ? "Coming soon — data not connected yet" : undefined}
              className={cn(
                "relative flex items-center gap-1.5 py-2 text-[12px] whitespace-nowrap transition-colors shrink-0 focus:outline-none focus-visible:text-[#1E4076]",
                locked
                  ? "text-slate-300 cursor-not-allowed"
                  : activeTab === tab.id
                    ? "text-slate-900 font-semibold"
                    : "text-slate-500 hover:text-slate-800"
              )}
            >
              {tab.label}
              {locked && (
                <span className="text-[8.5px] font-bold uppercase tracking-[0.1em] text-slate-300">Soon</span>
              )}
              {!locked && activeTab === tab.id && (
                <span className="absolute -bottom-px left-0 right-0 h-[2px] bg-[#1E4076] rounded-full" />
              )}
            </button>
          );})}
        </div>
      </div>

      {/* ── Scrollable content ── */}
      <div className="flex-1 overflow-y-auto">
        {/* No side padding: <main> already has px-5, so tabs, section titles and the filter fields line up (as on Strategic) */}
        <div className="flex flex-col gap-8 py-4">
          <section ref={setRef("leadtime")}>
            <LeadTimeSection {...props} />
          </section>
          <section ref={setRef("output")}>
            <OutputSection kpi={kpi} loading={loading} tacticalFilters={props.tacticalFilters} />
          </section>
          <section ref={setRef("productivity")}>
            <ProductivitySection kpi={kpi} loading={loading} />
          </section>
          <section ref={setRef("yield")}>
            <YieldSection tacticalFilters={props.tacticalFilters} />
          </section>
          <section ref={setRef("oee")}>
            <OEESection kpi={kpi} loading={loading} tacticalFilters={props.tacticalFilters} />
          </section>
          <section ref={setRef("energy")}>
            <div className="flex flex-col gap-4">
              <SectionHeading title="Energy" />
              <div className="rounded-lg border border-[#EBEBEB] bg-gray-50 p-8 flex items-center justify-center">
                <p className="text-[12px] text-gray-300 font-semibold">Energy data coming soon</p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

