"use client";

import { useState, useEffect } from "react";

export interface ApiQueryState<T> {
  data: T | null;
  loading: boolean;
  /** True when the last fetch returned a non-OK response or threw a network error. */
  error: boolean;
}

/**
 * Base fetch hook used by all data hooks in this app.
 * Distinguishes three states: loading · data (including genuinely empty responses) · error.
 * An empty url disables fetching entirely.
 */
export function useApiQuery<T>(url: string): ApiQueryState<T> {
  const [state, setState] = useState<ApiQueryState<T>>({
    data: null,
    loading: !!url,
    error: false,
  });

  useEffect(() => {
    if (!url) {
      setState({ data: null, loading: false, error: false });
      return;
    }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: false }));
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
      .then((d: T) => { if (!cancelled) setState({ data: d, loading: false, error: false }); })
      .catch(() => { if (!cancelled) setState({ data: null, loading: false, error: true }); });
    return () => { cancelled = true; };
  }, [url]);

  return state;
}
