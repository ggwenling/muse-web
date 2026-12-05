import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import type { Store } from '../db.js'
import { isDateOnly } from '../dates.js'
import { HttpError } from '../http-error.js'

const earliestDate = Date.parse('0001-01-01')
const dayInMilliseconds = 86_400_000

export function createRemindersRouter(store: Store): Router {
  const router = Router()

  router.get('/', async (_request, response) => {
    const reminders = await store.listReminders()
    response.json(reminders.sort((left, right) => left.date.localeCompare(right.date)))
  })

  router.post('/', async (request, response) => {
    const body: unknown = request.body
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new HttpError(400, 'Expected a reminder object')
    }
    const { title, date, daysBefore = 0, source = 'manual', sourceId = null } = body as Record<string, unknown>

    if (typeof title !== 'string' || !title.trim() || title.includes('\0')) {
      throw new HttpError(400, 'Title must be a non-empty string')
    }
    if (!isDateOnly(date)) {
      throw new HttpError(400, 'Date must be a valid YYYY-MM-DD date')
    }
    const availableDays = (Date.parse(date) - earliestDate) / dayInMilliseconds
    if (typeof daysBefore !== 'number' || !Number.isInteger(daysBefore) || daysBefore < 0 || daysBefore > availableDays) {
      throw new HttpError(400, 'daysBefore must be a non-negative integer within the calendar range')
    }
    if (source !== 'manual' || sourceId !== null) {
      throw new HttpError(400, 'Only manual reminders can be created here')
    }

    const reminder = await store.createManualReminder({
      id: randomUUID(),
      title: title.trim(),
      date,
      daysBefore,
      source: 'manual',
      sourceId: null,
    })
    response.status(201).json(reminder)
  })

  router.delete('/:id', async (request, response) => {
    const { id } = request.params
    if (id.includes('\0') || !(await store.deleteManualReminder(id))) {
      throw new HttpError(404, 'Manual reminder not found')
    }
    response.status(204).end()
  })

  return router
}
