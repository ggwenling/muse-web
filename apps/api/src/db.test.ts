import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { createStore, type Store } from './db.js'
import type { LedgerEntry, Milestone, Subscription, Todo } from '@muse/shared'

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

  test('persists ledger records, filters by month, and orders the latest expense deterministically', async () => {
    const category = { id: 'ledger-category', name: 'Meals', archived: false }
    await store.createLedgerCategory(category)
    expect(await secondStore.getLedgerCategory(category.id)).toEqual(category)

    const entry: LedgerEntry = {
      id: 'expense-1', type: 'expense', amount: 19.99, currency: 'USD', categoryId: category.id,
      date: '2026-12-01', note: 'Lunch', createdAt: '2026-12-08T12:00:00.000Z', cnyRate: 7.105, rateDate: '2026-12-01',
    }
    const newerId = { ...entry, id: 'expense-2' }
    const earlierCreation = { ...entry, id: 'expense-3', createdAt: '2026-12-01T12:00:00.000Z' }
    const previousMonth = { ...entry, id: 'expense-4', date: '2026-11-30', createdAt: '2026-12-09T12:00:00.000Z' }
    const income = { ...entry, id: 'income', type: 'income' as const, date: '2027-01-01' }
    for (const record of [income, previousMonth, earlierCreation, newerId, entry]) {
      expect(await store.createLedgerEntry(record)).toEqual(record)
    }
    expect(await secondStore.listLedgerEntries('2026-12')).toEqual([newerId, entry, earlierCreation])
    expect(await secondStore.listLedgerEntries('2027-01')).toEqual([income])
    expect(await secondStore.getLatestLedgerExpense()).toEqual(newerId)

    const updated = { ...newerId, note: 'Updated', cnyRate: null, rateDate: null }
    expect(await store.updateLedgerEntry(newerId.id, updated)).toEqual(updated)
    expect(await secondStore.getLedgerEntry(newerId.id)).toEqual(updated)
    expect(await store.updateLedgerCategory(category.id, { archived: true })).toEqual({ ...category, archived: true })
    expect(await secondStore.listLedgerCategories()).toEqual([{ ...category, archived: true }])
    expect(await secondStore.getLedgerEntry(entry.id)).toEqual(entry)
    await expect(store.createLedgerEntry({ ...entry, id: 'orphan', categoryId: 'missing' })).rejects.toMatchObject({ code: '23503' })
    expect(await store.deleteLedgerEntry(newerId.id)).toBe(true)
    expect(await secondStore.getLedgerEntry(newerId.id)).toBeUndefined()
    expect(await secondStore.getLatestLedgerExpense()).toEqual(entry)
  })

  test('lists goals with their milestones and cascades deletion across connections', async () => {
    const goal = { id: 'goal-a', title: 'Learn', dueDate: '2027-01-02' }
    const other = { id: 'goal-b', title: 'Write', dueDate: null }
    const milestone: Milestone = {
      id: 'milestone-a', goalId: goal.id, title: 'Read chapter one', dueDate: '2026-12-31', progress: 20,
    }
    const sameDate = { ...milestone, id: 'milestone-b' }
    const undated = { ...milestone, id: 'milestone-0', dueDate: null }
    await store.createGoal(other)
    expect(await store.createGoal(goal)).toEqual(goal)
    expect(await store.createMilestone({ ...milestone, goalId: 'missing' })).toBeUndefined()
    await store.createMilestone(undated)
    await store.createMilestone(sameDate)
    expect(await store.createMilestone(milestone)).toEqual(milestone)
    expect(await secondStore.listGoals()).toEqual([
      { ...goal, milestones: [milestone, sameDate, undated] },
      { ...other, milestones: [] },
    ])

    const goalInput = { title: 'Learn TypeScript', dueDate: null }
    const milestoneInput = { title: 'Finish chapter one', dueDate: null, progress: 100 }
    expect(await store.updateGoal(goal.id, goalInput)).toEqual({ id: goal.id, ...goalInput })
    expect(await store.updateMilestone(other.id, milestone.id, milestoneInput)).toBeUndefined()
    expect(await store.deleteMilestone(other.id, milestone.id)).toBe(false)
    expect(await store.updateMilestone(goal.id, milestone.id, milestoneInput)).toEqual({ ...milestone, ...milestoneInput })
    expect(await store.deleteMilestone(goal.id, sameDate.id)).toBe(true)
    expect(await secondStore.listGoals()).toEqual([
      { id: goal.id, ...goalInput, milestones: [undated, { ...milestone, ...milestoneInput }] },
      { ...other, milestones: [] },
    ])
    expect(await store.deleteGoal(goal.id)).toBe(true)
    expect(await secondStore.listGoals()).toEqual([{ ...other, milestones: [] }])
    const { rowCount } = await admin.query(`SELECT id FROM ${schema}.milestones WHERE goal_id = $1`, [goal.id])
    expect(rowCount).toBe(0)
  })
})
