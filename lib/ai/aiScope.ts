// AI features (Summary, AI Risks, Chat, alerts → Teams) only cover metrics whose data
// is shown on a page: Lead Time, Output (bulk + FG), Productivity (E2E / upstream / downstream), OEE.
// Out of scope: OPE, Pack Loss, Energy (no source table), Bulk Loss / RFT (no card on any page).

/** `get_kpi_data` tool types the chat may query. */
export const AI_KPI_TYPES = [
  "lead_time", "lead_time_by_stage", "output_bulk", "output_fg",
  "productivity_e2e", "productivity_upstream", "productivity_downstream",
  "oee",
];

/** `get_weekly_trend` tool types the chat may query. */
export const AI_TREND_TYPES = ["leadtime", "upstream", "downstream", "e2e", "output", "oee"];

/** Alert `kpi` names that may be raised (and sent to Teams). */
export const ALERT_KPIS = new Set(["Lead Time"]);

export const OUT_OF_SCOPE_NOTE =
  "OPE, Yield Loss (pack), RFT and Energy are not available yet on the dashboard.";
