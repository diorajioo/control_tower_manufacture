"use client";

import { RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { withBase } from "@/lib/basePath";
import { refetchStyle } from "@/components/ui/Loading";

const TTL_MS = 5 * 60 * 60 * 1000; // 5 hours — same as the Strategic AI Summary

function cacheKeys(pageId: string) {
  return {
    text: `ai_page_${pageId}_text_v1`,
    time: `ai_page_${pageId}_time_v1`,
    key:  `ai_page_${pageId}_key_v1`,
  };
}

export interface PageAISummaryProps {
  /** Identifier used for cache key namespacing: "leadtime" | "output" */
  pageId: string;
  /** Pre-computed fact strings from the page data. Component re-fetches when this changes. */
  lines: string[];
  /** Stable string from the page's current header filters — drives cache invalidation. */
  filterKey: string;
  /** True once the page's data has loaded (triggers the first fetch). */
  ready: boolean;
  /** True while page data is refetching — dims the text. */
  dataLoading?: boolean;
}

export function PageAISummary({ pageId, lines, filterKey, ready, dataLoading = false }: PageAISummaryProps) {
  const KEYS = cacheKeys(pageId);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const isFetching = useRef(false);

  // Restore cached summary on mount (client-only to avoid hydration mismatch)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const cached = localStorage.getItem(KEYS.text) ?? "";
    if (cached && localStorage.getItem(KEYS.key) === filterKey) setText(cached);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchSummary = async (force = false) => {
    if (!ready || lines.length === 0 || isFetching.current) return;

    if (!force) {
      const cachedTime = Number(localStorage.getItem(KEYS.time) ?? 0);
      const cachedText = localStorage.getItem(KEYS.text) ?? "";
      const sameKey    = localStorage.getItem(KEYS.key) === filterKey;
      if (cachedText && sameKey && Date.now() - cachedTime < TTL_MS) return;
    }

    isFetching.current = true;
    setLoading(true);
    setError(false);

    try {
      const res  = await fetch(withBase("/api/dashboard/page-summary"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ page: pageId, lines }),
      });
      const data = await res.json() as { text: string | null };
      if (data.text) {
        setText(data.text);
        localStorage.setItem(KEYS.text, data.text);
        localStorage.setItem(KEYS.time, String(Date.now()));
        localStorage.setItem(KEYS.key,  filterKey);
      } else {
        setError(true);
      }
    } catch {
      setError(true);
    } finally {
      setLoading(false);
      isFetching.current = false;
    }
  };

  // Auto-fetch when data becomes ready or filterKey changes; cache check prevents redundant calls
  useEffect(() => {
    if (ready && lines.length > 0) fetchSummary();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, filterKey]);

  const cachedTime = typeof window !== "undefined" ? Number(localStorage.getItem(KEYS.time) ?? 0) : 0;
  const ageHours   = cachedTime ? Math.floor((Date.now() - cachedTime) / (60 * 60 * 1000)) : null;
  const ageLabel   = ageHours === 0 ? "just now"
    : ageHours === 1 ? "1 hour ago"
    : ageHours != null ? `${ageHours} hours ago`
    : null;

  return (
    <div className="bg-[#1E4076] rounded-lg border border-[#1E4076] px-4 py-3">
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-[10.5px] font-bold uppercase tracking-[0.08em] text-white/70">
          AI Summary
        </span>

        <div className="flex-1 min-w-0">
          {((loading || dataLoading) && !text) && (
            <div className="flex gap-1.5 items-center">
              <div className="h-2 bg-white/20 rounded-full w-48 animate-pulse" />
              <div className="h-2 bg-white/20 rounded-full w-32 animate-pulse" />
            </div>
          )}
          {text && (
            <p className="text-[13px] text-white leading-relaxed" style={refetchStyle(dataLoading)}>
              {text}
              {loading && (
                <span className="inline-block w-0.5 h-3 bg-white ml-0.5 animate-pulse align-middle" />
              )}
            </p>
          )}
          {error && !text && (
            <span className="text-[11px] text-white/60">Failed to load AI summary</span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {ageLabel && !loading && !dataLoading && !error && (
            <span className="text-[10px] text-white/60">{ageLabel}</span>
          )}
          <button
            onClick={() => fetchSummary(true)}
            disabled={loading}
            className="flex items-center gap-1 text-[10px] text-white/85 hover:text-white transition-colors px-1.5 py-0.5 rounded hover:bg-white/15 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
          >
            <RefreshCw size={10} className={loading ? "animate-spin" : ""} />
            {loading ? "..." : "Refresh"}
          </button>
        </div>
      </div>
    </div>
  );
}
