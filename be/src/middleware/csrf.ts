import { Request, Response, NextFunction } from 'express'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export function csrfMiddleware(req: Request, res: Response, next: NextFunction) {
  if (SAFE_METHODS.has(req.method)) return next()

  const origin = req.headers.origin ?? ''
  const host = (req.headers['x-forwarded-host'] ?? req.headers.host) as string

  if (!origin) {
    res.status(403).json({ error: 'Missing Origin header' })
    return
  }

  try {
    const originHost = new URL(origin).host
    if (originHost !== host) {
      res.status(403).json({ error: 'CSRF check failed' })
      return
    }
  } catch {
    res.status(403).json({ error: 'Invalid Origin header' })
    return
  }

  next()
}