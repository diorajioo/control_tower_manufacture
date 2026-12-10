import { NextRequest, NextResponse } from "next/server";
import { prodToday } from "@/lib/kpi/productionDay";
import { getServerSession } from "next-auth";
import { unstable_cache } from "next/cache";
import { authOptions } from "@/lib/auth/auth";
import { getYieldOrders, YIELD_ORDERS_EXPORT_MAX, YIELD_ORDERS_PAGE, type YieldOrderRow } from "@/lib/queries";
import { LOSS_REASONS, parsePick, parseYieldDims, type YieldStage } from "@/lib/yield/yieldFilters";

// Yield page → order list: one page (50 orders) sorted by loss, or format=csv for every order in the filters
// (max 50,000). Follows the header filters, the Yield filter card, the tab's cross-filter pick
// (pdim / pval / pstart / pend), the search box (q) and the sort (sort / dir).
async function run(
  stage: YieldStage, plant: string, startDate: string, endDate: string, period: string,
  orderType: string, source: string, mrp: string, line: string, packingType: string,
  pdim: string, pval: string, pstart: string, pend: string,
  page: number, size: number, q: string, sort: string, dir: string,
) {
  const pick = parsePick(new URLSearchParams({ pdim, pval, pstart, pend }));
  return getYieldOrders(
    { plant, startDate, endDate, period: period || undefined }, stage,
    { orderType, source, mrp, line, packingType }, pick,
    { page, size, q, sort, dir: dir === "asc" ? "asc" : "desc" },
  );
}

const cached = unstable_cache(run, ["yield-orders-v2"], { revalidate: 3600, tags: ["kpi"] });

const csvCell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  // Quote everything that could break a row; neutralise spreadsheet formulas
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

function toCsv(stage: YieldStage, rows: YieldOrderRow[]) {
  const reasons = LOSS_REASONS[stage];
  const head = [
    stage === "upstream" ? "PO" : "PO FG", "Material number", "Material", "Batch", ...(stage === "downstream" ? ["Packing type", "MRP controller"] : []),
    "Line", "Plant", "Order type", "Finish", "Consumption source", "Consumption (kg)",
    stage === "upstream" ? "Delivered (kg)" : "Delivered (pcs)", ...(stage === "downstream" ? ["Reject (pcs)", "Overfill (g/pc)"] : []),
    ...reasons.map((r) => `${r.label} (kg)`), "Loss (kg)", "Loss rate (%)", "Flags",
  ];
  const lines = rows.map((r) => [
    r.po, r.matNo, r.matName, r.batch, ...(stage === "downstream" ? [r.flow, r.brand] : []),
    r.line, r.plant, r.orderType, r.finish, r.source, r.inKg.toFixed(3),
    stage === "upstream" ? r.deliveredKg.toFixed(3) : r.deliveredPcs, ...(stage === "downstream" ? [r.rejectPcs, r.overfillGPerPc?.toFixed(2) ?? ""] : []),
    ...reasons.map((x) => (r.reasons[x.key] ?? 0).toFixed(3)), r.lossKg.toFixed(3), r.ratePct?.toFixed(2) ?? "", r.flags.join("; "),
  ].map(csvCell).join(","));
  return [head.map(csvCell).join(","), ...lines].join("\n");
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  const startDate = sp.get("startDate") ?? prodToday();
  const stage: YieldStage = sp.get("stage") === "downstream" ? "downstream" : "upstream";
  const d = parseYieldDims(sp);
  const csv = sp.get("format") === "csv";
  const page = csv ? 0 : Math.max(0, Number(sp.get("page")) || 0);
  try {
    const args: Parameters<typeof run> = [
      stage, sp.get("plant") ?? "All Plant", startDate, sp.get("endDate") ?? startDate, sp.get("period") ?? "",
      d.orderType ?? "", d.source ?? "", stage === "downstream" ? d.mrp ?? "" : "", d.line ?? "",
      stage === "downstream" ? d.packingType ?? "" : "",
      sp.get("pdim") ?? "", sp.get("pval") ?? "", sp.get("pstart") ?? "", sp.get("pend") ?? "",
      page, csv ? YIELD_ORDERS_EXPORT_MAX : YIELD_ORDERS_PAGE, (sp.get("q") ?? "").slice(0, 60), sp.get("sort") ?? "loss", sp.get("dir") ?? "desc",
    ];
    // The full export is far above the 2 MB data-cache entry limit — run it uncached
    const res = csv ? await run(...args) : await cached(...args);
    if (!csv) return NextResponse.json(res);
    return new NextResponse(toCsv(stage, res.orders), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="yield-${stage}-orders-${startDate}_${sp.get("endDate") ?? startDate}.csv"`,
      },
    });
  } catch (err) {
    console.error("yield-orders error:", err);
    return NextResponse.json({ error: "Query failed" }, { status: 500 });
  }
}
