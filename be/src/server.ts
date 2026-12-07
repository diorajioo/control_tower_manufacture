import 'dotenv/config'
import { createApp } from './app'

const PORT = parseInt(process.env.PORT ?? '8080', 10)

const app = createApp()

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`Backend listening on 0.0.0.0:${PORT}`)
})

process.on('SIGTERM', () => {
  server.close(() => process.exit(0))
})