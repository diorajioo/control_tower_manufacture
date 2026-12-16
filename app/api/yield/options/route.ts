import { NextRequest, NextResponse } from "next/server";
import { prodToday } from "@/lib/kpi/productionDay";
import { dimsKey, parseDimsKey, parseYieldDims } from "@/lib/yield/yieldFilters";
import { getServerSession } from "next-auth";
import { unstable_cache } from "next/cache";
import { authOptions } from "@/lib/auth/auth";
import { getYieldOptions } from "@/lib/queries";

// Yield page → values for the Yield filter card (order type, consumption source, line, packing type, SKU group, FG product attributes).
// Cascading: values that exist under the header filters (period, plant) and the other selected Yield filters.
const cached = unstable_cache(
  (plant: string, startDate: string, endDate: string, period: string, dKey: string) =>
    getYieldOptions({ plant, startDate, endDate, period: period || undefined }, parseDimsKey(dKey)),
  ["yield-options-v5"], { revalidate: 3600, tags: ["kpi"] },
);

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  const startDate = sp.get("startDate") ?? prodToday();
  try {
    return NextResponse.json(await cached(
      sp.get("plant") ?? "All Plant", startDate, sp.get("endDate") ?? startDate, sp.get("period") ?? "", dimsKey(parseYieldDims(sp)),
    ));
  } catch (err) {
    console.error("yield-options error:", err);
    return NextResponse.json({ orderTypes: [], sources: [], mrps: [], lines: [], packingTypes: [], skuGroups: [], products: {}, upOrderTypes: [], dnOrderTypes: [], upSources: [], dnSources: [] });
  }
}
