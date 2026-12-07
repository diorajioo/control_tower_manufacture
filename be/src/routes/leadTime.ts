import { Router, Request, Response } from 'express'
import { prodToday, prodYearStart } from '@/lib/productionDay'
import { dimsFromParams } from '@/lib/leadTimeFilters'
import { LEAD_TIME_TARGET_DAYS } from '@/lib/leadTimeDefinition'
import {
  getLeadTimeAnalysisStats, getLeadTimeAnalysisWeekly, getLeadTimeProcessBreakdown,
  getLeadTimeComposition, getLeadTimeBoxPlot, getLeadTimeScatter, getLeadTimeOptions,
  getLeadTimePoList, getLeadTimeDistribution, getLeadTimeLines, getLeadTimeTrend,
  getLeadTimeStages,
} from '@/lib/queries'

const router = Router()

function prevPeriod(startDate: string, endDate: string) {
  const s = new Date(startDate), e = new Date(endDate)
  const prevEnd = new Date(s.getTime() - 86400000)
  const prevStart = new Date(prevEnd.getTime() - (e.getTime() - s.getTime()))
  const iso = (d: Date) => d.toISOString().split('T')[0]
  return { startDate: iso(prevStart), endDate: iso(prevEnd) }
}

const num = (v: unknown) => (v == null ? null : Number(Number(v).toFixed(3)))
const trend = (cur: number | null, prev: number | null) =>
  cur == null || !prev ? null : Number((((cur - prev) / Math.abs(prev)) * 100).toFixed(1))

router.get('/analysis', async (req: Request, res: Response) => {
  const sp = req.query as Record<string, string>
  const plant     = sp.plant     ?? 'All Plant'
  const startDate = sp.startDate ?? prodYearStart()
  const endDate   = sp.endDate   ?? prodToday()
  const period    = sp.period
  const scope     = sp.scope === 'released' ? 'released' : 'created'
  const metric    = sp.metric === 'nett' ? 'nett' : 'gross'
  try {
    const lt = dimsFromParams(new URLSearchParams(sp))
    const filters = { plant, startDate, endDate, period, lt }
    const prev = { plant, ...prevPeriod(startDate, endDate), lt }
    const [stats, prevStats, weekly, breakdown, comp, boxPlotRows] = await Promise.all([
      getLeadTimeAnalysisStats(filters, scope as 'created' | 'released'),
      getLeadTimeAnalysisStats(prev, scope as 'created' | 'released'),
      getLeadTimeAnalysisWeekly(filters, scope as 'created' | 'released'),
      getLeadTimeProcessBreakdown(filters, scope as 'created' | 'released'),
      getLeadTimeComposition(filters, { scope: scope as 'created' | 'released', metric: metric as 'gross' | 'nett' }),
      getLeadTimeBoxPlot(filters, scope as 'created' | 'released', metric as 'gross' | 'nett'),
    ])
    const block = (k: 'GROSS' | 'NETT') => {
      const s = stats as unknown as Record<string, unknown>
      const p = prevStats as unknown as Record<string, unknown>
      const avg = num(s?.[`${k}_AVG`])
      return { avg, median: num(s?.[`${k}_MEDIAN`]), p25: num(s?.[`${k}_P25`]), p75: num(s?.[`${k}_P75`]), p90: num(s?.[`${k}_P90`]), max: num(s?.[`${k}_MAX`]), poCount: Number(s?.[`${k}_N`] ?? 0), prevAvg: num(p?.[`${k}_AVG`]), trend: trend(avg, num(p?.[`${k}_AVG`])) }
    }
    res.json({
      targetDays: LEAD_TIME_TARGET_DAYS,
      gross: { ...block('GROSS'), onTimeCount: Number((stats as any)?.ONTIME ?? 0), atRiskCount: Number((stats as any)?.AT_RISK ?? 0), lateCount: Number((stats as any)?.LATE ?? 0) },
      nett: block('NETT'),
      weekly: (weekly as any[]).map((w) => ({ week: new Date(w.WEEK).toISOString().split('T')[0], gross: num(w.GROSS), nett: num(w.NETT) })),
      composition: { va: num((comp as any).va) ?? 0, nnva: num((comp as any).nnva) ?? 0, unva: num((comp as any).unva) ?? 0, wip: num((comp as any).wip) ?? 0 },
      activities: (breakdown as any[]).map((r) => ({ stage: r.STAGE, activity: r.ACTIVITY, sequence: r.SEQ == null ? null : Number(r.SEQ), gross: num(r.GROSS_DAYS) ?? 0, nett: num(r.NETT_DAYS) ?? 0 })).sort((a, b) => (a.sequence ?? 999) - (b.sequence ?? 999)),
      boxPlot: (boxPlotRows as any[]).map((r) => ({ stage: r.STAGE, poCount: Number(r.PO_COUNT), min: num(r.MIN_DAYS) ?? 0, p25: num(r.P25_DAYS) ?? 0, median: num(r.MEDIAN_DAYS) ?? 0, mean: num(r.MEAN_DAYS) ?? 0, p75: num(r.P75_DAYS) ?? 0, p90: num(r.P90_DAYS) ?? 0, max: num(r.MAX_DAYS) ?? 0 })),
    })
  } catch (e) {
    console.error('[lead-time/analysis]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

router.get('/distribution', async (req: Request, res: Response) => {
  const sp = req.query as Record<string, string>
  const plant = sp.plant ?? 'All Plant', startDate = sp.startDate ?? prodYearStart(), endDate = sp.endDate ?? prodToday()
  const scope = sp.scope === 'released' ? 'released' : 'created'
  const metric = sp.metric === 'nett' ? 'nett' : 'gross'
  try {
    const lt = dimsFromParams(new URLSearchParams(sp))
    res.json(await getLeadTimeDistribution({ plant, startDate, endDate, period: sp.period, lt }, scope as 'created' | 'released', metric as 'gross' | 'nett'))
  } catch (e) {
    console.error('[lead-time/distribution]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

router.get('/po-list', async (req: Request, res: Response) => {
  const sp = req.query as Record<string, string>
  const plant = sp.plant ?? 'All Plant', startDate = sp.startDate ?? prodYearStart(), endDate = sp.endDate ?? prodToday()
  const scope = sp.scope === 'released' ? 'released' : 'created'
  try {
    const lt = dimsFromParams(new URLSearchParams(sp))
    res.json(await getLeadTimePoList({ plant, startDate, endDate, period: sp.period, lt }, scope as 'created' | 'released', sp.bin ? Number(sp.bin) : undefined))
  } catch (e) {
    console.error('[lead-time/po-list]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

router.get('/lines', async (req: Request, res: Response) => {
  const sp = req.query as Record<string, string>
  const plant = sp.plant ?? 'All Plant', startDate = sp.startDate ?? prodYearStart(), endDate = sp.endDate ?? prodToday()
  const scope = sp.scope === 'released' ? 'released' : 'created'
  try {
    const lt = dimsFromParams(new URLSearchParams(sp))
    res.json(await getLeadTimeLines({ plant, startDate, endDate, period: sp.period, lt }, scope as 'created' | 'released'))
  } catch (e) {
    console.error('[lead-time/lines]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

router.get('/stages', async (req: Request, res: Response) => {
  const sp = req.query as Record<string, string>
  const plant = sp.plant ?? 'All Plant', startDate = sp.startDate ?? prodYearStart(), endDate = sp.endDate ?? prodToday()
  const basis = sp.basis === 'released' ? 'released' : 'created'
  try {
    res.json(await getLeadTimeStages({ plant, startDate, endDate, period: sp.period }, basis as 'created' | 'released'))
  } catch (e) {
    console.error('[lead-time/stages]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

router.get('/trend', async (req: Request, res: Response) => {
  const sp = req.query as Record<string, string>
  const plant = sp.plant ?? 'All Plant', startDate = sp.startDate ?? prodYearStart(), endDate = sp.endDate ?? prodToday()
  const scope = sp.scope === 'released' ? 'released' : 'created'
  const grain = sp.grain === 'month' ? 'month' : 'week'
  try {
    const lt = dimsFromParams(new URLSearchParams(sp))
    res.json(await getLeadTimeTrend({ plant, startDate, endDate, period: sp.period, lt }, scope as 'created' | 'released', grain as 'week' | 'month'))
  } catch (e) {
    console.error('[lead-time/trend]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

router.get('/charts', async (req: Request, res: Response) => {
  const sp = req.query as Record<string, string>
  const plant = sp.plant ?? 'All Plant', startDate = sp.startDate ?? prodYearStart(), endDate = sp.endDate ?? prodToday()
  const scope = sp.scope === 'released' ? 'released' : 'created'
  try {
    const lt = dimsFromParams(new URLSearchParams(sp))
    res.json(await getLeadTimeScatter({ plant, startDate, endDate, period: sp.period, lt }, scope as 'created' | 'released'))
  } catch (e) {
    console.error('[lead-time/charts]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

router.get('/scatter', async (req: Request, res: Response) => {
  const sp = req.query as Record<string, string>
  const plant = sp.plant ?? 'All Plant', startDate = sp.startDate ?? prodYearStart(), endDate = sp.endDate ?? prodToday()
  const scope = sp.scope === 'released' ? 'released' : 'created'
  try {
    const lt = dimsFromParams(new URLSearchParams(sp))
    res.json(await getLeadTimeScatter({ plant, startDate, endDate, period: sp.period, lt }, scope as 'created' | 'released'))
  } catch (e) {
    console.error('[lead-time/scatter]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

router.get('/options', async (req: Request, res: Response) => {
  const sp = req.query as Record<string, string>
  const plant = sp.plant ?? 'All Plant', startDate = sp.startDate ?? prodYearStart(), endDate = sp.endDate ?? prodToday()
  try {
    res.json(await getLeadTimeOptions({ plant, startDate, endDate, period: sp.period }))
  } catch (e) {
    console.error('[lead-time/options]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

router.get('/note', async (req: Request, res: Response) => {
  const sp = req.query as Record<string, string>
  const plant = sp.plant ?? 'All Plant', startDate = sp.startDate ?? prodYearStart(), endDate = sp.endDate ?? prodToday()
  try {
    const { getLeadTimeNote } = await import('@/lib/leadTimeNote')
    res.json(await getLeadTimeNote({ plant, startDate, endDate, period: sp.period }))
  } catch (e) {
    console.error('[lead-time/note]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

export default router