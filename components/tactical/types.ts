import { type PlantBreakdown, type PlantActivity } from "@/components/lead-time/LeadTimePlantTable";
import { type StageStdPoint } from "@/components/lead-time/LeadTimeStageStdChart";
import { type LtDims } from "@/lib/lead-time/leadTimeFilters";
import { type OutputDims } from "@/lib/output/outputDims";

// ── Types ─────────────────────────────────────────────────────────────────────

interface KPI {
  leadTime: {
    grossDays: number; nettDays: number;
    grossTrend: number | null; nettTrend: number | null;
    sparkline: number[];
    composition?: {
      vaDays: number; nnvaDays: number; unvaDays: number; wipDays: number;
      vaPrev: number; nnvaPrev: number; unvaPrev: number; wipPrev: number;
      vaTrend: number | null; nnvaTrend: number | null;
      unvaTrend: number | null; wipTrend: number | null;
      vaMonthly: number[]; nnvaMonthly: number[];
      unvaMonthly: number[]; wipMonthly: number[];
      vaWeekly: number[]; nnvaWeekly: number[];
      unvaWeekly: number[]; wipWeekly: number[];
    };
    groupProcess?: { activity: string; avgDays: number; pct: number; poCount: number }[];
    maxGrossDays?: number;
    avgPoStageDays?: number;
    poCount?: number;
    onTimeCount?: number;
    atRiskCount?: number;
    lateCount?: number;
  };
  output: {
    fgQty: number; fgPrev?: number; bulkQty: number; bulkPrev?: number;
    fgTrend: number | null; bulkTrend: number | null;
    sparkline: number[]; bulkSparkline: number[];
    skuCount?: number; poCount?: number;
    byForm?: { form: string; qty: number }[];
    plantDrivers?: { plant: string; fg: number; fgPrev?: number | null }[];
  };
  productivity: {
    e2e: number; e2ePrev?: number; e2eTrend?: number | null; sparkline: number[];
    stages?: Record<"mixing" | "filpac", { value: number; prev?: number; trend: number | null; sparkline: number[] }>;
  };
  oee: {
    value: number; availability: number; quality: number; performance: number;
    prevValue: number; prevAvailability: number; prevQuality: number; prevPerformance: number;
    byPlant: { PLANT: string; OEE: number; AVAILABILITY: number; QUALITY: number; PERFORMANCE: number }[];
    trend: number | null; sparkline: number[];
  };
  yield: { bulkLossPct: number; packLossPct: number; bulkLossTrend: number | null; packLossTrend: number | null };
}

export interface TacticalFilters {
  plant: string;
  startDate: string;
  endDate: string;
  period?: string;
  /** Lead Time page filters (lib/lead-time/leadTimeFilters.ts) — the Lead Time page reuses TacticalParetoChart */
  lt?: LtDims;
  /** Output page permanent filter dims (lib/output/outputDims.ts) — threaded to all Output charts via outputParams */
  out?: OutputDims;
}

export interface TacticalViewProps {
  kpi: KPI | null;
  loading: boolean;
  plantLT: { plants: PlantBreakdown[]; targetDays: number; activities: PlantActivity[] } | null;
  stageStd: StageStdPoint[];
  stageLoading: boolean;
  ltBasis: "created" | "released";
  onLtBasisChange: (b: "created" | "released") => void;
  tacticalFilters: TacticalFilters;
}

// Lead Time section toggles (next to the section title): unit and gross / nett.
export type LtUnit = "days" | "hours";
export type LtMeasure = "gross" | "nett";
export const ltFactor = (u: LtUnit) => (u === "hours" ? 24 : 1);
/** Value in the chosen unit: days with 2 decimals, hours with 1. */
export const fmtLt = (days: number, u: LtUnit) => (days * ltFactor(u)).toFixed(u === "hours" ? 1 : 2);
