import { type NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth/auth";
import { withBase } from "@/lib/basePath";
import { getOEELossAnatomy } from "@/lib/queries/quality";
import { unstable_cache } from "next/cache";

export const dynamic = "force-dynamic";

function cachedAnatomy(plant: string, startDate: string, endDate: string, period: string) {
  return unstable_cache(
    async () => {
      const rows = await getOEELossAnatomy({ plant, startDate, endDate, period });
      const performance = rows
        .filter((r) => r.component === "Performance")
        .map((r) => ({ label: r.parentIssue, hours: r.hours }));
      const availability = rows
        .filter((r) => r.component === "Loading")
        .map((r) => ({ label: r.parentIssue, hours: r.hours }));
      return { performance, availability };
    },
    ["oee-anatomy-v1", plant, startDate, endDate, period],
    { revalidate: 3600 },
  )();
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.redirect(withBase("/login"));

  const sp = req.nextUrl.searchParams;
  const plant     = sp.get("plant")     ?? "All Plant";
  const startDate = sp.get("startDate") ?? "";
  const endDate   = sp.get("endDate")   ?? "";
  const period    = sp.get("period")    ?? "";

  try {
    const data = await cachedAnatomy(plant, startDate, endDate, period);
    return NextResponse.json(data);
  } catch (e) {
    console.error("[oee/anatomy]", e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
