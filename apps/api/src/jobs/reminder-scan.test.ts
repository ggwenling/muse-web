import request from 'supertest'
import { afterEach, expect, test, vi } from 'vitest'
import { createMemoryStore } from '../db.js'
import { createApp } from '../index.js'
import { startReminderScan } from './reminder-scan.js'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test('renews one reminder on date edits and removes it on cancellation or deletion', async () => {
  const store = createMemoryStore()
  const client = request(createApp({ store }))
  const { body: subscription } = await client.post('/api/subscriptions').send({
    name: '工具订阅',
    price: 20,
    currency: 'CNY',
    cycle: '月',
    renewalDate: '2026-12-07',
    category: '工具',
    source: '手动',
  }).expect(201)

  const { body: first } = await client.get('/api/reminders').expect(200)
  expect(first).toEqual([{
    id: expect.any(String),
    title: '工具订阅续费',
    date: '2026-12-04',
    daysBefore: 3,
    source: 'subscription',
    sourceId: subscription.id,
  }])
  await client.delete(`/api/reminders/${first[0].id}`).expect(404)

  await client.put(`/api/subscriptions/${subscription.id}`).send({ renewalDate: '2027-01-02' }).expect(200)
  await store.syncSubscriptionReminders()
  await store.syncSubscriptionReminders()
  await client.get('/api/reminders').expect(200, [{ ...first[0], date: '2026-12-30' }])

  await client.put(`/api/subscriptions/${subscription.id}`).send({ status: 'cancelled' }).expect(200)
  await client.get('/api/reminders').expect(200, [])
  await store.syncSubscriptionReminders()
  await client.get('/api/reminders').expect(200, [])

  await client.put(`/api/subscriptions/${subscription.id}`).send({ status: 'active' }).expect(200)
  const { body: active } = await client.get('/api/reminders').expect(200)
  expect(active).toHaveLength(1)
  await client.delete(`/api/subscriptions/${subscription.id}`).expect(204)
  await client.get('/api/reminders').expect(200, [])
})

test('scans at startup and every hour, retrying after a failed scan', async () => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const syncSubscriptionReminders = vi.fn<() => Promise<void>>()
    .mockRejectedValueOnce(new Error('unavailable'))
    .mockResolvedValue(undefined)
  const stop = startReminderScan({ syncSubscriptionReminders })

  expect(syncSubscriptionReminders).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(59 * 60 * 1000)
  expect(syncSubscriptionReminders).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(60 * 1000)
  expect(syncSubscriptionReminders).toHaveBeenCalledTimes(2)

  stop()
  await vi.advanceTimersByTimeAsync(60 * 60 * 1000)
  expect(syncSubscriptionReminders).toHaveBeenCalledTimes(2)
})
