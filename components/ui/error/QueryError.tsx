"use client";

import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/ui/utils";

/**
 * Shown instead of "No data" when a query fails. Tells the user there is an
 * issue without implying the data doesn't exist. Use wherever a component
 * receives `error: true` from its data hook.
 */
export function QueryError({
  message = "Couldn't load this data",
  hint = "Try refreshing the page",
  className,
  compact = false,
}: {
  message?: string;
  hint?: string;
  className?: string;
  /** Compact = fits inside a small card area (less padding, smaller text) */
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-1.5 text-center",
        compact ? "py-3 px-2" : "py-6 px-4",
        className,
      )}
    >
      <AlertTriangle
        size={compact ? 14 : 18}
        className="text-amber-400 shrink-0"
        strokeWidth={2}
      />
      <p
        style={{ fontFamily: "Lato, sans-serif" }}
        className={cn(
          "font-semibold text-slate-600 leading-snug",
          compact ? "text-[10.5px]" : "text-[11.5px]",
        )}
      >
        {message}
      </p>
      <p
        style={{ fontFamily: "Lato, sans-serif" }}
        className={cn(
          "text-slate-400",
          compact ? "text-[9.5px]" : "text-[10.5px]",
        )}
      >
        {hint}
      </p>
    </div>
  );
}
