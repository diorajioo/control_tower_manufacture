import { NextRequest, NextResponse } from "next/server";
import { prodToday, prodYearStart } from "@/lib/kpi/productionDay";
import { getServerSession } from "next-auth";
import { unstable_cache } from "next/cache";
import { authOptions } from "@/lib/auth/auth";
import { getOutputFilterOptions } from "@/lib/queries";
import { activityLabel } from "@/lib/lead-time/leadTimeStages";

// Distinct dim values for the Output page filter card: PO · activity + line category (FG only, via the PO's lead time rows) ·
// line · SKU group (FG only) · SKU · variant · brand · form.
// Filtered by header filters (plant, period, startDate, endDate) and metric (fg / bulk).
async function run(plant: string, startDate: string, endDate: string, period: string, metric: "fg" | "bulk") {
  const o = await getOutputFilterOptions({ plant, startDate, endDate, period: period || undefined }, metric);
  return { ...o, activity: o.activity.map((a) => ({ value: a.value, label: activityLabel(a.value) })) };
}

const cached = unstable_cache(run, ["output-options-v2"], { revalidate: 3600, tags: ["kpi"] });

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  try {
    return NextResponse.json(await cached(
      sp.get("plant") ?? "All Plant",
      sp.get("startDate") ?? prodYearStart(),
      sp.get("endDate") ?? prodToday(),
      sp.get("period") ?? "",
      sp.get("metric") === "bulk" ? "bulk" : "fg",
    ));
  } catch (err) {
    console.error("output-options error:", err);
    return NextResponse.json({ error: "Query failed" }, { status: 500 });
  }
}
