"use client";

import { withBase } from "@/lib/basePath";
import { prodToday, prodYearStart } from "@/lib/kpi/productionDay";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutGrid, Bell, Timer, Package, User, ShieldCheck, Zap, Gauge, Route,
  FileText, Sparkles, Settings, UserCog, GraduationCap, LogOut, type LucideIcon,
} from "lucide-react";
import { signOut } from "next-auth/react";
import { trackUserLoggedOut } from "@/lib/analytics/events";
import { cn } from "@/lib/ui/utils";
import { SidebarBrand } from "@/components/layout/SidebarToggle";
import { computeAlerts } from "@/lib/kpi/alerts";
import { useT } from "@/lib/ui/i18n";

// Sidebar labels — Indonesian overrides for the few words that should localize.
// KPI names ("Lead Time", "OEE", "Output", "Productivity", "Yield") are intentionally not translated.
const SIDEBAR_LABEL_ID: Record<string, string> = {
  "Overview":            "Overview",
  "Alert Center":        "Pusat Notifikasi",
  "Root Cause Analysis": "Analisis Akar Masalah",
  "Reports":             "Laporan",
  "AI Fusion":           "AI Fusion",
  "Settings":            "Pengaturan",
  "User Management":     "Manajemen Pengguna",
  "Guide":               "Panduan",
};

const INACTIVITY_MS = 15 * 60 * 1000;

type NavItem = {
  icon: LucideIcon;
  label: string;
  /** No href = page not built yet → looks and hovers like a link, but clicking does nothing */
  href?: string;
  badge?: "alerts" | "beta";
  accent?: boolean;
};

// Groups are separated by a divider. Items without href have no page yet.
const NAV_GROUPS: NavItem[][] = [
  [
    { icon: LayoutGrid, label: "Overview",     href: "/dashboard" },
    { icon: Bell,       label: "Alert Center", badge: "alerts" },
  ],
  [
    { icon: Timer,       label: "Lead Time",           href: "/lead-time" },
    { icon: Package,     label: "Output",     href: "/output" },
    { icon: User,        label: "Productivity" },
    { icon: ShieldCheck, label: "Yield",      href: "/yield" },
    { icon: Zap,         label: "Energy" },
    { icon: Gauge,       label: "OEE" },
    { icon: Route,       label: "Root Cause Analysis" },
  ],
  [
    { icon: FileText, label: "Reports" },
    { icon: Sparkles, label: "AI Fusion", badge: "beta", accent: true },
  ],
];

const FOOTER_ITEMS: NavItem[] = [
  { icon: Settings,      label: "Settings",        href: "/dashboard/settings" },
  { icon: UserCog,       label: "User Management" },
  { icon: GraduationCap, label: "Guide" },
];

/** Active alert count for the user's current filters — same source as the Overview alerts. */
function useAlertCount() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let f = {
      plant:     "All Plant",
      startDate: prodYearStart(),
      endDate:   prodToday(),
      period:    "YTD",
    };
    try {
      const stored = localStorage.getItem("ct-filters");
      if (stored) f = { ...f, ...JSON.parse(stored) };
    } catch { /* ignore */ }
    const params = new URLSearchParams({ plant: f.plant, startDate: f.startDate, endDate: f.endDate, period: f.period });
    fetch(withBase(`/api/dashboard/kpi?${params}`))
      .then((r) => r.json())
      .then((k) => {
        if (!k?.leadTime) return;
        setCount(computeAlerts({
          leadTime:       { value: k.leadTime?.grossDays ?? 0, trend: k.leadTime?.grossTrend ?? null },
          yield:          { bulkLossPct: k.yield?.bulkLossPct ?? 0, packLossPct: k.yield?.packLossPct ?? 0, bulkLossTrend: k.yield?.bulkLossTrend ?? null, packLossTrend: k.yield?.packLossTrend ?? null },
          rightFirstTime: { value: k.rightFirstTime?.value ?? 100, trend: k.rightFirstTime?.trend ?? null },
          oee:            { value: k.oee?.value ?? 100, trend: k.oee?.trend ?? null },
        }).length);
      })
      .catch(() => { /* no badge */ });
  }, []);
  return count;
}

function NavRow({ item, pathname, alertCount }: { item: NavItem; pathname: string | null; alertCount: number }) {
  const { icon: Icon, label: rawLabel, href, badge, accent } = item;
  const { lang, t } = useT();
  const label = lang === "id" ? (SIDEBAR_LABEL_ID[rawLabel] ?? rawLabel) : rawLabel;
  const active = href === "/dashboard"
    ? pathname === "/dashboard"
    : !!href && (pathname === href || (pathname?.startsWith(href + "/") ?? false));

  const content = (
    <>
      <Icon size={15} strokeWidth={active ? 2 : 1.6} className="shrink-0" />
      <span className={cn("text-[13px] flex-1 leading-none truncate", active ? "font-bold" : "font-normal")}>
        {label}
      </span>
      {badge === "alerts" && alertCount > 0 && (
        <span className="min-w-[18px] h-[18px] px-1 rounded-[5px] border border-[#fbd5d1] bg-[#fef4f3] text-[#d92d20] text-[10px] font-bold leading-none flex items-center justify-center tabular-nums">
          {alertCount}
        </span>
      )}
      {badge === "beta" && (
        <span className="px-1.5 py-[3px] rounded-[5px] bg-[#f1ecfd] text-[#6d3fd6] text-[9px] font-bold tracking-[0.08em] leading-none">
          BETA
        </span>
      )}
    </>
  );

  const base = "flex items-center gap-2.5 px-2.5 py-2 rounded-lg w-full";

  if (!href) {
    return (
      <div
        title={t("empty_coming_soon")}
        aria-disabled="true"
        className={cn(
          base, "cursor-default select-none transition-colors duration-150",
          accent ? "text-[#6d3fd6] hover:bg-[#f7f4fe]" : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
        )}
      >
        {content}
      </div>
    );
  }

  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        base, "transition-colors duration-150",
        active ? "bg-[#E9EFF8] text-[#16305C]" : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
      )}
    >
      {content}
    </Link>
  );
}

export function Sidebar() {
  const { t } = useT();
  const pathname = usePathname();
  const alertCount = useAlertCount();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const reset = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(async () => {
        await trackUserLoggedOut();
        signOut({ callbackUrl: withBase("/login") });
      }, INACTIVITY_MS);
    };
    const events = ["mousemove", "mousedown", "keydown", "touchstart", "scroll"] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, []);

  return (
    // .ct-sidebar width animates to 0 while html[data-sidebar="collapsed"] (stays mounted, so the idle timer keeps running).
    // Inner column keeps 224px, so the menu slides out instead of reflowing.
    <aside className="ct-sidebar h-screen bg-white flex flex-col shrink-0 overflow-hidden">
      <div className="w-56 h-full flex flex-col">
      {/* Logo */}
      {/* Same height and color as the Header top bar, so logo + top bar read as one Paragon Blue strip.
          The sidebar's right border starts below it (on nav + footer) so no line cuts through the strip. */}
      {/* Logo block is fixed top-left (SidebarBrand); this navy spacer keeps the column below it */}
      <SidebarBrand />
      <div className="shrink-0 h-[52px] bg-[#1E4076]" />

      <nav className="px-2.5 pt-3 flex flex-col flex-1 overflow-y-auto border-r border-slate-200">
        {NAV_GROUPS.map((group, i) => (
          <div key={i} className="flex flex-col gap-0.5">
            {i > 0 && <div className="h-px bg-slate-100 my-2.5 mx-1" />}
            {group.map((item) => (
              <NavRow key={item.label} item={item} pathname={pathname} alertCount={alertCount} />
            ))}
          </div>
        ))}
      </nav>

      <div className="px-2.5 pb-4 flex flex-col gap-0.5 border-r border-slate-200">
        <div className="h-px bg-slate-100 mb-2 mx-1" />
        {FOOTER_ITEMS.map((item) => (
          <NavRow key={item.label} item={item} pathname={pathname} alertCount={alertCount} />
        ))}
        <button
          onClick={async () => { await trackUserLoggedOut(); signOut({ callbackUrl: withBase("/login") }); }}
          className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors duration-150 w-full text-left"
        >
          <LogOut size={15} strokeWidth={1.6} className="shrink-0" />
          <span className="text-[13px] leading-none">{t("nav_signout")}</span>
        </button>
      </div>
      </div>
    </aside>
  );
}
