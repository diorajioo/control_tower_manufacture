import { Router, Request, Response } from 'express'
import { timingSafeEqual } from 'crypto'
import { runScheduledNotifications } from '@/lib/notifications/run'

const router = Router()

// Called by Kubernetes CronJob every 15 min (or Vercel Cron daily).
// Authenticates with Authorization: Bearer <CRON_SECRET>.
router.get('/notifications', async (req: Request, res: Response) => {
  const secret = process.env.CRON_SECRET
  if (!secret) { res.status(503).json({ error: 'CRON_SECRET is not set' }); return }

  const got  = Buffer.from(req.headers.authorization ?? '')
  const want = Buffer.from(`Bearer ${secret}`)
  if (got.length !== want.length || !timingSafeEqual(got, want)) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }

  const report = await runScheduledNotifications()
  if (report.errors.length > 0) console.error('[cron/notifications]', report.errors)
  res.status(report.errors.length > 0 && report.sent.length === 0 ? 502 : 200).json(report)
})

export default router
