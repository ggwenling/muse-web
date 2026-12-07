import { fileURLToPath } from 'node:url'
import express, { Router, type ErrorRequestHandler } from 'express'
import { createStore, type Store } from './db.js'
import { HttpError } from './http-error.js'
import { startReminderScan } from './jobs/reminder-scan.js'
import { registerDashboardRoutes } from './routes/dashboard.js'
import { registerGoalsRoutes } from './routes/goals.js'
import { registerLedgerRoutes } from './routes/ledger.js'
import { registerRemindersRoutes } from './routes/reminders.js'
import { registerSubscriptionsRoutes } from './routes/subscriptions.js'
import { registerTodosRoutes } from './routes/todos.js'
import { createMonthlyTotal } from './services/monthly-total.js'

interface AppOptions {
  store?: Store
  now?: () => Date
  fetchRates?: typeof fetch
}

export function createApp({
  store = createStore(),
  now = () => new Date(),
  fetchRates = fetch,
}: AppOptions = {}) {
  const app = express()
  const monthlyTotal = createMonthlyTotal(store, now, fetchRates)

  app.use('/api', express.json())
  app.get('/api/health', (_request, response) => {
    response.json({ status: 'ok' })
  })
  const subscriptions = Router()
  registerSubscriptionsRoutes(subscriptions, store, monthlyTotal)
  app.use('/api/subscriptions', subscriptions)
  const todos = Router()
  todos.param('id', (_request, _response, next, id: string) => {
    next(id.includes('\0') ? new HttpError(404, 'Todo not found') : undefined)
  })
  registerTodosRoutes(todos, store)
  app.use('/api/todos', todos)
  const reminders = Router()
  registerRemindersRoutes(reminders, store)
  app.use('/api/reminders', reminders)
  const dashboard = Router()
  registerDashboardRoutes(dashboard, store, monthlyTotal, now)
  app.use('/api/dashboard', dashboard)
  const ledger = Router()
  registerLedgerRoutes(ledger, store, fetchRates)
  app.use('/api/ledger', (_request, response, next) => {
    response.set('Cache-Control', 'no-store')
    next()
  }, ledger)
  const goals = Router()
  registerGoalsRoutes(goals, store)
  app.use('/api/goals', (_request, response, next) => {
    response.set('Cache-Control', 'no-store')
    next()
  }, goals)
  app.use('/api', (_request, response) => {
    response.status(404).json({ error: 'API endpoint not found' })
  })

  if (process.env.NODE_ENV === 'production') {
    const webRoot = fileURLToPath(new URL('../../web/dist/', import.meta.url))
    app.use(express.static(webRoot))
  }

  const handleError: ErrorRequestHandler = (error, _request, response, next) => {
    if (response.headersSent) {
      next(error)
      return
    }
    if (error instanceof HttpError) {
      response.status(error.status).json({ error: error.message })
      return
    }
    if (error?.status === 415) {
      response.status(415).json({ error: 'Unsupported JSON charset or content encoding' })
      return
    }
    if (error?.status === 413) {
      response.status(413).json({ error: 'Request body too large' })
      return
    }
    if (error?.status === 400) {
      response.status(400).json({ error: 'Invalid JSON body' })
      return
    }
    console.error('Request failed:', error)
    response.status(500).json({ error: 'Internal server error' })
  }

  app.use(handleError)
  return app
}

const databaseUrl = process.env.DATABASE_URL?.trim()
if (import.meta.main && process.env.NODE_ENV === 'production' && !databaseUrl) {
  throw new Error('DATABASE_URL is required in production')
}

const store = createStore(databaseUrl)
export const app = createApp({ store })

if (import.meta.main) {
  const host = process.env.HOST ?? '127.0.0.1'
  const port = Number(process.env.PORT ?? 3001)

  await store.initialize()
  startReminderScan(store)
  app.listen(port, host).once('listening', () => {
    console.log(`API listening at http://${host}:${port}`)
  })
}
