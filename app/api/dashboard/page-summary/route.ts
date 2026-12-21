import { type NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth/auth";
import { complete } from "@/lib/ai/aiComplete";

const SYSTEM: Record<string, string> = {
  leadtime: `You are a senior Manufacturing Intelligence analyst writing a 3-sentence AI summary for the Lead Time page of a pharmaceutical manufacturing dashboard.

Task: write exactly 3 sentences (one paragraph) about the lead time data.
Rules:
- Sentence 1 — current lead time vs target: state the gross lead time, the target, and whether it is on or off track.
- Sentence 2 — biggest stage driver: name the stage that takes the most time and explain its share of gross lead time.
- Sentence 3 — business impact and one concrete action on the root cause.
- Professional English. No bullet points, no headings. Under 120 words total.
- Copy numbers EXACTLY as given in Facts, with their units. Use no other numbers.
- Do not invent causes, plant names, or values not in Facts.`,

  output: `You are a senior Manufacturing Intelligence analyst writing a 3-sentence AI summary for the Output page of a pharmaceutical manufacturing dashboard.

Task: write exactly 3 sentences (one paragraph) about the output data.
Rules:
- Sentence 1 — Released FG (pcs) and Bulk output (kg) this period vs prior period.
- Sentence 2 — the top contributing plant(s) and their share of network output.
- Sentence 3 — one insight or recommended action based on the data.
- Professional English. No bullet points, no headings. Under 120 words total.
- Copy numbers EXACTLY as given in Facts, with their units. Use no other numbers.
- Do not invent causes, plant names, or values not in Facts.`,
};

function numbersAllowed(text: string, facts: string[]): boolean {
  const toNums = (s: string) => (s.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((v) => Number(v.replace(/,/g, "")));
  const allowed = facts.flatMap(toNums);
  return toNums(text).every((n) => allowed.some((a) => Math.abs(a - n) < 0.01));
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ text: null }, { status: 401 });

  let body: { page?: string; lines?: string[] };
  try { body = await req.json(); } catch { return NextResponse.json({ text: null }); }

  const { page, lines } = body;
  const system = page ? SYSTEM[page] : undefined;
  if (!system || !Array.isArray(lines) || lines.length === 0) {
    return NextResponse.json({ text: null });
  }

  const text = await complete(system, `Facts:\n${lines.map((l) => `- ${l}`).join("\n")}\n\nWrite the summary:`);
  if (!text || !numbersAllowed(text, lines)) return NextResponse.json({ text: null });

  return NextResponse.json({ text });
}
