import type { Subscription } from '@muse/shared'
import { expect, test, vi } from 'vitest'
import { createMonthlyTotal } from './monthly-total.js'

test('concurrent requests after midnight wait for one refresh of the new day', async () => {
  const subscriptions: Subscription[] = [{
    id: '1',
    name: 'AI plan',
    price: 10,
    currency: 'USD',
    cycle: '月',
    renewalDate: '2026-12-10',
    category: 'AI',
    source: 'manual',
    status: 'active',
  }]
  const store = { listSubscriptions: async () => subscriptions }
  const previousDay = Promise.withResolvers<Response>()
  const nextDay = Promise.withResolvers<Response>()
  const fetchRates = vi.fn<typeof fetch>()
    .mockReturnValueOnce(previousDay.promise)
    .mockReturnValueOnce(nextDay.promise)
  const quote = (date: string, rate: number) => Response.json([
    { date, base: 'CNY', quote: 'USD', rate },
  ])
  let now = new Date('2026-12-10T15:59:59Z')
  const getMonthlyTotal = createMonthlyTotal(store, () => now, fetchRates)

  const previousTotal = getMonthlyTotal()
  await vi.waitFor(() => expect(fetchRates).toHaveBeenCalledTimes(1))
  now = new Date('2026-12-10T16:00:00Z')
  const nextTotals = [getMonthlyTotal(), getMonthlyTotal()]
  previousDay.resolve(quote('2026-12-09', 1 / 7))
  await expect(previousTotal).resolves.toMatchObject({ totalCNY: 70, rateDate: '2026-12-09' })
  await vi.waitFor(() => expect(fetchRates).toHaveBeenCalledTimes(2))

  nextDay.resolve(quote('2026-12-10', 1 / 8))
  for (const total of await Promise.all(nextTotals)) {
    expect(total).toMatchObject({ totalCNY: 80, rateDate: '2026-12-10' })
  }
  expect(fetchRates).toHaveBeenCalledTimes(2)
})

test.each(['network failure', 'HTTP failure', 'unusable quotes', 'missing requested currency'])('retries after a minute on the same day after %s', async failure => {
  const subscriptions: Subscription[] = [{
    id: '1', name: '会员', price: 10, currency: 'USD', cycle: '月', renewalDate: '2026-12-10',
    category: 'AI', source: 'manual', status: 'active',
  }]
  const fetchRates = vi.fn<typeof fetch>()
  if (failure === 'network failure') fetchRates.mockRejectedValueOnce(new Error('offline'))
  if (failure === 'HTTP failure') fetchRates.mockResolvedValueOnce(new Response(null, { status: 503 }))
  if (failure === 'unusable quotes') fetchRates.mockResolvedValueOnce(Response.json([{ quote: 'USD', rate: 0 }]))
  if (failure === 'missing requested currency') {
    fetchRates.mockResolvedValueOnce(Response.json([{ date: '2026-12-10', base: 'CNY', quote: 'EUR', rate: 0.13 }]))
  }
  fetchRates.mockResolvedValueOnce(Response.json([{ date: '2026-12-10', base: 'CNY', quote: 'USD', rate: 1 / 7 }]))
  const firstAttempt = Date.parse('2026-12-10T01:00:00Z')
  let now = firstAttempt
  const total = createMonthlyTotal({ listSubscriptions: async () => subscriptions }, () => new Date(now), fetchRates)

  await expect(total()).resolves.toMatchObject({ totalCNY: 0, rateDate: '' })
  now = firstAttempt + 59_999
  await expect(total()).resolves.toMatchObject({ totalCNY: 0, rateDate: '' })
  expect(fetchRates).toHaveBeenCalledTimes(1)

  now = firstAttempt + 60_000
  const restored = await Promise.all([total(), total(), total()])
  expect(restored).toEqual(Array.from({ length: 3 }, () => ({
    totalCNY: 70, byCategory: { AI: 70 }, rateDate: '2026-12-10',
  })))
  await total()
  expect(fetchRates).toHaveBeenCalledTimes(2)
})
