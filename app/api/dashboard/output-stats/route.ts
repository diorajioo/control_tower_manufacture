import { NextRequest, NextResponse } from "next/server";
import { prodToday } from "@/lib/kpi/productionDay";
import { getServerSession } from "next-auth";
import { unstable_cache } from "next/cache";
import { authOptions } from "@/lib/auth/auth";
import { getOutputStats } from "@/lib/queries";
import { parseOutputSel } from "@/lib/output/outputSel";
import { dimsFromKey, dimsFromParams, dimsKey } from "@/lib/output/outputDims";
import { prevPeriod } from "@/lib/kpi/kpiData";

// Tactical → Output mini cards + donuts (total, trend vs prior period, SKU / PO counts, per plant, per form).
// Follows the header filters, FG / Bulk, the Output cross-filter (fdim / fval) and the filter card dims.
async function run(plant: string, startDate: string, endDate: string, period: string, metric: "fg" | "bulk", fdim: string, fval: string, dimsJson: string) {
  const sel = parseOutputSel(new URLSearchParams(fdim ? { fdim, fval } : {}));
  const dims = dimsFromKey(dimsJson); // dimsKey() is an array of {key, values}, not an OutputDims object
  const [cur, prev] = await Promise.all([
    getOutputStats({ plant, startDate, endDate, period: period || undefined }, metric, sel, dims),
    getOutputStats({ plant, ...prevPeriod(startDate, endDate) }, metric, sel, dims),
  ]);
  const trend = prev.total > 0 ? Number((((cur.total - prev.total) / prev.total) * 100).toFixed(1)) : null;
  return { ...cur, prevTotal: prev.total, trend };
}

const cached = unstable_cache(run, ["output-stats-v6"], { revalidate: 3600, tags: ["kpi"] });

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  const startDate = sp.get("startDate") ?? prodToday();
  try {
    const dims = dimsFromParams(sp);
    return NextResponse.json(await cached(
      sp.get("plant") ?? "All Plant", startDate, sp.get("endDate") ?? startDate, sp.get("period") ?? "",
      sp.get("metric") === "bulk" ? "bulk" : "fg", sp.get("fdim") ?? "", sp.get("fval") ?? "",
      dimsKey(dims),
    ));
  } catch (err) {
    console.error("output-stats error:", err);
    return NextResponse.json({ error: "Query failed" }, { status: 500 });
  }
}
