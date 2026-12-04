import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { createStore, type Store } from './db.js'
import type { Subscription, Todo } from '@muse/shared'

const connectionString = process.env.TEST_DATABASE_URL

describe.skipIf(!connectionString)('PostgreSQL store', () => {
  const schema = `muse_test_${randomUUID().replaceAll('-', '')}`
  const admin = new pg.Pool({ connectionString })
  let store: Store
  let secondStore: Store

  beforeAll(async () => {
    await admin.query(`CREATE SCHEMA ${schema}`)
    const scoped = new URL(connectionString!)
    scoped.searchParams.set('options', `-c search_path=${schema}`)
    store = createStore(scoped.href)
    secondStore = createStore(scoped.href)
    await Promise.all([store.initialize(), secondStore.initialize()])
  })

  afterAll(async () => {
    await Promise.all([store?.close(), secondStore?.close()])
    try {
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
    } finally {
      await admin.end()
    }
  })

  test('persists subscriptions, repairs derived reminders, and removes them on cancellation or deletion', async () => {
    const record: Subscription = {
      id: randomUUID(), name: 'AI plan', price: 19.99, currency: 'USD',
      cycle: '月', renewalDate: '2027-01-02', category: 'AI', source: 'website', status: 'active',
    }
    await store.createSubscription(record)
    expect(await secondStore.getSubscription(record.id)).toEqual(record)
    expect(await secondStore.getSubscription('missing')).toBeUndefined()
    expect(await secondStore.listReminders()).toMatchObject([{ sourceId: record.id, date: '2026-12-30' }])

    await admin.query(`DELETE FROM ${schema}.reminders WHERE subscription_id = $1`, [record.id])
    await Promise.all([store.syncSubscriptionReminders(), secondStore.syncSubscriptionReminders()])
    expect(await secondStore.listReminders()).toMatchObject([{ sourceId: record.id, date: '2026-12-30' }])

    await Promise.all([
      store.updateSubscription(record.id, { renewalDate: '2027-01-09' }),
      secondStore.syncSubscriptionReminders(),
    ])
    expect(await secondStore.listReminders()).toMatchObject([{ sourceId: record.id, date: '2027-01-06' }])

    await store.updateSubscription(record.id, { status: 'cancelled' })
    expect(await secondStore.listReminders()).toEqual([])
    await store.updateSubscription(record.id, { status: 'active' })
    expect(await secondStore.listReminders()).toHaveLength(1)
    expect(await store.deleteSubscription(record.id)).toBe(true)
    expect(await secondStore.listReminders()).toEqual([])
  })

  test('retains nullable dates and toggles todos atomically across connections', async () => {
    const todo: Todo = {
      id: randomUUID(), title: 'first', priority: '中', dueDate: '2026-12-31', done: false,
    }
    await store.createTodo(todo)
    expect(await secondStore.getTodo(todo.id)).toEqual(todo)
    await Promise.all([
      ...Array.from({ length: 8 }, (_, index) => (index % 2 ? store : secondStore).toggleTodo(todo.id)),
      store.updateTodo(todo.id, { dueDate: null }),
    ])
    expect(await secondStore.getTodo(todo.id)).toEqual({ ...todo, dueDate: null })
    expect(await store.deleteTodo(todo.id)).toBe(true)
    expect(await secondStore.getTodo(todo.id)).toBeUndefined()
  })
})
