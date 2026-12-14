import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { unstable_cache } from "next/cache";
import { authOptions } from "@/lib/auth/auth";
import { getYieldOptions } from "@/lib/queries";

// Yield page → values for the Yield filter card (order type, consumption source, line, packing type, SKU group, FG product attributes).
const cached = unstable_cache(() => getYieldOptions(), ["yield-options-v4"], { revalidate: 3600, tags: ["kpi"] });

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await cached());
  } catch (err) {
    console.error("yield-options error:", err);
    return NextResponse.json({ orderTypes: [], sources: [], mrps: [], lines: [], packingTypes: [], skuGroups: [], products: {}, upOrderTypes: [], dnOrderTypes: [], upSources: [], dnSources: [] });
  }
}
