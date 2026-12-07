import { Router, Request, Response } from 'express'
import { sendTeamsAlerts, generateAlertNarrative } from '@/lib/alerts/teams'
import { sendGraphAlerts } from '@/lib/graph/teams'
import { alertsFromKpi, type KPIAlert } from '@/lib/alerts'
import { getTeamsSettings, alertKey, filterUnsentKeys, markSent } from '@/lib/settings'
import type { RecipientConfig } from '@/lib/notifications/store'
import { sendAlertsToRecipients, dashboardUrl } from '@/lib/notifications/run'
import { getKpiSnapshot } from '@/lib/kpiData'

const router = Router()

router.post('/teams', async (req: Request, res: Response) => {
  const body = req.body as {
    alerts: KPIAlert[]
    plant?: string
    period?: string
    startDate?: string
    endDate?: string
    force?: boolean
  }

  if (!Array.isArray(body.alerts) || body.alerts.length === 0) {
    res.status(400).json({ error: 'No alerts to send' })
    return
  }

  const server = await getTeamsSettings()
  if (!server.enabled && server.recipients.length > 0) {
    res.json({ ok: true, sent: 0, reason: 'disabled' })
    return
  }

  const plant = body.plant || 'All Plant'
  const kpiNow = await getKpiSnapshot(plant, body.period ?? '', body.startDate ?? '', body.endDate ?? '').catch(() => undefined)
  const wanted = new Set(body.alerts.map((a) => a?.id))
  const serverAlerts: KPIAlert[] = kpiNow ? alertsFromKpi(kpiNow).filter((a) => wanted.has(a.id)) : []
  if (serverAlerts.length === 0) { res.json({ ok: true, sent: 0, reason: 'no-alerts' }); return }

  const recipients: RecipientConfig[] = server.enabled ? server.recipients : []

  if (recipients.length > 0) {
    const result = await sendAlertsToRecipients(serverAlerts, recipients, { plant, period: body.period, startDate: body.startDate, endDate: body.endDate, force: body.force })
    if (result.errors.length > 0) {
      res.status(result.sent.length > 0 ? 207 : 502).json({ error: result.errors.join('; '), sent: result.sent.length })
      return
    }
    res.json({ ok: true, sent: result.sent.length, reason: result.skipped })
    return
  }

  if (process.env.TEAMS_RECIPIENTS || process.env.TEAMS_WEBHOOK_URL) {
    let alerts = serverAlerts
    if (!body.force) {
      const fresh = new Set(await filterUnsentKeys(alerts.map((a) => alertKey('env', plant, a.id))))
      alerts = alerts.filter((a) => fresh.has(alertKey('env', plant, a.id)))
      if (alerts.length === 0) { res.json({ ok: true, sent: 0, reason: 'dedup' }); return }
    }
    const keys = alerts.map((a) => alertKey('env', plant, a.id))
    const narrative = kpiNow ? await generateAlertNarrative(alerts, kpiNow, { plant, period: body.period }) : undefined
    const opts = { plant, period: body.period, dashboardUrl: dashboardUrl(), kpi: kpiNow, narrative }

    if (process.env.TEAMS_RECIPIENTS) {
      const result = await sendGraphAlerts(alerts, opts)
      if (!result.ok) { res.status(result.sent > 0 ? 207 : 502).json({ error: result.errors.join('; '), sent: result.sent }); return }
      await markSent(keys)
      res.json({ ok: true, sent: result.sent })
      return
    }
    const result = await sendTeamsAlerts(alerts, opts)
    if (!result.ok) { res.status(502).json({ error: result.error }); return }
    await markSent(keys)
    res.json({ ok: true, sent: alerts.length })
    return
  }

  res.status(503).json({ error: 'Teams is not configured yet. Add recipients in Settings → Microsoft Teams.' })
})

router.post('/teams/test', async (req: Request, res: Response) => {
  try {
    const { type = 'alert', plant = 'All Plant', period, startDate, endDate } = req.body as Record<string, string>
    const { testTeamsSend } = await import('@/lib/notifications/run')
    const result = await (testTeamsSend as any)(type, { plant, period, startDate, endDate })
    res.json(result)
  } catch (e) {
    console.error('[notifications/teams/test]', (e as Error).message)
    res.status(500).json({ error: (e as Error).message })
  }
})

router.post('/test', async (req: Request, res: Response) => {
  try {
    const { sendTestEmail } = await import('@/lib/email')
    const result = await (sendTestEmail as any)(req.body)
    res.json(result)
  } catch (e) {
    console.error('[notifications/test]', (e as Error).message)
    res.status(500).json({ error: (e as Error).message })
  }
})

export default router
