import { NextRequest, NextResponse } from "next/server";
import { prodToday } from "@/lib/kpi/productionDay";
import { getServerSession } from "next-auth";
import { unstable_cache } from "next/cache";
import { authOptions } from "@/lib/auth/auth";
import { getOutputPoList } from "@/lib/queries";
import { parseOutputSel } from "@/lib/output/outputSel";
import { dimsFromKey, dimsFromParams, dimsKey } from "@/lib/output/outputDims";

async function run(plant: string, startDate: string, endDate: string, period: string, metric: "fg" | "bulk", fdim: string, fval: string, dimsJson: string) {
  const sel = parseOutputSel(new URLSearchParams(fdim ? { fdim, fval } : {}));
  const dims = dimsFromKey(dimsJson); // dimsKey() is an array of {key, values}, not an OutputDims object
  const rows = await getOutputPoList({ plant, startDate, endDate, period: period || undefined }, metric, sel, dims);
  return { pos: rows };
}

const cached = unstable_cache(run, ["output-po-list-v4"], { revalidate: 3600, tags: ["kpi"] });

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
    console.error("output-po-list error:", err);
    return NextResponse.json({ error: "Query failed" }, { status: 500 });
  }
}
