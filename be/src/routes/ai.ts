import { Router, Request, Response } from 'express'
import { getDeepSeekClient, isDeepSeekConfigured } from '@/lib/deepseek'
import { OUT_OF_SCOPE_NOTE } from '@/lib/aiScope'
import { KPI_RELATIONSHIPS, NARRATIVE_RULES, buildKpiContext } from '@/lib/kpiNarrative'
import { prodToday, prodYearStart } from '@/lib/productionDay'
import { getRiskScore } from '@/lib/riskScore'

const router = Router()

router.post('/ai-risks', async (req: Request, res: Response) => {
  if (!isDeepSeekConfigured()) {
    res.status(503).json({ error: 'DeepSeek not configured' })
    return
  }

  const { kpi, filters } = req.body as { kpi: unknown; filters: { plant: string; period: string } }

  const prompt = `You are a senior manufacturing analyst. Identify the top 3 risks and the 3 actions that address their root cause.
Use only Lead Time, Output and Productivity; ${OUT_OF_SCOPE_NOTE} Do not mention them.

KPI data — Plant: ${filters.plant}, Period: ${filters.period}
${buildKpiContext(kpi)}

${KPI_RELATIONSHIPS}

${NARRATIVE_RULES}

Rules:
- RISK desc: exactly 2 sentences. Sentence 1 = the fact with a number. Sentence 2 = the implication or mechanism.
- ACTION desc: 1–2 sentences. Sentence 1 = the concrete action. Sentence 2 = why it addresses the root cause (optional).
- No clause-chaining within a sentence. One idea per sentence.
- Only list a risk the data supports.
- TITLE = Title Case, max 4 words, no brackets.

Respond in English, EXACTLY in this format (no other text):
RISK:
1. [TITLE]: [2-sentence risk]
2. [TITLE]: [2-sentence risk]
3. [TITLE]: [2-sentence risk]

ACTION:
1. [TITLE]: [1–2-sentence action]
2. [TITLE]: [1–2-sentence action]
3. [TITLE]: [1–2-sentence action]`

  try {
    const client = getDeepSeekClient()
    const stream = await client.chat.completions.create({
      model: 'deepseek-chat',
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 500,
      temperature: 0.3,
      stream: true,
    })

    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.setHeader('Transfer-Encoding', 'chunked')

    for await (const chunk of stream) {
      const text = (chunk as any).choices?.[0]?.delta?.content ?? ''
      if (text) res.write(text)
    }
    res.end()
  } catch (err) {
    console.error('[ai-risks]', err)
    if (!res.headersSent) res.status(500).json({ error: 'AI analysis failed' })
  }
})

router.get('/risk-score', async (req: Request, res: Response) => {
  const { plant = 'All Plant', startDate = prodYearStart(), endDate = prodToday(), period = '' } = req.query as Record<string, string>
  try {
    res.json(await getRiskScore({ plant, startDate, endDate, period }))
  } catch (e) {
    console.error('[risk-score]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

export default router
