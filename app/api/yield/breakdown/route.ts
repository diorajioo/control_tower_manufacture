import { NextRequest, NextResponse } from "next/server";
import { prodToday } from "@/lib/kpi/productionDay";
import { getServerSession } from "next-auth";
import { unstable_cache } from "next/cache";
import { authOptions } from "@/lib/auth/auth";
import { getYieldPareto, getYieldProducts, type LossMeasure } from "@/lib/queries";
import { dimsKey, groupDef, parseDimsKey, parseYieldDims, stageDims, type YieldStage } from "@/lib/yield/yieldFilters";

// Yield page → Loss Pareto (kind=pareto: upstream SKU group / line / bulk; downstream FG product attributes / line,
// optional packing type) and Loss by product (kind=product: downstream DIRECT / REFILL / total per product attribute).
// measure = kg (loss weight) or idr (loss value) — what the rows are ranked by; both are returned.
// Follows the header filters and the Yield filter card of the stage.
async function run(kind: string, stage: YieldStage, group: string, flow: string, measure: LossMeasure, plant: string, startDate: string, endDate: string, period: string, dKey: string) {
  const f = { plant, startDate, endDate, period: period || undefined };
  const dims = parseDimsKey(dKey);
  return kind === "product" ? getYieldProducts(f, dims, group, measure) : getYieldPareto(f, stage, dims, group, flow, measure);
}

const cached = unstable_cache(run, ["yield-breakdown-v3"], { revalidate: 3600, tags: ["kpi"] });

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  const kind = sp.get("kind") === "product" ? "product" : "pareto";
  const stage: YieldStage = kind === "product" || sp.get("stage") === "downstream" ? "downstream" : "upstream";
  const group = sp.get("group") ?? "";
  if (!groupDef(stage, group)) return NextResponse.json({ error: "Unknown group" }, { status: 400 });
  const flow = stage === "downstream" && ["DIRECT", "REFILL"].includes(sp.get("flow") ?? "") ? sp.get("flow")! : "";
  const measure: LossMeasure = sp.get("measure") === "idr" ? "idr" : "kg";
  const startDate = sp.get("startDate") ?? prodToday();
  try {
    return NextResponse.json(await cached(
      kind, stage, group, flow, measure, sp.get("plant") ?? "All Plant", startDate, sp.get("endDate") ?? startDate, sp.get("period") ?? "",
      dimsKey(stageDims(parseYieldDims(sp), stage)),
    ));
  } catch (err) {
    console.error("yield-breakdown error:", err);
    return NextResponse.json({ error: "Query failed" }, { status: 500 });
  }
}
