import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { unstable_cache } from "next/cache";
import { authOptions } from "@/lib/auth/auth";
import { draftYieldInsight } from "@/lib/yield/yieldInsightAI";

export const maxDuration = 30;

// Yield page → AI Summary + AI Risks & Recommendations of a tab (2026-12-14). The browser sends the facts the page
// computed in code (lib/yield/yieldInsight.ts); the AI turns them into text and every number it writes must be one of
// them, otherwise { insight: null } and the page keeps its code-written text. Cached per tab + facts (+ refresh nonce).

const cached = unstable_cache(draftYieldInsight, ["yield-insight-v1"], { revalidate: 3600, tags: ["kpi"] });
const TABS = ["overview", "upstream", "downstream"];

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { tab?: string; lines?: unknown; nonce?: unknown } | null;
  const lines = Array.isArray(body?.lines) ? body!.lines.filter((l): l is string => typeof l === "string").slice(0, 20).map((l) => l.slice(0, 300)) : [];
  if (!body?.tab || !TABS.includes(body.tab) || lines.length === 0) return NextResponse.json({ insight: null });
  const nonce = typeof body.nonce === "number" ? body.nonce : 0;
  try {
    return NextResponse.json({ insight: await cached(JSON.stringify({ tab: body.tab, lines, nonce })) });
  } catch (e) {
    console.error("[yield/insight] failed:", (e as Error).message);
    return NextResponse.json({ insight: null });
  }
}
