import type { LedgerCategory, LedgerEntryInput } from '@muse/shared'
import request from 'supertest'
import { expect, test, vi } from 'vitest'
import { createMemoryStore } from '../db.js'
import { createApp } from '../index.js'

async function createCategory(api: ReturnType<typeof request>, name = ' 日常 ') {
  const { body } = await api.post('/api/ledger/categories').send({ name }).expect(201)
  return body as LedgerCategory
}

function expense(categoryId: string, changes: Partial<LedgerEntryInput> = {}): LedgerEntryInput {
  return { type: 'expense', amount: 10, currency: 'CNY', categoryId, date: '2026-11-29', note: '', ...changes }
}

test('rounds each converted entry to cents, filters by month and keeps original values', async () => {
  const quote = vi.fn<typeof fetch>().mockImplementation(async () =>
    Response.json({ base: 'USD', quote: 'CNY', date: '2026-11-27', rate: 6.91 }))
  const api = request(createApp({ fetchRates: quote }))
  await api.get('/api/ledger/months/2026-11').expect(200, {
    entries: [], incomeCny: 0, expenseCny: 0, missingCurrencies: [],
  })
  const category = await createCategory(api)
  expect(category).toMatchObject({ name: '日常', archived: false })
  const foreign = expense(category.id, { amount: 0.5, currency: ' usd ', note: ' 午餐 ' })
  const { body: first } = await api.post('/api/ledger/entries').send(foreign).expect(201)
  expect(first).toMatchObject({
    amount: 0.5, currency: 'USD', date: '2026-11-29', note: '午餐', cnyRate: 6.91, rateDate: '2026-11-27',
  })
  await api.post('/api/ledger/entries').send(foreign).expect(201)
  await api.post('/api/ledger/entries').send(expense(category.id, {
    type: 'income', amount: 125.55, currency: 'rmb',
  })).expect(201)
  const outside = await api.post('/api/ledger/entries').send(expense(category.id, {
    amount: 200, date: '2026-12-01',
  })).expect(201)

  const month = await api.get('/api/ledger/months/2026-11').expect(200)
  expect(month.body).toMatchObject({ incomeCny: 125.55, expenseCny: 6.92, missingCurrencies: [] })
  expect(month.body.entries).toHaveLength(3)
  expect(month.body.entries).not.toContainEqual(outside.body)
  expect(quote).toHaveBeenCalledTimes(2)
  expect(quote.mock.calls[0][0]).toBe('https://api.frankfurter.dev/v2/rate/USD/CNY?date=2026-11-29')
})

test('keeps the saved quote and creation time until the currency or transaction date changes', async () => {
  const quote = vi.fn<typeof fetch>()
    .mockImplementationOnce(async () => Response.json({ base: 'USD', quote: 'CNY', date: '2026-11-27', rate: 6.9 }))
    .mockImplementationOnce(async () => Response.json({ base: 'USD', quote: 'CNY', date: '2026-11-30', rate: 7 }))
    .mockImplementationOnce(async () => Response.json({ base: 'EUR', quote: 'CNY', date: '2026-11-30', rate: 8 }))
  const api = request(createApp({ fetchRates: quote }))
  const category = await createCategory(api)
  const input = expense(category.id, { currency: 'USD' })
  const { body: created } = await api.post('/api/ledger/entries').send(input).expect(201)
  const path = `/api/ledger/entries/${created.id}`
  const { body: edited } = await api.put(path).send({ ...input, amount: 15, note: '账目备注' }).expect(200)
  expect(edited).toEqual({ ...created, amount: 15, note: '账目备注' })
  expect(quote).toHaveBeenCalledTimes(1)

  const inputWithDate = { ...input, date: '2026-11-30' }
  const { body: changedDate } = await api.put(path).send(inputWithDate).expect(200)
  expect(changedDate).toMatchObject({ createdAt: created.createdAt, cnyRate: 7, rateDate: '2026-11-30' })
  const { body: changedCurrency } = await api.put(path).send({ ...inputWithDate, currency: 'EUR' }).expect(200)
  expect(changedCurrency).toMatchObject({ createdAt: created.createdAt, cnyRate: 8, rateDate: '2026-11-30' })
  expect(quote).toHaveBeenCalledTimes(3)
  await api.delete(path).expect(204)
  await api.delete(path).expect(404)
})

test('keeps missing quotes pending and retries on save without applying a future quote', async () => {
  const quote = vi.fn<typeof fetch>()
    .mockRejectedValueOnce(new Error('Offline'))
    .mockImplementationOnce(async () => Response.json({ base: 'USD', quote: 'CNY', date: '2026-11-30', rate: 7 }))
    .mockImplementationOnce(async () => Response.json({ base: 'USD', quote: 'CNY', date: '2026-11-27', rate: 7 }))
  const api = request(createApp({ fetchRates: quote }))
  const category = await createCategory(api)
  const local = expense(category.id, { amount: 12.34 })
  await api.post('/api/ledger/entries').send(local).expect(201)
  const input = expense(category.id, { currency: 'USD' })
  const { body: created } = await api.post('/api/ledger/entries').send(input).expect(201)
  expect(created).toMatchObject({ amount: 10, currency: 'USD', cnyRate: null, rateDate: null })
  const path = `/api/ledger/entries/${created.id}`

  const { body: pending } = await api.put(path).send(input).expect(200)
  expect(pending).toMatchObject({ cnyRate: null, rateDate: null })
  const partial = await api.get('/api/ledger/months/2026-11').expect(200)
  expect(partial.body).toMatchObject({ incomeCny: 0, expenseCny: 12.34, missingCurrencies: ['USD'] })
  expect(quote).toHaveBeenCalledTimes(2)

  const { body: retried } = await api.put(path).send(input).expect(200)
  expect(retried).toMatchObject({ cnyRate: 7, rateDate: '2026-11-27' })
  const complete = await api.get('/api/ledger/months/2026-11').expect(200)
  expect(complete.body).toMatchObject({ expenseCny: 82.34, missingCurrencies: [] })
  expect(quote).toHaveBeenCalledTimes(3)
})

test('archives and restores categories while preserving existing transactions', async () => {
  const api = request(createApp())
  const category = await createCategory(api)
  const another = await createCategory(api, '交通')
  const input = expense(category.id)
  const { body: existing } = await api.post('/api/ledger/entries').send(input).expect(201)
  const { body: elsewhere } = await api.post('/api/ledger/entries').send(expense(another.id)).expect(201)
  const path = `/api/ledger/categories/${category.id}`
  await api.patch(path).send({ name: ' 餐饮 ', archived: true }).expect(200, {
    id: category.id, name: '餐饮', archived: true,
  })
  const list = await api.get('/api/ledger/categories').expect(200)
  expect(list.body).toContainEqual({ id: category.id, name: '餐饮', archived: true })
  await api.post('/api/ledger/entries').send(input).expect(400)
  await api.put(`/api/ledger/entries/${elsewhere.id}`).send(input).expect(400)
  await api.put(`/api/ledger/entries/${existing.id}`).send({ ...input, note: '旧账目仍可编辑' }).expect(200, {
    ...existing, note: '旧账目仍可编辑',
  })
  await api.patch(path).send({ archived: false }).expect(200, { id: category.id, name: '餐饮', archived: false })
  await api.post('/api/ledger/entries').send(input).expect(201)
})

test('returns the newest expense by transaction date and then creation time', async () => {
  const store = createMemoryStore()
  const api = request(createApp({ store }))
  await api.get('/api/ledger/latest-expense').expect(200, { entry: null })
  const category = await createCategory(api)
  const first = { ...expense(category.id), id: crypto.randomUUID(), createdAt: '2026-12-03T08:00:00Z', cnyRate: 1, rateDate: '2026-11-29' }
  const second = { ...first, id: crypto.randomUUID(), note: '当天最近支出', createdAt: '2026-12-04T08:00:00Z' }
  await store.createLedgerEntry(first)
  await store.createLedgerEntry(second)
  await store.createLedgerEntry({ ...second, id: crypto.randomUUID(), type: 'income', date: '2026-11-30' })
  await store.createLedgerEntry({ ...second, id: crypto.randomUUID(), date: '2026-11-01', createdAt: '2026-12-05T08:00:00Z' })
  await api.get('/api/ledger/latest-expense').expect(200, { entry: second })
})

test('rejects invalid entries and categories before fetching quotes or writing', async () => {
  const quote = vi.fn<typeof fetch>()
  const api = request(createApp({ fetchRates: quote }))
  const category = await createCategory(api)
  const input = expense(category.id, { currency: 'USD' })
  for (const change of [
    { type: 'refund' }, { amount: 0 }, { amount: '23' }, { currency: 'XXX' },
    { date: '2026-02-29' }, { categoryId: crypto.randomUUID() }, { note: '无效\0' },
  ]) {
    await api.post('/api/ledger/entries').send({ ...input, ...change }).expect(400)
  }
  await api.get('/api/ledger/months/2026-13').expect(400)
  await api.get('/api/ledger/months/2026-11').expect(200, {
    entries: [], incomeCny: 0, expenseCny: 0, missingCurrencies: [],
  })
  await api.post('/api/ledger/categories').send({ name: ' ' }).expect(400)
  await api.patch(`/api/ledger/categories/${category.id}`).send({ archived: 'false' }).expect(400)
  await api.delete('/api/ledger/entries/not-an-id').expect(404)
  expect(quote).not.toHaveBeenCalled()
})
