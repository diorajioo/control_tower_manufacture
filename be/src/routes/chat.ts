import { Router, Request, Response } from 'express'
import { chatLimiter } from '../middleware/rateLimit'
import { getClientForModel, isAIModelUnavailable, buildChatModelPriority } from '@/lib/ai-provider'
import { isValidModelId } from '@/lib/ai-models'
import { routeModel } from '@/lib/agent-router'
import { buildSystemPrompt, type KPISnapshot } from '@/lib/diagnostic-prompt'
import { executeQuery } from '@/lib/db'
import { AI_KPI_TYPES, AI_TREND_TYPES } from '@/lib/aiScope'
import { stageLabel } from '@/lib/leadTimeStages'
import { LEAD_TIME_START_SQL, NDC_RECEIVED_AT_SQL } from '@/lib/leadTimeDefinition'
import { LT_TABLE, E2E_ROW_SQL, E2E_VALID_SQL, getLeadTimeAnalysisStats, getLeadTimeProcessBreakdown } from '@/lib/queries'
import { prodDate, prodToday, prodYearStart } from '@/lib/productionDay'
import type OpenAI from 'openai'

const router = Router()

type ChatMessage = {
  role: 'user' | 'assistant' | 'system' | 'tool'
  content: string
  tool_call_id?: string
  tool_calls?: any[]
}

const TOOLS: OpenAI.Chat.ChatCompletionTool[] = [
  {
    type: 'function',
    function: {
      name: 'get_kpi_data',
      description: 'Fetch manufacturing KPI values from Snowflake for a given period and plant.',
      parameters: {
        type: 'object',
        properties: {
          kpi_type: { type: 'string', enum: AI_KPI_TYPES, description: 'KPI type to fetch' },
          start_date: { type: 'string', description: 'Format YYYY-MM-DD' },
          end_date:   { type: 'string', description: 'Format YYYY-MM-DD' },
          plant:      { type: 'string', description: "Plant name or 'All Plant'" },
        },
        required: ['kpi_type'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_weekly_trend',
      description: 'Fetch weekly trend data for a KPI.',
      parameters: {
        type: 'object',
        properties: {
          kpi_type: { type: 'string', enum: AI_TREND_TYPES },
          start_date: { type: 'string' },
          end_date:   { type: 'string' },
          plant:      { type: 'string' },
        },
        required: ['kpi_type'],
      },
    },
  },
]

function validateDate(d?: string): string | undefined {
  if (!d) return undefined
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return undefined
  const ts = Date.parse(d)
  if (isNaN(ts)) return undefined
  const date = new Date(ts)
  if (date > new Date() || date.getFullYear() < 2020) return undefined
  return d
}

function sanitizePlant(p?: string): string {
  if (!p || p === 'All Plant') return ''
  return p.replace(/[^A-Za-z0-9 \-]/g, '').trim().slice(0, 64)
}

async function executeGetKpiData(args: { kpi_type: string; start_date?: string; end_date?: string; plant?: string }): Promise<string> {
  const startDate = validateDate(args.start_date) ?? prodYearStart()
  const endDate   = validateDate(args.end_date)   ?? prodToday()
  const plant     = sanitizePlant(args.plant)
  const dateBinds = [startDate, endDate] as unknown[]
  const withPlant = plant ? [...dateBinds, plant] : dateBinds
  const pf = plant ? 'AND PLANT = ?' : ''
  if (!AI_KPI_TYPES.includes(args.kpi_type)) return JSON.stringify({ error: 'KPI not available yet on the dashboard' })

  try {
    let rows: unknown[]
    switch (args.kpi_type) {
      case 'lead_time': {
        const st = await getLeadTimeAnalysisStats({ plant: plant || 'All Plant', startDate, endDate })
        rows = [{ AVG_GROSS_DAYS: (st as any)?.GROSS_AVG ?? null, AVG_NETT_DAYS: (st as any)?.NETT_AVG ?? null, TOTAL_PO: Number((st as any)?.GROSS_N ?? 0) }]
        break
      }
      case 'lead_time_by_stage': {
        const acts = await getLeadTimeProcessBreakdown({ plant: plant || 'All Plant', startDate, endDate })
        const byStage = new Map<string, { gross: number; nett: number }>()
        for (const a of acts as any[]) {
          const x = byStage.get(a.STAGE) ?? { gross: 0, nett: 0 }
          x.gross += Number(a.GROSS_DAYS ?? 0); x.nett += Number(a.NETT_DAYS ?? 0)
          byStage.set(a.STAGE, x)
        }
        rows = [...byStage].sort((a, b) => b[1].gross - a[1].gross)
          .map(([pos, v]) => ({ STAGE: stageLabel(pos), POSITION: pos, GROSS_DAYS_PER_PO: Number(v.gross.toFixed(2)), NETT_DAYS_PER_PO: Number(v.nett.toFixed(2)) }))
        break
      }
      case 'bulk_loss':
        rows = await executeQuery(`SELECT SUM(BULK_LOSS_QUANTITY) AS BULK_LOSS_KG, SUM(THEORETICAL_QUANTITY) AS THEORETICAL_KG, SUM(BULK_LOSS_QUANTITY)/NULLIF(SUM(THEORETICAL_QUANTITY),0)*100 AS BULK_LOSS_PCT FROM DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_OLAH_SAP WHERE CORRECTION_DATE BETWEEN ? AND ?`, dateBinds)
        break
      case 'output_fg':
        rows = await executeQuery(`SELECT SUM(QUANTITY) AS TOTAL_FG_PCS FROM DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_FG_SAP WHERE CORRECTION_DATE BETWEEN ? AND ?`, dateBinds)
        break
      case 'output_bulk':
        rows = await executeQuery(`SELECT SUM(REALIZATION_QUANTITY) AS TOTAL_BULK_KG FROM DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_OLAH_SAP WHERE CORRECTION_DATE BETWEEN ? AND ?`, dateBinds)
        break
      default:
        rows = await executeQuery(`SELECT 1 AS placeholder`, [])
    }
    return JSON.stringify({ kpi: args.kpi_type, period: `${startDate} to ${endDate}`, plant: plant || 'All Plant', data: rows })
  } catch (err) {
    return JSON.stringify({ error: 'Query failed. Please try again.' })
  }
}

async function executeGetWeeklyTrend(args: { kpi_type: string; start_date?: string; end_date?: string; plant?: string }): Promise<string> {
  const startDate = validateDate(args.start_date) ?? prodYearStart()
  const endDate   = validateDate(args.end_date)   ?? prodToday()
  const plant     = sanitizePlant(args.plant)
  const pf        = plant ? 'AND PLANT = ?' : ''
  const binds: unknown[] = [startDate, endDate, ...(plant ? [plant] : [])]

  const queryMap: Record<string, string> = {
    leadtime: `SELECT WEEK, PLANT, AVG(po_days) AS KPI_VALUE FROM (SELECT PROCESS_ORDER_FG, DATE_TRUNC('week', ${prodDate('PO_FG_DONE_DATE')}) AS WEEK, PLANT, DATEDIFF('minute', ${LEAD_TIME_START_SQL}, ${NDC_RECEIVED_AT_SQL})/1440.0 AS po_days FROM ${LT_TABLE} WHERE ${prodDate('PO_FG_DONE_DATE')} BETWEEN ? AND ? ${pf} GROUP BY PROCESS_ORDER_FG, WEEK, PLANT HAVING ${LEAD_TIME_START_SQL} IS NOT NULL AND ${NDC_RECEIVED_AT_SQL} IS NOT NULL) sub GROUP BY WEEK, PLANT ORDER BY WEEK`,
    e2e: `SELECT WEEK, PLANT, AVG(po_prod) AS KPI_VALUE FROM (SELECT PROCESS_ORDER_FG, DATE_TRUNC('week', ${prodDate('KEMAS_COMPLETED_AT')}) AS WEEK, PLANT, AVG(${E2E_ROW_SQL}) AS po_prod FROM MIGRATION.CONTROL_TOWER.CT_MANUF_E2E WHERE ${prodDate('KEMAS_COMPLETED_AT')} BETWEEN ? AND ? ${pf} AND ${E2E_VALID_SQL} GROUP BY PROCESS_ORDER_FG, WEEK, PLANT) sub GROUP BY WEEK, PLANT ORDER BY WEEK`,
    output: `SELECT WEEK, PLANT, SUM(po_fg) AS KPI_VALUE FROM (SELECT PROCESS_ORDER_FG, DATE_TRUNC('week', ${prodDate('PO_FG_DONE_DATE')}) AS WEEK, PLANT, SUM(RELEASE_FG) AS po_fg FROM MIGRATION.CONTROL_TOWER.CT_MANUF_TRENDS WHERE ${prodDate('PO_FG_DONE_DATE')} BETWEEN ? AND ? ${pf} GROUP BY PROCESS_ORDER_FG, WEEK, PLANT) sub GROUP BY WEEK, PLANT ORDER BY WEEK`,
  }

  const sql = AI_TREND_TYPES.includes(args.kpi_type) ? queryMap[args.kpi_type] : undefined
  if (!sql) return JSON.stringify({ error: 'Unrecognized trend kpi_type' })
  try {
    const rows = await executeQuery(sql, binds)
    return JSON.stringify({ kpi: args.kpi_type, period: `${startDate} to ${endDate}`, plant: plant || 'All Plant', trend: rows })
  } catch {
    return JSON.stringify({ error: 'Trend query failed.' })
  }
}

async function dispatchTool(name: string, args: Record<string, unknown>): Promise<string> {
  if (name === 'get_kpi_data')    return executeGetKpiData(args as any)
  if (name === 'get_weekly_trend') return executeGetWeeklyTrend(args as any)
  return JSON.stringify({ error: `Unknown tool '${name}'` })
}

async function callCompletion(modelId: string, params: Record<string, any>): Promise<any> {
  const client = getClientForModel(modelId)
  return (client as any).chat.completions.create({ model: modelId, ...params })
}

router.post('/chat', chatLimiter, async (req: Request, res: Response) => {
  const hasDeepSeek = !!process.env.DEEPSEEK_API_KEY
  const hasGroq     = !!process.env.GROQ_API_KEY
  if (!hasDeepSeek && !hasGroq) {
    res.status(503).json({ error: 'No AI API key configured' })
    return
  }

  const { messages, context, model: requestedModel, kpiSnapshot, kpi, alerts } = req.body as {
    messages: { role: 'user' | 'assistant'; content: string }[]
    context?: { plant?: string; startDate?: string; endDate?: string; period?: string }
    model?: string
    kpiSnapshot?: KPISnapshot
    kpi?: unknown
    alerts?: { severity: string; kpi: string; message: string }[]
  }

  const latestUserMessage = [...(messages ?? [])].reverse().find((m) => m.role === 'user')?.content ?? ''
  const agentRoute = routeModel(latestUserMessage)
  const resolvedModel = agentRoute.complexity === 'complex'
    ? agentRoute.modelId
    : (requestedModel && isValidModelId(requestedModel) ? requestedModel : agentRoute.modelId)

  const systemPrompt = buildSystemPrompt({ plant: context?.plant, startDate: context?.startDate, endDate: context?.endDate, period: context?.period, kpiSnapshot, kpi, alerts })

  const allMessages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    ...(Array.isArray(messages) ? messages : [])
      .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string')
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) })),
  ]

  const MAX_TOOL_ROUNDS = 3
  const chatModelPriority = buildChatModelPriority(resolvedModel)
  let selectedModel = chatModelPriority[0]
  let modelResolved = false

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      let response: any = null

      if (!modelResolved) {
        let lastErr: unknown
        for (const modelId of chatModelPriority) {
          try {
            response = await callCompletion(modelId, { messages: allMessages, tools: TOOLS, tool_choice: 'auto', max_tokens: 2000, temperature: 0.3 })
            selectedModel = modelId
            modelResolved = true
            break
          } catch (err) {
            if (isAIModelUnavailable(err)) { lastErr = err; continue }
            throw err
          }
        }
        if (!response) {
          const msg = lastErr instanceof Error ? lastErr.message : 'No AI model available'
          res.status(503).json({ error: msg })
          return
        }
      } else {
        response = await callCompletion(selectedModel, { messages: allMessages, tools: TOOLS, tool_choice: 'auto', max_tokens: 2000, temperature: 0.3 })
      }

      const choice = response.choices[0]
      const msg = choice.message
      if (choice.finish_reason !== 'tool_calls' || !msg.tool_calls?.length) break

      allMessages.push({ role: 'assistant', content: msg.content ?? '', tool_calls: msg.tool_calls })
      for (const toolCall of msg.tool_calls) {
        const args = JSON.parse(toolCall.function.arguments ?? '{}') as Record<string, unknown>
        const result = await dispatchTool(toolCall.function.name, args)
        allMessages.push({ role: 'tool', tool_call_id: toolCall.id, content: result })
      }
    }

    const finalStream = await callCompletion(selectedModel, { messages: allMessages, max_tokens: 3000, temperature: 0.3, stream: true })

    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.setHeader('Transfer-Encoding', 'chunked')

    for await (const chunk of finalStream) {
      const text = (chunk as any).choices?.[0]?.delta?.content ?? ''
      if (text) res.write(text)
    }
    res.end()

  } catch (err) {
    console.error('[chat] error:', err)
    if (!res.headersSent) res.status(500).json({ error: 'AI chat failed.' })
  }
})

export default router
