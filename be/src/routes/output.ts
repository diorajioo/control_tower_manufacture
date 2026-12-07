import { Router, Request, Response } from 'express'
import { prodToday, prodYearStart } from '@/lib/productionDay'
import { getOutputPoList } from '@/lib/queries'

const router = Router()

router.get('/po-list', async (req: Request, res: Response) => {
  const sp = req.query as Record<string, string>
  const plant = sp.plant ?? 'All Plant'
  const startDate = sp.startDate ?? prodYearStart()
  const endDate = sp.endDate ?? prodToday()
  const mode = sp.mode === 'bulk' ? 'bulk' : 'fg'
  try {
    res.json(await getOutputPoList({ plant, startDate, endDate, period: sp.period }, mode as 'fg' | 'bulk'))
  } catch (e) {
    console.error('[output/po-list]', (e as Error).message)
    res.status(500).json({ error: 'query_failed' })
  }
})

export default router
