"use client";

import { withBase } from "@/lib/basePath";
import { Suspense, useState, useEffect, useRef } from "react";
import { signIn, useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import type { Session } from "next-auth";
import {
  User, Monitor, Bell, SlidersHorizontal, Database,
  Plus, X, RotateCcw, Send, Check, Loader2, Mail, MessageSquare,
  Clock, AlertCircle, Lock, Shield,
} from "lucide-react";
import { Sidebar } from "@/components/layout/Sidebar";
import { FloatingChat } from "@/components/chat/FloatingChat";
import { cn } from "@/lib/ui/utils";
import { useI18n, type TranslationKey } from "@/lib/ui/i18n";
import { SegmentedToggle } from "@/components/ui/SegmentedToggle";
import { ToggleSelect } from "@/components/ui/ToggleSelect";
import { ALERT_KPIS } from "@/lib/ai/aiScope";

// ── Types ─────────────────────────────────────────────────────────────────────

type KpiKey = "leadTime" | "bulkLoss" | "packLoss" | "rft" | "oee";

interface RecipientConfig {
  email: string;
  kpis: Record<KpiKey, boolean>;
}

interface NotifSettings {
  enabled: boolean;
  recipients: RecipientConfig[];
  mode: "immediate" | "daily_digest";
  digestTime: string;
}

// Teams: per-recipient plant, alert delivery and summary schedule (server: lib/notifications/store.ts)
type AlertMode = "off" | "instant" | "digest";
type SummaryMode = "off" | "daily" | "weekly";
type SummaryRange = "7D" | "30D" | "YTD";

interface TeamsRecipient {
  email: string;
  plant: string;
  kpis: Partial<Record<KpiKey, boolean>>;
  alerts: { mode: AlertMode; time: string };
  summary: { mode: SummaryMode; time: string; weekday: number; range: SummaryRange };
}

interface TeamsNotifSettings {
  enabled: boolean;
  recipients: TeamsRecipient[];
  // Read-only, from GET /api/settings/teams
  sender?: { email: string; name?: string; connectedAt: number };
  runner?: "daily" | "frequent";
  persistent?: boolean;
  lastRun?: number;
}

interface ThresholdSettings {
  leadTime: { warning: number; critical: number };
  bulkLoss: { absWarning: number; absCritical: number };
  packLoss: { absWarning: number; absCritical: number };
  rft: { warning: number; critical: number };
  oee: { warning: number; critical: number };
}

interface DisplaySettings {
  timezone: "WIB" | "WITA" | "WIT";
  defaultPlant: string;
  defaultDataLevel: "Daily" | "Hourly";
  language: "id" | "en";
}

// ── Defaults ──────────────────────────────────────────────────────────────────

const SHOW_LANGUAGE_PICKER = true;

const KPI_CHIPS: Record<KpiKey, string> = {
  leadTime: "Lead Time",
  bulkLoss: "Bulk Loss",
  packLoss: "Pack Loss",
  rft: "RFT",
  oee: "OEE",
};

const ALL_KPIS_ON: Record<KpiKey, boolean> = {
  leadTime: true, bulkLoss: true, packLoss: true, rft: true, oee: true,
};

const DEFAULT_NOTIF: NotifSettings = {
  enabled: false,
  recipients: [],
  mode: "immediate",
  digestTime: "07:00",
};

const DEFAULT_TEAMS_NOTIF: TeamsNotifSettings = {
  enabled: false,
  recipients: [],
};

const DEFAULT_THRESHOLDS: ThresholdSettings = {
  leadTime: { warning: 5, critical: 15 },
  bulkLoss: { absWarning: 3, absCritical: 5 },
  packLoss: { absWarning: 1, absCritical: 2 },
  rft: { warning: 95, critical: 90 },
  oee: { warning: 65, critical: 55 },
};

const DEFAULT_DISPLAY: DisplaySettings = {
  timezone: "WIB",
  defaultPlant: "All Plant",
  defaultDataLevel: "Daily",
  language: "en",
};

// ── Storage ───────────────────────────────────────────────────────────────────

function loadNotif(): NotifSettings {
  try {
    const raw = localStorage.getItem("ct-notification-settings");
    if (!raw) return DEFAULT_NOTIF;
    const p = JSON.parse(raw) as Partial<NotifSettings & { recipients: (string | RecipientConfig)[]; kpis: Record<KpiKey, boolean> }>;
    // Migrate old string[] recipients → RecipientConfig[]
    const recipients: RecipientConfig[] = (p.recipients ?? []).map((r) =>
      typeof r === "string" ? { email: r, kpis: { ...ALL_KPIS_ON } } : r
    );
    // Strip legacy fields (kpis, recipients) before spreading so TS doesn't complain
    const { kpis: _kpis, recipients: _r, ...rest } = p;
    return { ...DEFAULT_NOTIF, ...rest, recipients };
  } catch { return DEFAULT_NOTIF; }
}

/** Fills defaults for recipients saved before 2026-10-06 ({ email, kpis } or a plain email). Mirrors normalizeRecipient() on the server. */
function normalizeTeamsRecipient(r: string | Partial<TeamsRecipient> & { email: string }): TeamsRecipient {
  const o = typeof r === "string" ? { email: r } : r;
  return {
    email:   o.email,
    plant:   o.plant ?? "All Plant",
    kpis:    o.kpis ?? { ...ALL_KPIS_ON },
    alerts:  { mode: o.alerts?.mode ?? "instant", time: o.alerts?.time ?? "07:00" },
    summary: { mode: o.summary?.mode ?? "off", time: o.summary?.time ?? "07:00", weekday: o.summary?.weekday ?? 1, range: o.summary?.range ?? "30D" },
  };
}

function loadTeamsNotif(): TeamsNotifSettings {
  try {
    const raw = localStorage.getItem("ct-teams-settings");
    if (!raw) return DEFAULT_TEAMS_NOTIF;
    const p = JSON.parse(raw) as Partial<TeamsNotifSettings>;
    return { ...DEFAULT_TEAMS_NOTIF, enabled: p.enabled ?? false, recipients: (p.recipients ?? []).map(normalizeTeamsRecipient) };
  } catch { return DEFAULT_TEAMS_NOTIF; }
}

function loadThresholds(): ThresholdSettings {
  try {
    const raw = localStorage.getItem("ct-alert-thresholds");
    if (!raw) return DEFAULT_THRESHOLDS;
    const p = JSON.parse(raw) as Partial<ThresholdSettings>;
    return {
      leadTime: { ...DEFAULT_THRESHOLDS.leadTime, ...p.leadTime },
      bulkLoss: { ...DEFAULT_THRESHOLDS.bulkLoss, ...p.bulkLoss },
      packLoss: { ...DEFAULT_THRESHOLDS.packLoss, ...p.packLoss },
      rft: { ...DEFAULT_THRESHOLDS.rft, ...p.rft },
      oee: { ...DEFAULT_THRESHOLDS.oee, ...p.oee },
    };
  } catch { return DEFAULT_THRESHOLDS; }
}

function loadDisplay(): DisplaySettings {
  try {
    const raw = localStorage.getItem("ct-display-settings");
    if (!raw) return DEFAULT_DISPLAY;
    return { ...DEFAULT_DISPLAY, ...JSON.parse(raw) };
  } catch { return DEFAULT_DISPLAY; }
}

// ── Page entry ────────────────────────────────────────────────────────────────

export default function SettingsPage() {
  const { status } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (status === "unauthenticated") router.replace("/login");
  }, [status, router]);

  if (status === "loading") return null;

  return (
    <div className="flex h-screen overflow-hidden bg-[#f8f7ff]">
      <Sidebar />
      <Suspense fallback={null}>
        <SettingsShell />
      </Suspense>
      <FloatingChat />
    </div>
  );
}

// ── Section nav config ────────────────────────────────────────────────────────

const SECTIONS: { id: "profil"|"tampilan"|"notifikasi"|"threshold"|"integrasi"|"admin"; tKey: TranslationKey; icon: React.ElementType; adminOnly: boolean }[] = [
  { id: "profil",      tKey: "settings_profil",      icon: User,              adminOnly: false },
  { id: "tampilan",    tKey: "settings_tampilan",    icon: Monitor,           adminOnly: false },
  { id: "notifikasi",  tKey: "settings_notifikasi",  icon: Bell,              adminOnly: true  },
  { id: "threshold",   tKey: "settings_threshold",   icon: SlidersHorizontal, adminOnly: true  },
  { id: "integrasi",   tKey: "settings_integrasi",   icon: Database,          adminOnly: false },
  { id: "admin",       tKey: "settings_admin",       icon: Shield,            adminOnly: true  },
];

type SectionId = typeof SECTIONS[number]["id"];

// ── Shell ─────────────────────────────────────────────────────────────────────

function SettingsShell() {
  const { data: session } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const active = ((searchParams?.get("s") ?? "") as SectionId) || "profil";
  const { t, setLang } = useI18n();

  const [notif, setNotif] = useState<NotifSettings>(DEFAULT_NOTIF);
  const [teamsNotif, setTeamsNotif] = useState<TeamsNotifSettings>(DEFAULT_TEAMS_NOTIF);
  const [thresholds, setThresholds] = useState<ThresholdSettings>(DEFAULT_THRESHOLDS);
  const [display, setDisplay] = useState<DisplaySettings>(DEFAULT_DISPLAY);
  const [jabatan, setJabatan] = useState("");

  useEffect(() => {
    setNotif(loadNotif());
    setThresholds(loadThresholds());
    setDisplay(loadDisplay());
    setJabatan(localStorage.getItem("ct-user-jabatan") ?? "");

    // Load Teams settings from server so all devices stay in sync
    fetch(withBase("/api/settings/teams"))
      .then((r) => r.ok ? r.json() : null)
      .then((data) => {
        if (data) {
          const loaded = { ...data, recipients: (data.recipients ?? []).map(normalizeTeamsRecipient) };
          setTeamsNotif(loaded);
          localStorage.setItem("ct-teams-settings", JSON.stringify(loaded));
        } else {
          setTeamsNotif(loadTeamsNotif());
        }
      })
      .catch(() => setTeamsNotif(loadTeamsNotif()));
  }, []);

  const isAdmin = !!((session?.user ?? null) as ({ isAdmin?: boolean } & object) | null)?.isAdmin;

  const go = (s: SectionId) =>
    router.push(`/dashboard/settings?s=${s}`, { scroll: false });

  return (
    <div className="ct-topbar-pad flex-1 overflow-y-auto bg-slate-100">
      {/* ct-topbar-pad: room for the fixed logo block while the sidebar is hidden (no Header on this page) */}
      {/* Page header + horizontal tabs */}
      <div className="bg-slate-100 border-b border-slate-200 px-8 pt-7 pb-0">
        <h1 className="text-[20px] font-bold text-slate-900 leading-tight">Settings</h1>
        <p className="text-[12px] text-slate-500 mt-0.5 mb-4">
          Manage preferences, notifications, and alert thresholds for your dashboard.
        </p>
        <div className="flex gap-0.5">
          {SECTIONS
            .filter(({ id }) => id !== "admin" || isAdmin)
            .map(({ id, tKey, icon: Icon, adminOnly }) => {
              const locked = adminOnly && !isAdmin;
              return (
                <button
                  key={id}
                  onClick={() => go(id)}
                  className={cn(
                    "flex items-center gap-1.5 px-4 py-2.5 text-[12.5px] font-medium rounded-t-lg border-b-2 transition-colors",
                    active === id
                      ? "border-[#1e4076] text-[#1e4076] bg-white/70"
                      : "border-transparent text-slate-500 hover:text-slate-700"
                  )}
                >
                  <Icon size={13} />
                  {t(tKey)}
                  {locked && <Lock size={10} className="text-slate-300 shrink-0" />}
                </button>
              );
            })}
        </div>
      </div>

      {/* Content */}
      <div className="max-w-2xl mx-auto px-8 py-8">
          {active === "profil" && (
            <ProfilSection
              session={session}
              jabatan={jabatan}
              setJabatan={setJabatan}
              onSave={() => localStorage.setItem("ct-user-jabatan", jabatan)}
            />
          )}
          {active === "tampilan" && (
            <TampilanSection
              display={display}
              setDisplay={setDisplay}
              onSave={() => localStorage.setItem("ct-display-settings", JSON.stringify(display))}
              onLangChange={setLang}
            />
          )}
          {active === "notifikasi" && (
            isAdmin ? (
              <NotifikasiSection
                notif={notif}
                setNotif={setNotif}
                onSave={() => localStorage.setItem("ct-notification-settings", JSON.stringify(notif))}
                teamsNotif={teamsNotif}
                setTeamsNotif={setTeamsNotif}
              />
            ) : (
              <AdminOnly title="Notifications" />
            )
          )}
          {active === "threshold" && (
            isAdmin ? (
              <ThresholdSection
                thresholds={thresholds}
                setThresholds={setThresholds}
                onSave={() => localStorage.setItem("ct-alert-thresholds", JSON.stringify(thresholds))}
              />
            ) : (
              <AdminOnly title="Alert & Threshold" />
            )
          )}
          {active === "integrasi" && <IntegrasiSection />}
          {active === "admin" && isAdmin && (
            <AdminSection currentEmail={session?.user?.email ?? ""} />
          )}
      </div>
    </div>
  );
}

// ── Shared primitives ─────────────────────────────────────────────────────────

function SectionTitle({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-6">
      <h1 className="font-display text-2xl font-bold text-gray-800">{title}</h1>
      {description && <p className="text-sm text-gray-500 mt-0.5">{description}</p>}
    </div>
  );
}

function Card({
  title,
  children,
  className,
  icon,
  iconBg,
  description,
}: {
  title?: string;
  children: React.ReactNode;
  className?: string;
  icon?: React.ReactNode;
  iconBg?: string;
  description?: string;
}) {
  return (
    <div className={cn("bg-white rounded-xl border border-slate-200", className)}>
      {(title || icon) && (
        <div className={cn("px-5 py-4 border-b border-slate-100", icon && "flex items-center gap-3")}>
          {icon && (
            <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ background: iconBg ?? "#EFF6FF" }}>
              {icon}
            </div>
          )}
          <div>
            {title && <p className="text-[13px] font-semibold text-slate-800">{title}</p>}
            {description && <p className="text-[11px] text-slate-500 mt-0.5">{description}</p>}
          </div>
        </div>
      )}
      <div className="p-5">{children}</div>
    </div>
  );
}

function SaveButton({ onSave }: { onSave: () => void }) {
  const [saved, setSaved] = useState(false);
  const handle = () => {
    onSave();
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };
  return (
    <button
      onClick={handle}
      className={cn(
        "flex items-center gap-2 px-5 py-2 text-sm font-semibold rounded-lg transition-all",
        saved ? "bg-green-500 text-white" : "bg-brand-600 text-white hover:bg-brand-700"
      )}
    >
      {saved ? <><Check size={14} />Saved</> : "Save Changes"}
    </button>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
        "focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2",
        checked ? "bg-brand-600" : "bg-gray-200"
      )}
    >
      <span
        className={cn(
          "inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform",
          checked ? "translate-x-[18px]" : "translate-x-0.5"
        )}
      />
    </button>
  );
}

function NumericInput({
  value,
  onChange,
  unit,
  min,
  max,
}: {
  value: number;
  onChange: (v: number) => void;
  unit?: string;
  min?: number;
  max?: number;
}) {
  return (
    <div className="flex items-center gap-1 shrink-0">
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        onChange={(e) => {
          const n = parseFloat(e.target.value);
          if (!isNaN(n)) onChange(n);
        }}
        className="w-16 text-sm text-center border border-gray-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent"
      />
      {unit && <span className="text-xs text-gray-400">{unit}</span>}
    </div>
  );
}

// ── Profil ────────────────────────────────────────────────────────────────────

function ProfilSection({
  session,
  jabatan,
  setJabatan,
  onSave,
}: {
  session: Session | null;
  jabatan: string;
  setJabatan: (v: string) => void;
  onSave: () => void;
}) {
  const name = session?.user?.name ?? "—";
  const email = session?.user?.email ?? "—";
  const initials = name
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="space-y-5">
      {/* Gradient profile card */}
      <div
        className="rounded-xl border border-blue-200 px-6 py-5 flex items-center gap-4"
        style={{ background: "linear-gradient(135deg, #EFF6FF, #EEF2FF)" }}
      >
        <div
          className="w-14 h-14 rounded-full flex items-center justify-center shrink-0 text-xl font-bold"
          style={{ background: "linear-gradient(135deg, #DBEAFE, #E0E7FF)", color: "#1e4076" }}
        >
          {initials}
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-bold text-slate-900 text-[15px]">{name}</p>
          <p className="text-[12px] text-slate-500 mt-0.5">{email}</p>
        </div>
        {jabatan && (
          <div
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold shrink-0"
            style={{ background: "white", color: "#1e4076", border: "1px solid #BFDBFE" }}
          >
            <Shield size={11} />
            {jabatan}
          </div>
        )}
      </div>

      <Card
        title="Account Information"
        description="Managed by Azure Active Directory"
        icon={
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1e4076" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
            <circle cx="12" cy="7" r="4"/>
          </svg>
        }
        iconBg="#EFF6FF"
      >
        <div className="space-y-4">
          <Field label="Name">
            <ReadOnly value={name} />
          </Field>
          <Field label="Email">
            <ReadOnly value={email} />
          </Field>
          <Field label="Job Title">
            <input
              type="text"
              value={jabatan}
              onChange={(e) => setJabatan(e.target.value)}
              placeholder="e.g. Plant Manager"
              className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-300 focus:border-transparent"
            />
          </Field>
        </div>

        <div className="mt-5 flex items-center gap-1.5 text-xs text-slate-400">
          <AlertCircle size={12} />
          <span>Name and email are managed through Microsoft Azure AD</span>
        </div>
      </Card>

      <div className="flex justify-end">
        <SaveButton onSave={onSave} />
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
        {label}
      </label>
      {children}
    </div>
  );
}

function ReadOnly({ value }: { value: string }) {
  return (
    <p className="text-sm text-gray-700 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
      {value}
    </p>
  );
}

// ── Tampilan ──────────────────────────────────────────────────────────────────

function TampilanSection({
  display,
  setDisplay,
  onSave,
  onLangChange,
}: {
  display: DisplaySettings;
  setDisplay: (d: DisplaySettings) => void;
  onSave: () => void;
  onLangChange?: (lang: "id" | "en") => void;
}) {
  const set = (patch: Partial<DisplaySettings>) => setDisplay({ ...display, ...patch });

  return (
    <div className="space-y-5">
      <SectionTitle title="Display" description="Display preferences and default filters" />

      <div className="flex items-start gap-2.5 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3">
        <AlertCircle size={14} className="text-amber-500 shrink-0 mt-0.5" />
        <p className="text-xs text-amber-700 leading-relaxed">
          These preferences are saved but not yet applied to the dashboard. Full support is planned.
        </p>
      </div>

      <Card title="Timezone">
        <div className="grid grid-cols-3 gap-2">
          {(["WIB", "WITA", "WIT"] as const).map((tz) => (
            <button
              key={tz}
              onClick={() => set({ timezone: tz })}
              className={cn(
                "text-center py-3 rounded-xl border-2 transition-colors",
                display.timezone === tz
                  ? "border-brand-500 bg-brand-50"
                  : "border-gray-200 hover:border-gray-300"
              )}
            >
              <p
                className={cn(
                  "text-sm font-bold",
                  display.timezone === tz ? "text-brand-700" : "text-gray-700"
                )}
              >
                {tz}
              </p>
              <p className="text-xs text-gray-400 mt-0.5">
                {tz === "WIB" ? "UTC+7" : tz === "WITA" ? "UTC+8" : "UTC+9"}
              </p>
            </button>
          ))}
        </div>
      </Card>

      {/* Language picker hidden: UI language is fixed to English (2026-09-26). */}
      {SHOW_LANGUAGE_PICKER && (
      <Card title="Language">
        <div className="grid grid-cols-2 gap-3">
          {([
            { value: "id" as const, label: "Bahasa Indonesia", flag: "🇮🇩", sub: "Indonesia" },
            { value: "en" as const, label: "English",           flag: "🇬🇧", sub: "United Kingdom" },
          ] as const).map(({ value, label, flag, sub }) => (
            <button
              key={value}
              onClick={() => { set({ language: value }); onLangChange?.(value); }}
              className={cn(
                "flex items-center gap-3 p-4 rounded-xl border-2 text-left transition-colors",
                display.language === value
                  ? "border-brand-500 bg-brand-50"
                  : "border-gray-200 hover:border-gray-300"
              )}
            >
              <span className="text-2xl leading-none">{flag}</span>
              <div>
                <p className={cn("text-sm font-semibold", display.language === value ? "text-brand-700" : "text-gray-700")}>
                  {label}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">{sub}</p>
              </div>
            </button>
          ))}
        </div>
      </Card>
      )}

      <Card title="Default Filters">
        <div className="space-y-4">
          <Field label="Default Plant">
            <ToggleSelect<string>
              ariaLabel="Default plant"
              options={["All Plant", "Plant 1", "Plant 2", "Plant 3", "Plant 4", "Plant 5", "Plant 6"].map((p) => ({ key: p, label: p }))}
              value={display.defaultPlant}
              onChange={(v) => set({ defaultPlant: v })}
            />
          </Field>

          <Field label="Default Data View">
            <div className="flex gap-2">
              {(["Daily", "Hourly"] as const).map((level) => (
                <button
                  key={level}
                  onClick={() => set({ defaultDataLevel: level })}
                  className={cn(
                    "flex-1 py-2 rounded-xl border-2 text-sm font-medium transition-colors",
                    display.defaultDataLevel === level
                      ? "border-brand-500 bg-brand-50 text-brand-700"
                      : "border-gray-200 text-gray-600 hover:border-gray-300"
                  )}
                >
                  {level === "Daily" ? "Daily" : "Hourly"}
                </button>
              ))}
            </div>
          </Field>
        </div>
      </Card>

      <div className="flex justify-end">
        <SaveButton onSave={onSave} />
      </div>
    </div>
  );
}

// ── AdminOnly ─────────────────────────────────────────────────────────────────

function AdminOnly({ title }: { title: string }) {
  return (
    <div className="space-y-5">
      <SectionTitle title={title} />
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <div className="w-14 h-14 rounded-full bg-gray-100 flex items-center justify-center mb-4">
          <Lock size={22} className="text-gray-400" />
        </div>
        <p className="text-sm font-semibold text-gray-800 mb-1">Access Restricted</p>
        <p className="text-sm text-gray-400 max-w-xs leading-relaxed">
          Only admins can change these settings. Contact an admin to request access.
        </p>
      </div>
    </div>
  );
}

// ── AdminSection ──────────────────────────────────────────────────────────────
// Dashboard access + admins (lib/auth/access.ts, /api/settings/access). Every change saves at once; a failed save
// puts the last saved state back and says so.

interface AccessEntryView { email: string; addedBy: string; addedAt: number }
interface AccessView {
  mode: "everyone" | "list";
  users: AccessEntryView[];
  admins: AccessEntryView[];
  envAdmins: string[];
  persistent: boolean;
}

const ACCESS_MODES: { key: AccessView["mode"]; label: string }[] = [
  { key: "everyone", label: "Everyone at Paracorp" },
  { key: "list",     label: "Only people on the list" },
];

/** "name", "name@x.com", several separated by comma / space / new line → lower-case emails (bare names get @TEAMS_DOMAIN). */
function parseEmails(text: string): { emails: string[]; invalid: string[] } {
  const emails: string[] = [], invalid: string[] = [];
  for (const raw of text.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean)) {
    const e = raw.includes("@") ? raw : `${raw}@${TEAMS_DOMAIN}`;
    (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? emails : invalid).push(e);
  }
  return { emails, invalid };
}

function AdminSection({ currentEmail }: { currentEmail: string }) {
  const me = currentEmail.toLowerCase();
  const [data, setData] = useState<AccessView | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "saving" | "error">("loading");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    fetch(withBase("/api/settings/access"))
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d: AccessView) => { setData(d); setState("ready"); })
      .catch(() => { setState("error"); setMsg("Could not load the access list. Reload the page to try again."); });
  }, []);

  const save = async (next: Pick<AccessView, "mode" | "users" | "admins">) => {
    if (!data) return;
    const prev = data;
    setData({ ...data, ...next });
    setState("saving"); setMsg("");
    try {
      const r = await fetch(withBase("/api/settings/access"), {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: next.mode, users: next.users.map((u) => u.email), admins: next.admins.map((a) => a.email) }),
      });
      if (!r.ok) {
        const body = await r.json().catch(() => null) as { error?: string } | null;
        throw new Error(
          r.status === 401 ? "Your sign-in has expired. Sign in again, then make your change."
          : r.status === 403 ? "Only dashboard admins can change who has access."
          : r.status === 429 ? "Too many changes in a short time. Wait a minute and try again."
          : body?.error ?? "The change could not be stored right now. Wait a minute and try again.",
        );
      }
      setData(await r.json()); setState("ready");
    } catch (err) {
      setData(prev); setState("error");
      // fetch itself failed (offline, VPN) → TypeError, not one of the messages above
      setMsg(`Not saved. ${err instanceof Error && !(err instanceof TypeError) ? err.message : "Check your internet connection and try again."}`);
    }
  };

  if (state === "loading" || !data) {
    return (
      <div className="space-y-5">
        <SectionTitle title="Admin" description="Who can open this dashboard and who can change its settings" />
        {state === "error"
          ? <p className="text-sm text-red-500">{msg}</p>
          : <div className="h-48 rounded-xl bg-white border border-slate-200 animate-pulse" />}
      </div>
    );
  }

  const entry = (email: string): AccessEntryView => ({ email, addedBy: me, addedAt: Date.now() });
  const addUsers = (emails: string[]) =>
    save({ ...data, users: [...data.users, ...emails.filter((e) => !data.users.some((u) => u.email === e)).map(entry)] });
  const addAdmins = (emails: string[]) =>
    save({ ...data, admins: [...data.admins, ...emails.filter((e) => !data.admins.some((a) => a.email === e) && !data.envAdmins.includes(e)).map(entry)] });
  const noAdmin = data.envAdmins.length === 0 && data.admins.length === 0;

  return (
    <div className="space-y-5">
      <SectionTitle title="Admin" description="Who can open this dashboard and who can change its settings" />

      {!data.persistent && (
        <div className="flex items-start gap-2.5 rounded-xl px-4 py-3 border border-[#F5E3A3] bg-[#FFFBE4]">
          <AlertCircle size={14} className="text-[#342900] shrink-0 mt-0.5" />
          <p className="text-xs text-[#342900] leading-relaxed">
            Changes are not stored on this deployment yet. Connect a Vercel Blob store to the project (adds BLOB_STORE_ID), redeploy, then save again.
          </p>
        </div>
      )}

      <Card title="Dashboard access" description="Everyone signs in with their Microsoft work account">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <SegmentedToggle<AccessView["mode"]> ariaLabel="Who can open the dashboard" options={ACCESS_MODES}
              value={data.mode} onChange={(mode) => save({ ...data, mode })} />
            <SaveState state={state} />
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            {data.mode === "everyone"
              ? "Anyone with a Paracorp Microsoft account can open the dashboard. The list below is kept for when you switch to Only people on the list."
              : "Only admins and the people below can open the dashboard. Anyone else sees “no access” when they sign in, and people you remove are signed out within a minute."}
          </p>
          {data.mode === "list" && data.users.length === 0 && (
            <p className="text-xs text-[#342900] bg-[#FFFBE4] rounded-md px-2.5 py-1.5">Only admins can open the dashboard until you add people.</p>
          )}
          <EmailAdder label="Add people" onAdd={addUsers} />
          {state === "error" && <p className="text-xs text-red-500">{msg}</p>}
          <AccessList
            rows={data.users.map((u) => ({ ...u, removable: true }))}
            empty="No one on the list yet."
            onRemove={(email) => save({ ...data, users: data.users.filter((u) => u.email !== email) })}
          />
        </div>
      </Card>

      <Card title="Admins" description="Admins open every setting, manage Teams notifications and edit this page. They always have access.">
        <div className="space-y-4">
          {noAdmin && (
            <p className="text-xs text-[#342900] bg-[#FFFBE4] rounded-md px-2.5 py-1.5">
              No admin is set, so everyone who signs in is admin. Add one to limit the settings to admins — you stay admin too.
            </p>
          )}
          <EmailAdder label="Add admins" onAdd={addAdmins} />
          <AccessList
            rows={[
              ...data.envAdmins.map((email) => ({ email, addedBy: "", addedAt: 0, removable: false, note: "Server config (ADMIN_EMAILS)" })),
              ...data.admins.map((a) => a.email === me
                ? { ...a, removable: false, note: "You — another admin can remove you" }
                : { ...a, removable: true }),
            ]}
            empty="No admins yet."
            onRemove={(email) => save({ ...data, admins: data.admins.filter((a) => a.email !== email) })}
          />
        </div>
      </Card>
    </div>
  );
}

function SaveState({ state }: { state: "loading" | "ready" | "saving" | "error" }) {
  if (state === "saving") return <span className="flex items-center gap-1 text-xs text-slate-400"><Loader2 size={12} className="animate-spin" />Saving…</span>;
  return null;
}

function EmailAdder({ label, onAdd }: { label: string; onAdd: (emails: string[]) => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const add = () => {
    const { emails, invalid } = parseEmails(text);
    if (invalid.length) { setError(`This doesn't look like an email address: ${invalid.join(", ")}. Use a username or name@${TEAMS_DOMAIN}.`); return; }
    if (!emails.length) return;
    onAdd(emails); setText(""); setError("");
  };
  return (
    <div className="space-y-1.5">
      <div className="flex gap-2">
        <input
          type="text"
          aria-label={label}
          placeholder={`username or name@${TEAMS_DOMAIN} — several: separate with commas`}
          autoCapitalize="none"
          spellCheck={false}
          value={text}
          onChange={(e) => { setText(e.target.value); setError(""); }}
          onKeyDown={(e) => e.key === "Enter" && add()}
          className="flex-1 min-w-0 px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent"
        />
        <button onClick={add}
          className="flex items-center gap-1.5 px-3 py-2 bg-brand-600 text-white text-sm font-medium rounded-lg hover:bg-brand-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2">
          <Plus size={14} />
          Add
        </button>
      </div>
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  );
}

function AccessList({ rows, empty, onRemove }: {
  rows: (AccessEntryView & { removable: boolean; note?: string })[];
  empty: string;
  onRemove: (email: string) => void;
}) {
  const [q, setQ] = useState("");
  const shown = q ? rows.filter((r) => r.email.includes(q.trim().toLowerCase())) : rows;
  if (rows.length === 0) return <p className="text-xs text-slate-400">{empty}</p>;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-semibold text-slate-500">{rows.length} {rows.length === 1 ? "person" : "people"}</span>
        {rows.length > 8 && (
          <input type="search" aria-label="Search the list" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)}
            className="w-48 px-2.5 py-1 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-400" />
        )}
      </div>
      <ul className="divide-y divide-slate-100 border border-slate-100 rounded-lg max-h-80 overflow-y-auto">
        {shown.map((r) => (
          <li key={r.email} className="flex items-center gap-3 px-3 py-2">
            <div className="flex-1 min-w-0">
              <p className="text-sm text-gray-800 truncate">{r.email}</p>
              <p className="text-[11px] text-slate-400 truncate">
                {r.note ?? (r.addedAt ? `Added by ${r.addedBy || "—"} · ${fmtWib(r.addedAt)}` : "")}
              </p>
            </div>
            {r.removable && (
              <button onClick={() => onRemove(r.email)} aria-label={`Remove ${r.email}`} title="Remove"
                className="p-1 rounded text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
                <X size={13} />
              </button>
            )}
          </li>
        ))}
        {shown.length === 0 && <li className="px-3 py-2 text-xs text-slate-400">No match for “{q}”.</li>}
      </ul>
    </div>
  );
}

// ── Notifikasi ────────────────────────────────────────────────────────────────

function NotifikasiSection({
  notif, setNotif, onSave,
  teamsNotif, setTeamsNotif,
}: {
  notif: NotifSettings;
  setNotif: (n: NotifSettings) => void;
  onSave: () => void;
  teamsNotif: TeamsNotifSettings;
  setTeamsNotif: (n: TeamsNotifSettings) => void;
}) {
  const [activeTab, setActiveTab] = useState<"email" | "teams">("email");
  return (
    <div className="space-y-5">
      <SectionTitle title="Notifications" description="Configure how notifications are sent when alerts fire" />
      <div className="flex rounded-lg border border-gray-100 bg-gray-50 p-1 gap-1">
        {(["email", "teams"] as const).map((tab) => {
          const Icon = tab === "email" ? Mail : MessageSquare;
          const label = tab === "email" ? "Email" : "Microsoft Teams";
          return (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={cn(
                "flex-1 flex items-center justify-center gap-1.5 py-2 text-sm font-medium rounded-md transition-colors",
                activeTab === tab
                  ? "bg-white text-gray-800 shadow-sm border border-gray-100"
                  : "text-gray-500 hover:text-gray-700"
              )}
            >
              <Icon size={13} />
              {label}
            </button>
          );
        })}
      </div>
      {activeTab === "email" ? (
        <EmailTab notif={notif} setNotif={setNotif} onSave={onSave} />
      ) : (
        <TeamsTab teamsNotif={teamsNotif} setTeamsNotif={setTeamsNotif} />
      )}
    </div>
  );
}

function EmailTab({
  notif, setNotif, onSave,
}: {
  notif: NotifSettings;
  setNotif: (n: NotifSettings) => void;
  onSave: () => void;
}) {
  const set = (patch: Partial<NotifSettings>) => setNotif({ ...notif, ...patch });

  // Auto-persist the enabled toggle immediately so it survives page refresh
  const setEnabled = (v: boolean) => {
    const updated = { ...notif, enabled: v };
    setNotif(updated);
    localStorage.setItem("ct-notification-settings", JSON.stringify(updated));
  };
  const [emailInput, setEmailInput] = useState("");
  const [emailError, setEmailError] = useState("");
  const [testState, setTestState] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [testMsg, setTestMsg] = useState("");

  const addEmail = () => {
    const t = emailInput.trim().toLowerCase();
    if (!t) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) {
      setEmailError("Invalid email format");
      return;
    }
    if (notif.recipients.some((r) => r.email === t)) {
      setEmailError("Email already added");
      return;
    }
    set({ recipients: [...notif.recipients, { email: t, kpis: { ...ALL_KPIS_ON } }] });
    setEmailInput("");
    setEmailError("");
  };

  const removeRecipient = (email: string) =>
    set({ recipients: notif.recipients.filter((r) => r.email !== email) });

  const toggleKpi = (email: string, kpi: KpiKey) =>
    set({
      recipients: notif.recipients.map((r) =>
        r.email === email ? { ...r, kpis: { ...r.kpis, [kpi]: !r.kpis[kpi] } } : r
      ),
    });

  const handleTest = async () => {
    if (!notif.recipients.length || testState === "loading") return;
    setTestState("loading");
    setTestMsg("");
    try {
      const res = await fetch(withBase("/api/notifications/test"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipients: notif.recipients.map((r) => r.email) }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Failed to send");
      setTestState("success");
      setTestMsg(`Email sent to ${notif.recipients.length} recipient(s)`);
      setTimeout(() => setTestState("idle"), 3500);
    } catch (err) {
      setTestMsg(err instanceof Error ? err.message : "Failed to send");
      setTestState("error");
      setTimeout(() => setTestState("idle"), 6000);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-gray-800">Enable Email Notifications</p>
            <p className="text-xs text-gray-500 mt-0.5">Send an email when an alert fires or a metric needs attention</p>
          </div>
          <Toggle checked={notif.enabled} onChange={setEnabled} />
        </div>
      </Card>

      <div className={cn("space-y-4", !notif.enabled && "opacity-40 pointer-events-none")}>
        <Card title="Email Recipients">
          <div className="space-y-3">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="email"
                  placeholder="name@paracorpgroup.com"
                  value={emailInput}
                  onChange={(e) => { setEmailInput(e.target.value); setEmailError(""); }}
                  onKeyDown={(e) => e.key === "Enter" && addEmail()}
                  className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent"
                />
              </div>
              <button
                onClick={addEmail}
                className="flex items-center gap-1.5 px-3 py-2 bg-brand-600 text-white text-sm font-medium rounded-lg hover:bg-brand-700 transition-colors"
              >
                <Plus size={14} />
                Add
              </button>
            </div>
            {emailError && <p className="text-xs text-red-500">{emailError}</p>}
            {notif.recipients.length > 0 ? (
              <ul className="space-y-2">
                {notif.recipients.map((recipient) => (
                  <li key={recipient.email} className="bg-gray-50 rounded-xl p-3">
                    <div className="flex items-center justify-between mb-2.5">
                      <span className="text-sm font-medium text-gray-700">{recipient.email}</span>
                      <button
                        onClick={() => removeRecipient(recipient.email)}
                        className="text-gray-400 hover:text-red-500 transition-colors"
                        aria-label={`Remove ${recipient.email}`}
                      >
                        <X size={13} />
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(Object.keys(KPI_CHIPS) as KpiKey[]).map((kpi) => (
                        <button
                          key={kpi}
                          onClick={() => toggleKpi(recipient.email, kpi)}
                          className={cn(
                            "text-xs px-2.5 py-1 rounded-full border transition-colors",
                            recipient.kpis[kpi]
                              ? "bg-brand-50 text-brand-700 border-brand-200"
                              : "bg-white text-gray-400 border-gray-200 line-through"
                          )}
                        >
                          {KPI_CHIPS[kpi]}
                        </button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-gray-400 text-center py-1">No recipients yet</p>
            )}
          </div>
        </Card>

        <Card title="Delivery Mode">
          <div className="grid grid-cols-2 gap-3">
            {[
              { value: "immediate" as const, label: "Immediate", desc: "Send as soon as an alert fires" },
              { value: "daily_digest" as const, label: "Daily Digest", desc: "Send once per day" },
            ].map(({ value, label, desc }) => (
              <button
                key={value}
                onClick={() => set({ mode: value })}
                className={cn(
                  "text-left p-4 rounded-xl border-2 transition-colors",
                  notif.mode === value ? "border-brand-500 bg-brand-50" : "border-gray-200 hover:border-gray-300"
                )}
              >
                <p className={cn("text-sm font-semibold", notif.mode === value ? "text-brand-700" : "text-gray-700")}>
                  {label}
                </p>
                <p className="text-xs text-gray-500 mt-1">{desc}</p>
              </button>
            ))}
          </div>
          {notif.mode === "daily_digest" && (
            <div className="flex items-center gap-3 mt-4 pt-4 border-t border-gray-100">
              <Clock size={14} className="text-gray-400 shrink-0" />
              <span className="text-sm text-gray-600">Send every day at</span>
              <input
                type="time"
                value={notif.digestTime}
                onChange={(e) => set({ digestTime: e.target.value })}
                className="text-sm border border-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-brand-400"
              />
            </div>
          )}
        </Card>

        {testState === "error" && (
          <div className="flex items-start gap-2 text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-3">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span>{testMsg || "Failed to send. Make sure RESEND_API_KEY is configured."}</span>
          </div>
        )}
        {testState === "success" && (
          <div className="flex items-center gap-2 text-sm text-green-700 bg-green-50 border border-green-100 rounded-xl px-4 py-3">
            <Check size={15} className="shrink-0" />
            <span>{testMsg}</span>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between pt-5 border-t border-gray-100">
        <button
          onClick={handleTest}
          disabled={!notif.enabled || !notif.recipients.length || testState === "loading"}
          className={cn(
            "flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border transition-all",
            !notif.enabled || !notif.recipients.length
              ? "border-gray-200 text-gray-400 cursor-not-allowed"
              : testState === "loading"
              ? "border-gray-200 text-gray-500 cursor-wait"
              : "border-gray-300 text-gray-700 hover:bg-gray-50"
          )}
        >
          {testState === "loading" ? (
            <><Loader2 size={14} className="animate-spin" />Sending…</>
          ) : (
            <><Send size={14} />Send Test Email</>
          )}
        </button>
        <SaveButton onSave={onSave} />
      </div>
    </div>
  );
}

const ALERT_MODES: { key: AlertMode; label: string }[] = [
  { key: "off", label: "Off" }, { key: "instant", label: "As they happen" }, { key: "digest", label: "Daily digest" },
];
const SUMMARY_MODES: { key: SummaryMode; label: string }[] = [
  { key: "off", label: "Off" }, { key: "daily", label: "Daily" }, { key: "weekly", label: "Weekly" },
];
const SUMMARY_RANGES: { key: SummaryRange; label: string }[] = [
  { key: "7D", label: "Last 7 days" }, { key: "30D", label: "Last 30 days" }, { key: "YTD", label: "Year to date" },
];
const TEAMS_DOMAIN = "paracorpgroup.com";
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
// Chips only for KPIs that can raise an alert (lib/ai/aiScope.ts); hidden while there is only one
const ALERT_CHIPS = (Object.keys(KPI_CHIPS) as KpiKey[]).filter((k) => ALERT_KPIS.has(KPI_CHIPS[k]));

const fieldCls = "text-sm border border-gray-200 rounded-lg px-2.5 py-1 bg-white focus:outline-none focus:ring-2 focus:ring-brand-400";
const fmtWib = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" }) + " WIB";

const AUTOSAVE_MS = 800;

/** Server + localStorage cache. keepalive lets a save started while leaving the tab finish. */
async function persistTeams(n: TeamsNotifSettings): Promise<boolean> {
  try { localStorage.setItem("ct-teams-settings", JSON.stringify(n)); } catch { /* cache only */ }
  try {
    const res = await fetch(withBase("/api/settings/teams"), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: n.enabled, recipients: n.recipients }),
      keepalive: true,
    });
    return res.ok;
  } catch { return false; }
}

function TeamsTab({
  teamsNotif, setTeamsNotif,
}: {
  teamsNotif: TeamsNotifSettings;
  setTeamsNotif: (n: TeamsNotifSettings) => void;
}) {
  const { data: session } = useSession();

  // ── Autosave: every edit saves after AUTOSAVE_MS; Save saves at once; leaving the tab flushes ──
  const [saveState, setSaveState] = useState<"saved" | "dirty" | "saving" | "error">("saved");
  const edits = useRef(0);
  const latest = useRef({ teamsNotif, dirty: false });
  latest.current = { teamsNotif, dirty: saveState === "dirty" || saveState === "error" };

  const saveNow = async (n: TeamsNotifSettings = teamsNotif) => {
    const version = edits.current;
    setSaveState("saving");
    const ok = await persistTeams(n);
    if (edits.current === version) setSaveState(ok ? "saved" : "error"); // a newer edit keeps it dirty
  };

  useEffect(() => {
    if (saveState !== "dirty") return;
    const t = setTimeout(() => { void saveNow(); }, AUTOSAVE_MS);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamsNotif, saveState]);

  useEffect(() => () => { if (latest.current.dirty) void persistTeams(latest.current.teamsNotif); }, []);

  const set = (patch: Partial<TeamsNotifSettings>) => {
    edits.current++;
    setTeamsNotif({ ...teamsNotif, ...patch });
    setSaveState("dirty");
  };

  // The enabled toggle saves at once (with any pending edits)
  const setEnabled = (v: boolean) => {
    edits.current++;
    const updated = { ...teamsNotif, enabled: v };
    setTeamsNotif(updated);
    void saveNow(updated);
  };
  const [emailInput, setEmailInput] = useState("");
  const [emailError, setEmailError] = useState("");
  const [plants, setPlants] = useState<string[]>(["All Plant"]);
  const [testState, setTestState] = useState<"idle" | "alert" | "summary" | "success" | "error">("idle");
  const [testMsg, setTestMsg] = useState("");
  const [senderState, setSenderState] = useState<"idle" | "busy" | "error">("idle");
  const [senderMsg, setSenderMsg] = useState("");

  useEffect(() => {
    fetch(withBase("/api/dashboard/plants"))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (Array.isArray(d?.plants)) setPlants(d.plants); })
      .catch(() => {});
  }, []);

  // Admin types the username only; a pasted full address works if it is on the company domain
  const addEmail = () => {
    const raw = emailInput.trim().toLowerCase();
    if (!raw) return;
    const [user, domain] = raw.split("@");
    if (domain !== undefined && domain !== TEAMS_DOMAIN) {
      setEmailError(`Only @${TEAMS_DOMAIN} accounts can receive Teams DMs`);
      return;
    }
    if (!/^[a-z0-9._%+-]+$/.test(user)) {
      setEmailError("Invalid username");
      return;
    }
    const t = `${user}@${TEAMS_DOMAIN}`;
    if (teamsNotif.recipients.some((r) => r.email === t)) {
      setEmailError("Email already added");
      return;
    }
    set({ recipients: [...teamsNotif.recipients, normalizeTeamsRecipient(t)] });
    setEmailInput("");
    setEmailError("");
  };

  const removeRecipient = (email: string) =>
    set({ recipients: teamsNotif.recipients.filter((r) => r.email !== email) });

  const updateRecipient = (email: string, patch: (r: TeamsRecipient) => TeamsRecipient) =>
    set({ recipients: teamsNotif.recipients.map((r) => (r.email === email ? patch(r) : r)) });

  const toggleKpi = (email: string, kpi: KpiKey) =>
    updateRecipient(email, (r) => ({ ...r, kpis: { ...r.kpis, [kpi]: r.kpis[kpi] === false } }));

  // ── Sender connection ──
  const reloadSender = async () => {
    const d = await fetch(withBase("/api/settings/teams")).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (d) setTeamsNotif({ ...teamsNotif, sender: d.sender, lastRun: d.lastRun });
  };
  const connectSender = async () => {
    setSenderState("busy"); setSenderMsg("");
    const res = await fetch(withBase("/api/settings/teams/sender"), { method: "POST" }).catch(() => null);
    const d = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) { setSenderState("error"); setSenderMsg(d.error ?? "Could not connect the sender"); return; }
    // Microsoft sign-in; on the way back the server stores this account as the sender (lib/auth/auth.ts)
    await signIn("azure-ad", { callbackUrl: withBase("/dashboard/settings?s=notifikasi") });
  };
  const disconnectSender = async () => {
    setSenderState("busy"); setSenderMsg("");
    await fetch(withBase("/api/settings/teams/sender"), { method: "DELETE" }).catch(() => null);
    setSenderState("idle");
    await reloadSender();
  };

  const handleTest = async (kind: "alert" | "summary") => {
    if (testState === "alert" || testState === "summary") return;
    setTestState(kind);
    setTestMsg("");
    try {
      const recipients = teamsNotif.recipients.length > 0 ? teamsNotif.recipients : undefined;
      const res = await fetch(withBase("/api/notifications/teams/test"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, recipients }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; hint?: string; sent?: number; errors?: string[] };
      if (!res.ok) {
        const hint = data.hint === "sign-out-signin"
          ? " Connect the sender again (Teams → Sender) to refresh its Teams permissions."
          : "";
        throw new Error((data.error ?? "Failed to send") + hint);
      }
      const count = data.sent ?? teamsNotif.recipients.length;
      const failed = data.errors?.length ? ` · not sent: ${data.errors.join("; ")}` : "";
      setTestState("success");
      setTestMsg(`Test ${kind} sent to ${count} recipient(s)${failed}`);
      setTimeout(() => setTestState("idle"), failed ? 8000 : 3500);
    } catch (err) {
      setTestMsg(err instanceof Error ? err.message : "Failed to send");
      setTestState("error");
      setTimeout(() => setTestState("idle"), 6000);
    }
  };

  const sender = teamsNotif.sender;
  const myEmail = session?.user?.email?.toLowerCase();
  const testing = testState === "alert" || testState === "summary";

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-gray-800">Enable Teams Notifications</p>
            <p className="text-xs text-gray-500 mt-0.5">
              Alerts and scheduled summaries as Teams DMs, per recipient
            </p>
          </div>
          <Toggle checked={teamsNotif.enabled} onChange={setEnabled} />
        </div>
      </Card>

      {teamsNotif.persistent === false && (
        <div className="flex items-start gap-2.5 rounded-xl px-4 py-3 border border-[#F5E3A3] bg-[#FFFBE4]">
          <AlertCircle size={14} className="text-[#342900] shrink-0 mt-0.5" />
          <p className="text-xs text-[#342900] leading-relaxed">
            Settings are not stored on this deployment yet, so scheduled sends cannot run. Connect a Vercel Blob store to the project (adds BLOB_STORE_ID), redeploy, then save again.
          </p>
        </div>
      )}

      <div className={cn("space-y-4", !teamsNotif.enabled && "opacity-40 pointer-events-none")}>
        <Card title="Sender">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              {sender ? (
                <>
                  <p className="text-sm font-medium text-gray-800 truncate">{sender.name ?? sender.email}</p>
                  <p className="text-xs text-gray-500 mt-0.5 truncate">{sender.email} · connected {fmtWib(sender.connectedAt)}</p>
                </>
              ) : (
                <>
                  <p className="text-sm font-medium text-gray-800">No sender connected</p>
                  <p className="text-xs text-gray-500 mt-0.5">Scheduled alerts and summaries need one. Alerts sent from the dashboard go out from your own account.</p>
                </>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {sender && (
                <button
                  onClick={disconnectSender}
                  disabled={senderState === "busy"}
                  className="px-3 py-1.5 text-sm font-medium rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 transition-colors"
                >
                  Disconnect
                </button>
              )}
              {sender?.email !== myEmail && (
                <button
                  onClick={connectSender}
                  disabled={senderState === "busy"}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg bg-brand-600 text-white hover:bg-brand-700 transition-colors"
                >
                  {senderState === "busy" && <Loader2 size={13} className="animate-spin" />}
                  Use my account
                </button>
              )}
            </div>
          </div>
          {senderState === "error" && <p className="text-xs text-red-500 mt-2">{senderMsg}</p>}
          <p className="text-xs text-gray-400 mt-3">
            To send from a service account, sign in with it and click Use my account.
          </p>
        </Card>

        <Card title="Teams Recipients">
          <div className="space-y-3">
            <div className="flex gap-2">
              <div className="flex flex-1 items-center border border-gray-200 rounded-lg focus-within:ring-2 focus-within:ring-brand-400 focus-within:border-transparent">
                <MessageSquare size={14} className="ml-3 text-gray-400 shrink-0" />
                <input
                  type="text"
                  aria-label="Recipient username"
                  placeholder="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={emailInput}
                  onChange={(e) => { setEmailInput(e.target.value); setEmailError(""); }}
                  onKeyDown={(e) => e.key === "Enter" && addEmail()}
                  className="flex-1 min-w-0 pl-2 py-2 text-sm bg-transparent focus:outline-none"
                />
                <span className="pr-3 text-sm text-gray-400 select-none">@{TEAMS_DOMAIN}</span>
              </div>
              <button
                onClick={addEmail}
                className="flex items-center gap-1.5 px-3 py-2 bg-brand-600 text-white text-sm font-medium rounded-lg hover:bg-brand-700 transition-colors"
              >
                <Plus size={14} />
                Add
              </button>
            </div>
            {emailError && <p className="text-xs text-red-500">{emailError}</p>}
            {teamsNotif.recipients.length > 0 ? (
              <ul className="space-y-2">
                {teamsNotif.recipients.map((r) => (
                  <li key={r.email} className="bg-gray-50 rounded-xl p-3 space-y-2.5">
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-medium text-gray-700 flex-1 truncate">{r.email}</span>
                      <ToggleSelect<string>
                        ariaLabel={`Plant for ${r.email}`}
                        options={(plants.includes(r.plant) ? plants : [...plants, r.plant]).map((p) => ({ key: p, label: p }))}
                        value={r.plant}
                        onChange={(v) => updateRecipient(r.email, (x) => ({ ...x, plant: v }))}
                        align="right"
                      />
                      <button
                        onClick={() => removeRecipient(r.email)}
                        className="text-gray-400 hover:text-red-500 transition-colors"
                        aria-label={`Remove ${r.email}`}
                      >
                        <X size={13} />
                      </button>
                    </div>
                    {sender && sender.email === r.email && (
                      <p className="text-xs text-[#342900] bg-[#FFFBE4] rounded-md px-2 py-1">
                        This is the sender account — Teams cannot send a DM to it.
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="w-16 text-xs font-semibold text-gray-500">Alerts</span>
                      <SegmentedToggle
                        ariaLabel={`Alerts for ${r.email}`}
                        options={ALERT_MODES}
                        value={r.alerts.mode}
                        onChange={(mode) => updateRecipient(r.email, (x) => ({ ...x, alerts: { ...x.alerts, mode } }))}
                      />
                      {r.alerts.mode === "digest" && (
                        <input
                          type="time"
                          aria-label="Digest time (WIB)"
                          value={r.alerts.time}
                          onChange={(e) => updateRecipient(r.email, (x) => ({ ...x, alerts: { ...x.alerts, time: e.target.value } }))}
                          className={fieldCls}
                        />
                      )}
                      {r.alerts.mode !== "off" && ALERT_CHIPS.length > 1 && ALERT_CHIPS.map((kpi) => (
                        <button
                          key={kpi}
                          onClick={() => toggleKpi(r.email, kpi)}
                          className={cn(
                            "text-xs px-2.5 py-1 rounded-full border transition-colors",
                            r.kpis[kpi] !== false
                              ? "bg-brand-50 text-brand-700 border-brand-200"
                              : "bg-white text-gray-400 border-gray-200 line-through"
                          )}
                        >
                          {KPI_CHIPS[kpi]}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="w-16 text-xs font-semibold text-gray-500">Summary</span>
                      <SegmentedToggle
                        ariaLabel={`Summary for ${r.email}`}
                        options={SUMMARY_MODES}
                        value={r.summary.mode}
                        onChange={(mode) => updateRecipient(r.email, (x) => ({ ...x, summary: { ...x.summary, mode } }))}
                      />
                      {r.summary.mode === "weekly" && (
                        <ToggleSelect<string>
                          ariaLabel="Weekday"
                          options={WEEKDAYS.map((d, i) => ({ key: String(i + 1), label: d }))}
                          value={String(r.summary.weekday)}
                          onChange={(v) => updateRecipient(r.email, (x) => ({ ...x, summary: { ...x.summary, weekday: Number(v) } }))}
                        />
                      )}
                      {r.summary.mode !== "off" && (
                        <>
                          <input
                            type="time"
                            aria-label="Summary time (WIB)"
                            value={r.summary.time}
                            onChange={(e) => updateRecipient(r.email, (x) => ({ ...x, summary: { ...x.summary, time: e.target.value } }))}
                            className={fieldCls}
                          />
                          <ToggleSelect<SummaryRange>
                            ariaLabel="Period the summary covers"
                            options={SUMMARY_RANGES.map((o) => ({ key: o.key, label: o.label }))}
                            value={r.summary.range}
                            onChange={(v) => updateRecipient(r.email, (x) => ({ ...x, summary: { ...x.summary, range: v } }))}
                          />
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-gray-400 text-center py-1">No recipients yet</p>
            )}
          </div>
        </Card>

        <div className="flex items-start gap-2.5 bg-[#EEF4FB] border border-[#C3CEE3] rounded-xl px-4 py-3">
          <Clock size={14} className="text-[#1E4076] shrink-0 mt-0.5" />
          <p className="text-xs text-[#16305C] leading-relaxed">
            Times are WIB. Each recipient gets alerts and summaries for their plant only.{" "}
            {teamsNotif.runner === "frequent"
              ? "Schedules are checked every 15 minutes."
              : "On this deployment schedules are checked once a day at 07:00 WIB — a schedule at another time goes out at the next 07:00 check."}
            {" "}Alerts as they happen are also sent when someone opens the dashboard.
            {teamsNotif.lastRun ? ` Last check: ${fmtWib(teamsNotif.lastRun)}.` : ""}
          </p>
        </div>

        {testState === "error" && (
          <div className="flex items-start gap-2 text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-3">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span>{testMsg || "Failed to send."}</span>
          </div>
        )}
        {testState === "success" && (
          <div className="flex items-center gap-2 text-sm text-green-700 bg-green-50 border border-green-100 rounded-xl px-4 py-3">
            <Check size={15} className="shrink-0" />
            <span>{testMsg}</span>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between pt-5 border-t border-gray-100">
        <div className="flex items-center gap-2">
          {(["alert", "summary"] as const).map((kind) => (
            <button
              key={kind}
              onClick={() => handleTest(kind)}
              disabled={testing}
              className={cn(
                "flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border transition-all",
                testing ? "border-gray-200 text-gray-500 cursor-wait" : "border-gray-300 text-gray-700 hover:bg-gray-50"
              )}
            >
              {testState === kind ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              {testState === kind ? "Sending…" : `Send test ${kind}`}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          {saveState !== "saved" && (
            <span className={cn("text-xs", saveState === "error" ? "text-red-500" : "text-gray-500")} aria-live="polite">
              {saveState === "dirty" ? "Unsaved changes" : saveState === "saving" ? "Saving…" : "Not saved — click Save to retry"}
            </span>
          )}
          <SaveButton onSave={() => { edits.current++; void saveNow(); }} />
        </div>
      </div>
    </div>
  );
}

// ── Alert & Threshold ─────────────────────────────────────────────────────────

function ThresholdSection({
  thresholds,
  setThresholds,
  onSave,
}: {
  thresholds: ThresholdSettings;
  setThresholds: (t: ThresholdSettings) => void;
  onSave: () => void;
}) {
  const upd = (kpi: keyof ThresholdSettings, field: string, value: number) =>
    setThresholds({
      ...thresholds,
      [kpi]: { ...(thresholds[kpi] as Record<string, number>), [field]: value },
    });

  const resetKpi = (kpi: keyof ThresholdSettings) =>
    setThresholds({ ...thresholds, [kpi]: DEFAULT_THRESHOLDS[kpi] });

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between mb-6">
        <SectionTitle
          title="Alert & Threshold"
          description="Alert threshold configuration"
        />
        <button
          onClick={() => setThresholds(DEFAULT_THRESHOLDS)}
          className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-700 transition-colors shrink-0 mt-1"
        >
          <RotateCcw size={11} />
          Reset all
        </button>
      </div>

      <div className="flex items-start gap-2.5 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3">
        <AlertCircle size={14} className="text-amber-500 shrink-0 mt-0.5" />
        <p className="text-xs text-amber-700 leading-relaxed">
          These thresholds are saved but not yet applied to dashboard alerts. Alert thresholds are currently fixed. Full support is planned.
        </p>
      </div>

      <div className="space-y-4">
        <ThresholdCard
          label="Lead Time"
          description="Lead time rises more than X% vs prior period"
          onReset={() => resetKpi("leadTime")}
        >
          <ThreshRow label="Warning" color="amber" desc="Rises more than">
            <NumericInput value={thresholds.leadTime.warning} onChange={(v) => upd("leadTime", "warning", v)} unit="%" min={0} />
          </ThreshRow>
          <ThreshRow label="Critical" color="red" desc="Rises more than">
            <NumericInput value={thresholds.leadTime.critical} onChange={(v) => upd("leadTime", "critical", v)} unit="%" min={0} />
          </ThreshRow>
        </ThresholdCard>

        <ThresholdCard
          label="Bulk Loss"
          description="Absolute bulk loss exceeds X%"
          onReset={() => resetKpi("bulkLoss")}
        >
          <ThreshRow label="Warning" color="amber" desc="Above">
            <NumericInput value={thresholds.bulkLoss.absWarning} onChange={(v) => upd("bulkLoss", "absWarning", v)} unit="%" min={0} />
          </ThreshRow>
          <ThreshRow label="Critical" color="red" desc="Above">
            <NumericInput value={thresholds.bulkLoss.absCritical} onChange={(v) => upd("bulkLoss", "absCritical", v)} unit="%" min={0} />
          </ThreshRow>
        </ThresholdCard>

        <ThresholdCard
          label="Pack Loss"
          description="Absolute pack loss exceeds X%"
          onReset={() => resetKpi("packLoss")}
        >
          <ThreshRow label="Warning" color="amber" desc="Above">
            <NumericInput value={thresholds.packLoss.absWarning} onChange={(v) => upd("packLoss", "absWarning", v)} unit="%" min={0} />
          </ThreshRow>
          <ThreshRow label="Critical" color="red" desc="Above">
            <NumericInput value={thresholds.packLoss.absCritical} onChange={(v) => upd("packLoss", "absCritical", v)} unit="%" min={0} />
          </ThreshRow>
        </ThresholdCard>

        <ThresholdCard
          label="Right First Time"
          description="RFT % falls below X%"
          onReset={() => resetKpi("rft")}
        >
          <ThreshRow label="Warning" color="amber" desc="Below">
            <NumericInput value={thresholds.rft.warning} onChange={(v) => upd("rft", "warning", v)} unit="%" min={0} max={100} />
          </ThreshRow>
          <ThreshRow label="Critical" color="red" desc="Below">
            <NumericInput value={thresholds.rft.critical} onChange={(v) => upd("rft", "critical", v)} unit="%" min={0} max={100} />
          </ThreshRow>
        </ThresholdCard>

        <ThresholdCard
          label="OEE"
          description="OEE % falls below X%"
          onReset={() => resetKpi("oee")}
        >
          <ThreshRow label="Warning" color="amber" desc="Below">
            <NumericInput value={thresholds.oee.warning} onChange={(v) => upd("oee", "warning", v)} unit="%" min={0} max={100} />
          </ThreshRow>
          <ThreshRow label="Critical" color="red" desc="Below">
            <NumericInput value={thresholds.oee.critical} onChange={(v) => upd("oee", "critical", v)} unit="%" min={0} max={100} />
          </ThreshRow>
        </ThresholdCard>
      </div>

      <div className="flex justify-end pt-2">
        <SaveButton onSave={onSave} />
      </div>
    </div>
  );
}

function ThresholdCard({
  label,
  description,
  onReset,
  children,
}: {
  label: string;
  description: string;
  onReset: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
      <div className="flex items-start justify-between px-5 py-3 border-b border-gray-100">
        <div>
          <p className="text-sm font-semibold text-gray-800">{label}</p>
          <p className="text-xs text-gray-500 mt-0.5">{description}</p>
        </div>
        <button
          onClick={onReset}
          className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-600 transition-colors mt-0.5"
        >
          <RotateCcw size={10} />
          Reset
        </button>
      </div>
      <div className="px-5 py-4 space-y-2.5">{children}</div>
    </div>
  );
}

function ThreshRow({
  label,
  color,
  desc,
  children,
}: {
  label: string;
  color: "amber" | "red";
  desc: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3">
      <span
        className={cn(
          "inline-flex items-center justify-center px-2 py-0.5 rounded-full text-xs font-medium w-20 shrink-0",
          color === "amber" ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700"
        )}
      >
        {label}
      </span>
      <span className="text-xs text-gray-500 flex-1">{desc}</span>
      {children}
    </div>
  );
}

// ── Integrasi ─────────────────────────────────────────────────────────────────

interface DataSourceStatus {
  active: "clickhouse" | "snowflake";
  clickhouse: { configured: boolean; connected: boolean; url: string | null; db: string | null };
  snowflake: { connected: boolean; account: string | null; database: string | null; schema: string | null; warehouse: string | null };
}

function ConnectedPill({ connected, active }: { connected: boolean; active: boolean }) {
  if (active) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#EEF4FB] text-[#1E4076] rounded-full text-xs font-semibold border border-[#C3CEE3]">
        <span className="w-1.5 h-1.5 rounded-full bg-[#1E4076] animate-pulse" />
        Active
      </span>
    );
  }
  if (connected) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-green-50 text-green-700 rounded-full text-xs font-medium border border-green-100">
        <span className="w-1.5 h-1.5 rounded-full bg-green-500" />
        Standby
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-gray-100 text-gray-500 rounded-full text-xs font-medium">
      <span className="w-1.5 h-1.5 rounded-full bg-gray-400" />
      Not connected
    </span>
  );
}

function DataSourceRows({ rows }: { rows: { label: string; value: string | null }[] }) {
  return (
    <div className="space-y-0 mt-4">
      {rows.filter((r) => r.value).map(({ label, value }) => (
        <div key={label} className="flex items-center justify-between py-2.5 border-b border-gray-50 last:border-0">
          <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">{label}</span>
          <span className="text-sm text-gray-700 font-mono">{value}</span>
        </div>
      ))}
    </div>
  );
}

function IntegrasiSection() {
  const [status, setStatus] = useState<DataSourceStatus | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(withBase("/api/settings/data-source"))
      .then((r) => r.ok ? r.json() : null)
      .then((d) => { setStatus(d); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-5">
      <SectionTitle title="Integrations" description="Connection status for data sources" />

      {loading && <p className="text-sm text-gray-400">Checking connections…</p>}

      {!loading && status && (
        <>
          <Card title="ClickHouse">
            <div className="flex items-center justify-between">
              <ConnectedPill
                connected={status.clickhouse.connected}
                active={status.active === "clickhouse"}
              />
              {status.active === "clickhouse" && (
                <span className="text-[11px] text-slate-400">Queries routed here</span>
              )}
            </div>
            {status.clickhouse.configured && (
              <DataSourceRows rows={[
                { label: "Host",     value: status.clickhouse.url },
                { label: "Database", value: status.clickhouse.db  },
              ]} />
            )}
          </Card>

          <Card title="Snowflake Data Warehouse">
            <div className="flex items-center justify-between">
              <ConnectedPill
                connected={status.snowflake.connected}
                active={status.active === "snowflake"}
              />
              {status.active === "snowflake" && (
                <span className="text-[11px] text-slate-400">Queries routed here</span>
              )}
            </div>
            <DataSourceRows rows={[
              { label: "Account",   value: status.snowflake.account   },
              { label: "Database",  value: status.snowflake.database  },
              { label: "Schema",    value: status.snowflake.schema    },
              { label: "Warehouse", value: status.snowflake.warehouse },
            ]} />
          </Card>
        </>
      )}
    </div>
  );
}