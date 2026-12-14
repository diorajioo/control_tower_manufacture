// Yield page AI Summary + AI Risks & Recommendations — AI draft with a number guard (CLAUDE.md → Lead Time card note
// pattern). The facts come from lib/yield/yieldInsight.ts (computed in code); the AI may only use their numbers.
// Any other number, a malformed answer or no AI → null, and the page keeps the code-written text.

import { complete } from "@/lib/ai/aiComplete";
import type { InsightTab, YieldAction, YieldInsight, YieldRisk } from "@/lib/yield/yieldInsight";

const TAB_SCOPE: Record<InsightTab, string> = {
  overview: "bulk loss across both stages: processing (upstream, SFG bulk orders) and packing (downstream, FG orders)",
  upstream: "bulk loss in processing (upstream, SFG bulk orders)",
  downstream: "bulk loss in packing (downstream, FG orders, DIRECT and REFILL)",
};

const prompt = (tab: InsightTab) => `You write the AI panel of a manufacturing dashboard for plant and operations managers, about ${TAB_SCOPE[tab]}.
Answer with JSON only, no markdown, in this shape:
{"summary": "...", "risks": [{"title": "...", "desc": "...", "level": "warn" | "info"}], "actions": [{"title": "...", "desc": "..."}]}
Rules:
- summary: 3 to 4 sentences, at most 75 words: the level vs the target, where the loss sits, the largest driver, one data caveat.
- risks: exactly 3; title at most 5 words; desc one sentence at most 25 words. "warn" for loss problems, "info" for data gaps.
- actions: exactly 3; title at most 6 words, starting with a verb; desc one sentence at most 25 words, concrete and owned (Factory, IT SAP, IT FRO).
- Plain English, no emoji, no numbering in titles.
- Copy numbers exactly as written in Facts, with their unit; use no other numbers and do not compute new ones.
- Do not invent causes, products, lines or people that are not in Facts.`;

/** Every number in the texts must appear in the facts (commas ignored, ±0.005). */
function numbersAllowed(texts: string[], facts: string[]): boolean {
  const toNums = (s: string) => (s.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((v) => Number(v.replace(/,/g, "")));
  const allowed = facts.flatMap(toNums);
  return texts.flatMap(toNums).every((n) => allowed.some((a) => Math.abs(a - n) < 0.005));
}

const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.length <= max ? v.trim() : null);

export async function draftYieldInsight(key: string): Promise<YieldInsight | null> {
  const { tab, lines } = JSON.parse(key) as { tab: InsightTab; lines: string[] };
  const text = await complete(prompt(tab), `Facts:\n${lines.map((l) => `- ${l}`).join("\n")}\n\nWrite the JSON:`);
  if (!text) return null;
  let raw: { summary?: unknown; risks?: unknown; actions?: unknown };
  try {
    raw = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  } catch {
    return null;
  }
  const summary = str(raw.summary, 700);
  const risks = (Array.isArray(raw.risks) ? raw.risks : []).slice(0, 3).map((r: Record<string, unknown>) => ({
    title: str(r?.title, 60), desc: str(r?.desc, 260), level: r?.level === "info" ? "info" : "warn",
  }));
  const actions = (Array.isArray(raw.actions) ? raw.actions : []).slice(0, 3).map((a: Record<string, unknown>) => ({
    title: str(a?.title, 70), desc: str(a?.desc, 260),
  }));
  if (!summary || risks.length === 0 || actions.length === 0) return null;
  if (risks.some((r) => !r.title || !r.desc) || actions.some((a) => !a.title || !a.desc)) return null;
  const all = [summary, ...risks.flatMap((r) => [r.title!, r.desc!]), ...actions.flatMap((a) => [a.title!, a.desc!])];
  if (!numbersAllowed(all, lines)) return null;
  return { summary, risks: risks as YieldRisk[], actions: actions as YieldAction[] };
}
