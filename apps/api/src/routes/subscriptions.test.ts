import request from 'supertest'
import { expect, test, vi } from 'vitest'
import { createMemoryStore } from '../db.js'
import { createApp } from '../index.js'

const today = new Date('2026-12-10T08:00:00Z')
const subscription = {
  name: '音乐会员',
  price: 25,
  currency: 'CNY',
  cycle: '月',
  renewalDate: '2026-12-08',
  category: '音乐',
  source: '手动录入',
}

test('creates, reads, updates and deletes a subscription, including an overdue renewal', async () => {
  const api = request(createApp({ now: () => today }))
  const { body: created } = await api.post('/api/subscriptions').send(subscription).expect(201)
  const path = '/api/subscriptions/' + created.id
  expect(created).toEqual({ ...subscription, status: 'active', id: expect.any(String) })

  await api.get('/api/subscriptions').expect(200, [created])
  await api.get(path).expect(200, created)

  const updated = { ...created, renewalDate: '2026-12-15' }
  await api.put(path).send({ renewalDate: updated.renewalDate }).expect(200, updated)
  await api.get('/api/subscriptions').expect(200, [updated])

  await api.delete(path).expect(204)
  await api.get('/api/subscriptions').expect(200, [])
  await api.get(path).expect(404)
  await api.put(path).send({ status: 'cancelled' }).expect(404)
  await api.delete(path).expect(404)
})

test('rejects malformed prices, dates, currencies, and updates without writing invalid data', async () => {
  const api = request(createApp())
  for (const changes of [
    { price: -1 },
    { price: '25' },
    { renewalDate: '2026-02-30' },
    { renewalDate: '2026-12-08T12:00:00Z' },
    { currency: 'dollar' },
    { currency: 'ZZZ' },
    { currency: 'BTC' },
    { category: '娱乐' },
    { status: 'paused' },
    { source: '' },
    { name: '会员\0' },
    { source: '手动\0' },
    { renewalDate: '0001-01-03' },
  ]) {
    await api.post('/api/subscriptions').send({ ...subscription, ...changes }).expect(400)
  }

  const { body: created } = await api.post('/api/subscriptions').send(subscription).expect(201)
  const path = '/api/subscriptions/' + created.id
  await api.put(path).send({ renewalDate: null }).expect(400)
  await api.put(path).send({ currency: 'ZZZ' }).expect(400)
  await api.get('/api/subscriptions').expect(200, [created])
})

test('converts yearly and monthly fees, excluding cancelled subscriptions and keeping edited renewals single-counted', async () => {
  const fetchRates = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json([
    { date: '2026-12-09', base: 'CNY', quote: 'USD', rate: 1 / 7.2 },
  ]))
  const api = request(createApp({ now: () => today, fetchRates }))
  await api.post('/api/subscriptions').send(subscription).expect(201)
  const { body: yearly } = await api.post('/api/subscriptions').send({
    ...subscription, name: '年度 AI 订阅', currency: 'USD', price: 120, cycle: '年', category: 'AI',
  }).expect(201)
  await api.post('/api/subscriptions').send({
    ...subscription, name: '已取消订阅', price: 999, status: 'cancelled',
  }).expect(201)

  const expected = { totalCNY: 97, byCategory: { 音乐: 25, AI: 72 }, rateDate: '2026-12-09' }
  await api.get('/api/subscriptions/monthly-total').expect(200, expected)
  await api.put('/api/subscriptions/' + yearly.id).send({ renewalDate: '2026-12-20' }).expect(200)
  await api.get('/api/subscriptions/monthly-total').expect(200, expected)
  expect(fetchRates).toHaveBeenCalledTimes(1)
})

test('reuses the last successful quotes when a later refresh fails', async () => {
  let now = today
  const fetchRates = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json([{ date: '2026-12-09', base: 'CNY', quote: 'USD', rate: 1 / 7.2 }]))
    .mockRejectedValue(new Error('offline'))
  const api = request(createApp({ now: () => now, fetchRates }))
  await api.post('/api/subscriptions').send({ ...subscription, currency: 'USD', price: 10 }).expect(201)
  const expected = { totalCNY: 72, byCategory: { 音乐: 72 }, rateDate: '2026-12-09' }
  await api.get('/api/subscriptions/monthly-total').expect(200, expected)
  now = new Date('2026-12-10T16:00:00Z')
  await api.get('/api/subscriptions/monthly-total').expect(200, expected)
  await api.get('/api/subscriptions/monthly-total').expect(200, expected)
  expect(fetchRates).toHaveBeenCalledTimes(2)
})

test('reports a subtotal without making up a quote on a cold offline start', async () => {
  const fetchRates = vi.fn<typeof fetch>().mockRejectedValue(new Error('offline'))
  const api = request(createApp({ now: () => today, fetchRates }))
  await api.get('/api/subscriptions/monthly-total').expect(200, {
    totalCNY: 0, byCategory: {}, rateDate: '2026-12-10',
  })
  await api.post('/api/subscriptions').send(subscription).expect(201)
  await api.get('/api/subscriptions/monthly-total').expect(200, {
    totalCNY: 25, byCategory: { 音乐: 25 }, rateDate: '2026-12-10',
  })
  expect(fetchRates).not.toHaveBeenCalled()

  await api.post('/api/subscriptions').send({ ...subscription, currency: 'USD', category: 'AI' }).expect(201)
  await api.get('/api/subscriptions/monthly-total').expect(200, {
    totalCNY: 25, byCategory: { 音乐: 25 }, rateDate: '',
  })
  expect(fetchRates).toHaveBeenCalledTimes(1)
})

test('normalizes RMB on write and counts older RMB records as CNY without fetching FX', async () => {
  const store = createMemoryStore()
  await store.createSubscription({
    ...subscription, category: '音乐', cycle: '月', currency: 'RMB', status: 'active', id: 'legacy-rmb',
  })
  const fetchRates = vi.fn<typeof fetch>()
  const api = request(createApp({ store, fetchRates, now: () => today }))
  const { body } = await api.post('/api/subscriptions').send({ ...subscription, currency: ' rmb ' }).expect(201)
  expect(body.currency).toBe('CNY')
  await api.put('/api/subscriptions/' + body.id).send({ currency: 'hkd' }).expect(200, { ...body, currency: 'HKD' })
  await api.put('/api/subscriptions/' + body.id).send({ currency: 'RMB' }).expect(200, body)
  await api.get('/api/subscriptions/monthly-total').expect(200, {
    totalCNY: 50, byCategory: { 音乐: 50 }, rateDate: '2026-12-10',
  })
  expect(fetchRates).not.toHaveBeenCalled()
})
