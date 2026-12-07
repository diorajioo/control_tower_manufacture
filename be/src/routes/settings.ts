import { Router, Request, Response } from 'express'
import { envAdmins, getAccess, isAdmin, saveAccess } from '@/lib/access'
import { storeBackend } from '@/lib/notifications/store'
import type { AccessState } from '@/lib/access'

const router = Router()

function getEmail(req: Request): string {
  return (req as any).user?.email ?? ''
}

async function requireAdmin(req: Request, res: Response): Promise<boolean> {
  const email = getEmail(req)
  if (!(await isAdmin(email))) {
    res.status(403).json({ error: 'Forbidden' })
    return false
  }
  return true
}

const viewAccess = (s: AccessState) => ({
  ...s,
  envAdmins: envAdmins(),
  persistent: !(process.env.VERCEL && storeBackend() === 'file'),
})

router.get('/access', async (req: Request, res: Response) => {
  if (!(await requireAdmin(req, res))) return
  res.json(viewAccess(await getAccess(true)))
})

router.put('/access', async (req: Request, res: Response) => {
  if (!(await requireAdmin(req, res))) return
  const body = req.body as { mode?: unknown; users?: unknown; admins?: unknown } | null
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((e): e is string => typeof e === 'string') : [])
  try {
    const saved = await saveAccess({ mode: body?.mode === 'list' ? 'list' : 'everyone', users: list(body?.users), admins: list(body?.admins) }, getEmail(req))
    res.json(viewAccess(saved))
  } catch (err) {
    console.error('[settings/access]', err)
    const busy = err instanceof Error && /precondition failed/i.test(err.message)
    res.status(500).json({ error: busy ? 'Someone else changed the access list at the same moment. Reload and try again.' : 'Could not store the change. Try again in a minute.' })
  }
})

router.get('/data-source', async (_req: Request, res: Response) => {
  try {
    const { executeQuery } = await import('@/lib/db')
    const source = process.env.DATA_SOURCE ?? 'snowflake'
    await executeQuery('SELECT 1', [])
    res.json({ source, connected: true })
  } catch (e) {
    res.json({ source: process.env.DATA_SOURCE ?? 'snowflake', connected: false, error: (e as Error).message })
  }
})

router.get('/teams', async (_req: Request, res: Response) => {
  try {
    const { getTeamsSettings } = await import('@/lib/settings')
    res.json(await getTeamsSettings())
  } catch (e) {
    res.status(500).json({ error: (e as Error).message })
  }
})

router.put('/teams', async (req: Request, res: Response) => {
  try {
    const { saveTeamsSettings } = await import('@/lib/settings')
    res.json(await saveTeamsSettings(req.body))
  } catch (e) {
    res.status(500).json({ error: (e as Error).message })
  }
})

router.post('/teams/sender', async (req: Request, res: Response) => {
  try {
    const { connectSender } = await import('@/lib/settings')
    res.json(await (connectSender as any)(req.body))
  } catch (e) {
    res.status(500).json({ error: (e as Error).message })
  }
})

router.delete('/teams/sender', async (_req: Request, res: Response) => {
  try {
    const { disconnectSender } = await import('@/lib/settings')
    res.json(await (disconnectSender as any)())
  } catch (e) {
    res.status(500).json({ error: (e as Error).message })
  }
})

export default router
