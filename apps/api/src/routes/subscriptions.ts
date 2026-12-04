import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import type { Subscription } from '@muse/shared'
import { isSupportedCurrency, normalizeCurrencyCode } from '../currencies.js'
import type { Store } from '../db.js'
import { isDateOnly } from '../dates.js'
import { HttpError } from '../http-error.js'
import type { MonthlyTotal } from '../services/monthly-total.js'

type SubscriptionInput = Omit<Subscription, 'id'>

const categories = new Set<unknown>(['AI', '视频', '音乐', '云盘', '工具', '其他'])

function parseSubscription(body: unknown, create: true): SubscriptionInput
function parseSubscription(body: unknown, create: false): Partial<SubscriptionInput>
function parseSubscription(body: unknown, create: boolean): Partial<SubscriptionInput> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'Expected a subscription object')
  }
  const { name, price, currency, cycle, renewalDate, category, source, status } = body as Record<string, unknown>
  const changes: Partial<SubscriptionInput> = {}

  if (create || name !== undefined) {
    if (typeof name !== 'string' || !name.trim() || name.includes('\0')) {
      throw new HttpError(400, 'Invalid name')
    }
    changes.name = name.trim()
  }
  if (create || price !== undefined) {
    if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) {
      throw new HttpError(400, 'Invalid price')
    }
    changes.price = price
  }
  if (create || currency !== undefined) {
    if (typeof currency !== 'string') throw new HttpError(400, 'Invalid currency')
    const code = normalizeCurrencyCode(currency)
    if (!isSupportedCurrency(code)) throw new HttpError(400, 'Unsupported currency code')
    changes.currency = code
  }
  if (create || cycle !== undefined) {
    if (cycle !== '月' && cycle !== '年') throw new HttpError(400, 'Invalid cycle')
    changes.cycle = cycle
  }
  if (create || renewalDate !== undefined) {
    if (!isDateOnly(renewalDate) || renewalDate < '0001-01-04') {
      throw new HttpError(400, 'Invalid renewalDate')
    }
    changes.renewalDate = renewalDate
  }
  if (create || category !== undefined) {
    if (!categories.has(category)) throw new HttpError(400, 'Invalid category')
    changes.category = category as Subscription['category']
  }
  if (create || source !== undefined) {
    if (typeof source !== 'string' || !source.trim() || source.includes('\0')) {
      throw new HttpError(400, 'Invalid source')
    }
    changes.source = source.trim()
  }
  if (status !== undefined) {
    if (status !== 'active' && status !== 'cancelled') throw new HttpError(400, 'Invalid status')
    changes.status = status
  } else if (create) {
    changes.status = 'active'
  }

  if (!Object.keys(changes).length) throw new HttpError(400, 'No subscription fields to update')
  return changes
}

function subscriptionId(value: string): string {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)) {
    throw new HttpError(404, 'Subscription not found')
  }
  return value.toLowerCase()
}

export function createSubscriptionsRouter(store: Store, monthlyTotal: () => Promise<MonthlyTotal>) {
  const router = Router()

  router.get('/', async (_request, response) => {
    response.json(await store.listSubscriptions())
  })

  router.get('/monthly-total', async (_request, response) => {
    response.json(await monthlyTotal())
  })

  router.get('/:id', async (request, response) => {
    const subscription = await store.getSubscription(subscriptionId(request.params.id))
    if (!subscription) throw new HttpError(404, 'Subscription not found')
    response.json(subscription)
  })

  router.post('/', async (request, response) => {
    const subscription = { id: randomUUID(), ...parseSubscription(request.body, true) }
    response.status(201).json(await store.createSubscription(subscription))
  })

  router.put('/:id', async (request, response) => {
    const id = subscriptionId(request.params.id)
    const subscription = await store.updateSubscription(id, parseSubscription(request.body, false))
    if (!subscription) throw new HttpError(404, 'Subscription not found')
    response.json(subscription)
  })

  router.delete('/:id', async (request, response) => {
    if (!await store.deleteSubscription(subscriptionId(request.params.id))) {
      throw new HttpError(404, 'Subscription not found')
    }
    response.sendStatus(204)
  })

  return router
}
