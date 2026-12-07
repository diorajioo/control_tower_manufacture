import { Request, Response, NextFunction } from 'express'
import * as jose from 'jose'

// Platform SSO: Poros injects a signed JWT in every request.
// Local dev: set SKIP_AUTH=true to bypass.
// PLATFORM_JWKS_URL and PLATFORM_AUDIENCE come from the platform ConfigMap.

const JWKS_URL = process.env.PLATFORM_JWKS_URL ?? ''
const AUDIENCE = process.env.PLATFORM_AUDIENCE ?? ''

let remoteJwks: ReturnType<typeof jose.createRemoteJWKSet> | null = null

function getJwks() {
  if (!remoteJwks && JWKS_URL) {
    remoteJwks = jose.createRemoteJWKSet(new URL(JWKS_URL))
  }
  return remoteJwks
}

export async function authMiddleware(req: Request, res: Response, next: NextFunction) {
  if (process.env.SKIP_AUTH === 'true') {
    return next()
  }

  const jwks = getJwks()
  if (!jwks) {
    res.status(500).json({ error: 'Auth not configured (PLATFORM_JWKS_URL missing)' })
    return
  }

  const header = req.headers.authorization ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''

  if (!token) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }

  try {
    const { payload } = await jose.jwtVerify(token, jwks, { audience: AUDIENCE })
    ;(req as any).user = { email: payload.email as string, name: payload.name as string }
    next()
  } catch {
    res.status(401).json({ error: 'Unauthorized' })
  }
}