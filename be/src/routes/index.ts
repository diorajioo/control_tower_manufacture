import { Express } from 'express'
import { generalLimiter } from '../middleware/rateLimit'
import dashboardRouter from './dashboard'
import leadTimeRouter from './leadTime'
import outputRouter from './output'
import chatRouter from './chat'
import notificationsRouter from './notifications'
import settingsRouter from './settings'
import aiRouter from './ai'
import cronRouter from './cron'

export function registerRoutes(app: Express) {
  app.use('/api', generalLimiter)

  // User identity — decoded from JWT by authMiddleware
  app.get('/api/me', (req, res) => {
    res.json((req as any).user ?? { email: '', name: '' })
  })

  app.use('/api/dashboard', dashboardRouter)
  app.use('/api/lead-time', leadTimeRouter)
  app.use('/api/output', outputRouter)
  app.use('/api', chatRouter)
  app.use('/api/notifications', notificationsRouter)
  app.use('/api/settings', settingsRouter)
  app.use('/api', aiRouter)
  app.use('/api/cron', cronRouter)
}