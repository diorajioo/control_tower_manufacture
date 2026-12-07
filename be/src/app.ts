import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { authMiddleware } from './middleware/auth'
import { csrfMiddleware } from './middleware/csrf'
import { registerRoutes } from './routes'

export function createApp() {
  const app = express()

  app.use(helmet({ contentSecurityPolicy: false }))

  app.use(cors({
    origin: process.env.FRONTEND_URL ?? 'http://localhost:5173',
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
  }))

  app.use(express.json({ limit: '1mb' }))

  // Health check — no auth, no DB
  app.get('/healthz', (_req, res) => {
    res.json({ status: 'ok' })
  })

  app.use('/api', csrfMiddleware)
  app.use('/api', authMiddleware)

  registerRoutes(app)

  return app
}