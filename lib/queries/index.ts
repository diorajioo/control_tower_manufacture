// Every query the app sends. Import from "@/lib/queries" — the modules below are split by area;
// shared.ts and outputRows.ts are internal helpers, only the names re-exported here are public.
export * from "./leadTime";
export * from "./quality";
export * from "./output";
export * from "./productivity";
export * from "./trends";
export * from "./meta";
export * from "./leadTimePage";
export * from "./yield";
export { LT_TABLE } from "./shared";
export type { LtScopeArg, LtMetricArg, TrendGrain } from "./shared";
