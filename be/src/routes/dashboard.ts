import { Router, Request, Response } from 'express'
import { summaryLimiter } from '../middleware/rateLimit'
import { prodToday, prodYearStart } from '@/lib/productionDay'
import { getKpiSnapshot } from '@/lib/kpiData'

const router = Router()

router.get('/kpi', async (req: Request, res: Response) => {
  const { plant = 'All Plant', startDate = '2024-01-01', endDate = prodToday(), period = '' } = req.query as Record<string, string>
  try {
    res.json(await getKpiSnapshot(plant, period, startDate, endDate))
  } catch (e) {
    console.error('[dashboard/kpi]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

router.get('/plants', async (_req: Request, res: Response) => {
  try {
    const { getPlants } = await import('@/lib/queries')
    res.json(await getPlants())
  } catch (e) {
    console.error('[dashboard/plants]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

router.get('/etl', async (_req: Request, res: Response) => {
  try {
    const { getEtlTimestamp } = await import('@/lib/queries')
    res.json({ timestamp: await getEtlTimestamp() })
  } catch (e) {
    console.error('[dashboard/etl]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

router.get('/summary', summaryLimiter, async (req: Request, res: Response) => {
  const { plant = 'All Plant', startDate = prodYearStart(), endDate = prodToday(), period = '' } = req.query as Record<string, string>
  try {
    const { getKpiSummary } = await import('@/lib/kpiNarrative')
    const snapshot = await getKpiSnapshot(plant, period, startDate, endDate)
    res.json(await getKpiSummary(snapshot, { plant, startDate, endDate, period }))
  } catch (e) {
    console.error('[dashboard/summary]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

router.get('/trends', async (req: Request, res: Response) => {
  const {
    plant = 'All Plant', startDate = prodYearStart(), endDate = prodToday(), period = '',
    kpiType = 'leadtime', grain = 'week', outputMode = 'fg',
  } = req.query as Record<string, string>
  try {
    const { getTrendData } = await import('@/lib/queries')
    res.json(await getTrendData({ plant, startDate, endDate, period, kpiType, grain, outputMode }))
  } catch (e) {
    console.error('[dashboard/trends]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

router.get('/output-stats', async (req: Request, res: Response) => {
  const { plant = 'All Plant', startDate = prodYearStart(), endDate = prodToday(), period = '' } = req.query as Record<string, string>
  try {
    const { getOutputStats } = await import('@/lib/queries')
    res.json(await getOutputStats({ plant, startDate, endDate, period }))
  } catch (e) {
    console.error('[dashboard/output-stats]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

router.get('/output-bulk-trend', async (req: Request, res: Response) => {
  const { plant = 'All Plant', startDate = prodYearStart(), endDate = prodToday(), period = '', grain = 'week' } = req.query as Record<string, string>
  try {
    const { getBulkOutputTrend } = await import('@/lib/queries')
    res.json(await getBulkOutputTrend({ plant, startDate, endDate, period, grain }))
  } catch (e) {
    console.error('[dashboard/output-bulk-trend]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

router.get('/output-line', async (req: Request, res: Response) => {
  const { plant = 'All Plant', startDate = prodYearStart(), endDate = prodToday(), period = '', mode = 'fg' } = req.query as Record<string, string>
  try {
    const { getOutputByLine } = await import('@/lib/queries')
    res.json(await getOutputByLine({ plant, startDate, endDate, period, mode }))
  } catch (e) {
    console.error('[dashboard/output-line]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

router.get('/output-mix', async (req: Request, res: Response) => {
  const { plant = 'All Plant', startDate = prodYearStart(), endDate = prodToday(), period = '', mode = 'fg' } = req.query as Record<string, string>
  try {
    const { getOutputMix } = await import('@/lib/queries')
    res.json(await getOutputMix({ plant, startDate, endDate, period, mode }))
  } catch (e) {
    console.error('[dashboard/output-mix]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

export default router