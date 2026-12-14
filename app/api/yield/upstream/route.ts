import { NextRequest, NextResponse } from "next/server";
import { prodToday } from "@/lib/kpi/productionDay";
import { getServerSession } from "next-auth";
import { unstable_cache } from "next/cache";
import { authOptions } from "@/lib/auth/auth";
import { getYieldTotals, getYieldUpstream } from "@/lib/queries";
import { prevPeriod } from "@/lib/kpi/kpiData";
import { dimsKey, isGrain, parseDimsKey, parseYieldDims, stageDims } from "@/lib/yield/yieldFilters";

// Yield page → Upstream tab + upstream half of the Overview tab. Follows the header filters (period, plant),
// the Yield filter card (order type, consumption source, mixing line, SKU group) and the trend grain. Adds the prior
// period's totals. Dims travel as one canonical key (dimsKey) so every filter is part of the cache key.
async function run(plant: string, startDate: string, endDate: string, period: string, grain: string, dKey: string) {
  const f = { plant, startDate, endDate, period: period || undefined };
  const dims = parseDimsKey(dKey);
  const [cur, prev] = await Promise.all([
    getYieldUpstream(f, dims, grain),
    getYieldTotals({ plant, ...prevPeriod(startDate, endDate) }, "upstream", dims),
  ]);
  return { ...cur, prev };
}

const cached = unstable_cache(run, ["yield-upstream-v4"], { revalidate: 3600, tags: ["kpi"] });

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  const startDate = sp.get("startDate") ?? prodToday();
  const grain = sp.get("grain");
  try {
    return NextResponse.json(await cached(
      sp.get("plant") ?? "All Plant", startDate, sp.get("endDate") ?? startDate, sp.get("period") ?? "",
      isGrain(grain) ? grain : "month", dimsKey(stageDims(parseYieldDims(sp), "upstream")),
    ));
  } catch (err) {
    console.error("yield-upstream error:", err);
    return NextResponse.json({ error: "Query failed" }, { status: 500 });
  }
}
