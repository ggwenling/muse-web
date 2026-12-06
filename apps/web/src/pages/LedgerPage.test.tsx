import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { LedgerCategory, LedgerEntry, LedgerEntryInput, LedgerMonth } from '@muse/shared'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import LedgerPage from './LedgerPage'
import '@/test/dialog'

const food: LedgerCategory = { id: 'food', name: '餐饮', archived: false }
const entry: LedgerEntry = {
  id: 'expense', categoryId: food.id, type: 'expense', amount: 3.125, currency: 'KWD',
  date: '2026-12-04', note: '午饭', createdAt: '2026-12-04T00:00:00.000Z',
  cnyRate: null, rateDate: null,
}

const empty: LedgerMonth = { entries: [], incomeCny: 0, expenseCny: 0, missingCurrencies: [] }

function mockFetch(handler: (path: string, init?: RequestInit) => unknown) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
    const result = await handler(path, init)
    if (result instanceof Response) return result
    return result === undefined ? new Response(null, { status: 204 }) : Response.json(result)
  })
}

beforeEach(() => {
  vi.setSystemTime(new Date('2026-12-05T18:00:00Z'))
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

test('shows original amount precision and distinguishes a partial yuan total', async () => {
  mockFetch(path => {
    if (path === '/api/ledger/categories') return [food]
    if (path === '/api/ledger/months/2026-12') {
      return { entries: [entry], incomeCny: 200, expenseCny: 12.3, missingCurrencies: ['KWD'] }
    }
    if (path === '/api/ledger/months/2026-11') return empty
    throw new Error(`Unexpected request: ${path}`)
  })

  const user = userEvent.setup()
  render(<LedgerPage />)
  expect(await screen.findByText('−KWD 3.125')).toBeTruthy()
  expect(screen.getByText('午饭')).toBeTruthy()
  expect(screen.getByText('已折算支出')).toBeTruthy()
  expect(screen.getByText('¥12.30')).toBeTruthy()
  expect(screen.getByText('汇率待补')).toBeTruthy()
  expect(screen.getByText('KWD')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: '上个月' }))
  expect(await screen.findByText('本月暂无账目')).toBeTruthy()
  expect(screen.getByLabelText('月份')).toHaveProperty('value', '2026-11')
  expect(screen.queryByText('午饭')).toBeNull()
})

test('creates a first category and then records a dated foreign-currency income', async () => {
  let categories: LedgerCategory[] = []
  let saved: LedgerEntry | undefined
  mockFetch((path, init) => {
    if (path === '/api/ledger/categories') {
      if (init?.method === 'POST') {
        expect(JSON.parse(String(init.body))).toEqual({ name: '餐饮' })
        categories = [food]
        return food
      }
      return categories
    }
    if (path === '/api/ledger/entries' && init?.method === 'POST') {
      const input = JSON.parse(String(init.body)) as LedgerEntryInput
      expect(input).toEqual({
        type: 'income', amount: 8.75, currency: 'USD', categoryId: food.id, date: '2026-11-30', note: '退款',
      })
      saved = { ...entry, ...input, cnyRate: 7, rateDate: '2026-11-30' }
      return saved
    }
    if (path === '/api/ledger/months/2026-12') return empty
    if (path === '/api/ledger/months/2026-11' && saved) return { ...empty, entries: [saved], incomeCny: 61.25 }
    throw new Error(`Unexpected request: ${path}`)
  })

  const user = userEvent.setup()
  render(<LedgerPage />)
  await user.click(await screen.findByRole('button', { name: '新建分类' }))
  const categoryDialog = screen.getByRole('dialog', { name: '新建分类' })
  await user.type(within(categoryDialog).getByLabelText('分类名称'), '餐饮')
  await user.click(within(categoryDialog).getByRole('button', { name: '添加' }))
  await user.click(await screen.findByRole('button', { name: '记一笔' }))
  const dialog = screen.getByRole('dialog', { name: '记一笔' })
  expect(within(dialog).getByLabelText('日期')).toHaveProperty('value', '2026-12-06')
  await user.selectOptions(within(dialog).getByLabelText('类型'), 'income')
  await user.type(within(dialog).getByLabelText('金额'), '8.75')
  await user.clear(within(dialog).getByLabelText('币种'))
  await user.type(within(dialog).getByLabelText('币种'), 'usd')
  await user.selectOptions(within(dialog).getByLabelText('分类'), food.id)
  fireEvent.change(within(dialog).getByLabelText('日期'), { target: { value: '2026-11-30' } })
  await user.type(within(dialog).getByLabelText('备注'), '退款')
  await user.click(within(dialog).getByRole('button', { name: '添加' }))
  expect(await screen.findByText('+USD 8.75')).toBeTruthy()
  expect(screen.getByText('¥61.25')).toBeTruthy()
  expect(screen.getByLabelText('月份')).toHaveProperty('value', '2026-11')
})

test('renames, archives and restores a category without losing its historical entry', async () => {
  let category = food
  mockFetch((path, init) => {
    if (path === '/api/ledger/categories') return [category]
    if (path === '/api/ledger/categories/food' && init?.method === 'PATCH') {
      category = { ...category, ...JSON.parse(String(init.body)) }
      return category
    }
    if (path === '/api/ledger/months/2026-12') return { ...empty, entries: [entry], missingCurrencies: ['KWD'] }
    throw new Error(`Unexpected request: ${path}`)
  })

  const user = userEvent.setup()
  render(<LedgerPage />)
  await user.click(await screen.findByText('管理分类'))
  await user.click(screen.getByRole('button', { name: '编辑分类「餐饮」' }))
  let dialog = screen.getByRole('dialog', { name: '编辑分类' })
  await user.clear(within(dialog).getByLabelText('分类名称'))
  await user.type(within(dialog).getByLabelText('分类名称'), '外食')
  await user.click(within(dialog).getByRole('checkbox', { name: '归档分类' }))
  await user.click(within(dialog).getByRole('button', { name: '保存' }))
  expect(await screen.findByText('已归档')).toBeTruthy()
  expect(screen.getByText('午饭')).toBeTruthy()
  expect(screen.queryByRole('button', { name: '记一笔' })).toBeNull()

  await user.click(screen.getByRole('button', { name: '编辑账目「午饭」' }))
  dialog = screen.getByRole('dialog', { name: '编辑账目' })
  expect(within(dialog).getByRole('option', { name: '外食（已归档）' })).toHaveProperty('selected', true)
  await user.click(within(dialog).getByRole('button', { name: '关闭编辑窗口' }))

  await user.click(screen.getByRole('button', { name: '编辑分类「外食」' }))
  dialog = screen.getByRole('dialog', { name: '编辑分类' })
  await user.click(within(dialog).getByRole('checkbox', { name: '归档分类' }))
  await user.click(within(dialog).getByRole('button', { name: '保存' }))
  expect(await screen.findByRole('button', { name: '记一笔' })).toBeTruthy()
  expect(screen.queryByText('已归档')).toBeNull()
})

test('edits and then deletes an entry only after confirmation', async () => {
  let entries = [entry]
  const fetch = mockFetch((path, init) => {
    if (path === '/api/ledger/categories') return [food]
    if (path === '/api/ledger/months/2026-12') return { ...empty, entries }
    if (path === '/api/ledger/entries/expense' && init?.method === 'PUT') {
      entries = [{ ...entry, ...JSON.parse(String(init.body)) }]
      return entries[0]
    }
    if (path === '/api/ledger/entries/expense' && init?.method === 'DELETE') {
      entries = []
      return undefined
    }
    throw new Error(`Unexpected request: ${path}`)
  })

  const user = userEvent.setup()
  render(<LedgerPage />)
  await user.click(await screen.findByRole('button', { name: '编辑账目「午饭」' }))
  const dialog = screen.getByRole('dialog', { name: '编辑账目' })
  await user.clear(within(dialog).getByLabelText('备注'))
  await user.type(within(dialog).getByLabelText('备注'), '晚饭')
  await user.click(within(dialog).getByRole('button', { name: '保存' }))
  await user.click(await screen.findByRole('button', { name: '删除账目「晚饭」' }))
  expect(fetch.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
  await user.click(screen.getByRole('button', { name: '确认删除' }))
  await waitFor(() => expect(screen.queryByText('晚饭')).toBeNull())
  expect(await screen.findByText('本月暂无账目')).toBeTruthy()
})
