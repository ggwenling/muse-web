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
  window.history.replaceState(null, '', '/')
  vi.setSystemTime(new Date('2026-12-05T18:00:00Z'))
})

afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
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

test('allows manual month input editing with intermediate values and reverts invalid input on blur', async () => {
  // Simulate Firefox desktop / macOS Safari fallback where <input type="month"> falls back to text.
  const originalType = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'type')!
  vi.spyOn(HTMLInputElement.prototype, 'type', 'set').mockImplementation(function (this: HTMLInputElement, value: string) {
    originalType.set!.call(this, value === 'month' ? 'text' : value)
  })

  const requestedMonths: string[] = []
  mockFetch(path => {
    if (path === '/api/ledger/categories') return [food]
    if (path.startsWith('/api/ledger/months/')) {
      const month = path.slice('/api/ledger/months/'.length)
      requestedMonths.push(month)
      if (month === '2026-12') return { ...empty, entries: [entry], missingCurrencies: ['KWD'] }
      if (month === '2026-11') return empty
    }
    throw new Error(`Unexpected request: ${path}`)
  })

  render(<LedgerPage />)
  expect(await screen.findByText('午饭')).toBeTruthy()

  const monthInput = screen.getByLabelText('月份') as HTMLInputElement
  expect(monthInput.value).toBe('2026-12')

  fireEvent.change(monthInput, { target: { value: '2026-1' } })
  expect(monthInput.value).toBe('2026-1')
  expect(requestedMonths).toEqual(['2026-12'])

  fireEvent.blur(monthInput)
  expect(monthInput.value).toBe('2026-12')

  fireEvent.change(monthInput, { target: { value: '2026-1' } })
  fireEvent.keyDown(monthInput, { key: 'Enter', isComposing: true })
  expect(monthInput.value).toBe('2026-1')

  fireEvent.keyDown(monthInput, { key: 'Enter', keyCode: 229 })
  expect(monthInput.value).toBe('2026-1')

  fireEvent.keyDown(monthInput, { key: 'Enter' })
  expect(monthInput.value).toBe('2026-12')

  fireEvent.change(monthInput, { target: { value: '2026-1' } })
  fireEvent.change(monthInput, { target: { value: '2026-11' } })
  expect(await screen.findByText('本月暂无账目')).toBeTruthy()
  expect(monthInput.value).toBe('2026-11')
  expect(requestedMonths).toEqual(['2026-12', '2026-11'])
})

test('retries both categories and monthly entries when recovering from an initial load error', async () => {
  let fail = true
  mockFetch(path => {
    if (fail) throw new Error('offline')
    if (path === '/api/ledger/categories') return [food]
    if (path === '/api/ledger/months/2026-12') return { ...empty, entries: [entry], missingCurrencies: ['KWD'] }
    throw new Error(`Unexpected request: ${path}`)
  })

  const user = userEvent.setup()
  render(<LedgerPage />)
  expect(await screen.findByRole('alert')).toBeTruthy()

  fail = false
  await user.click(screen.getByRole('button', { name: '重试' }))
  expect(await screen.findByText('午饭')).toBeTruthy()
  expect(screen.queryByRole('button', { name: '重试账目' })).toBeNull()
})

test('initializes month from URL query and syncs changes while preserving other query params', async () => {
  window.history.replaceState(null, '', '/?tab=ledger&month=2026-10')
  const requestedMonths: string[] = []
  mockFetch(path => {
    if (path === '/api/ledger/categories') return [food]
    if (path.startsWith('/api/ledger/months/')) {
      requestedMonths.push(path.slice('/api/ledger/months/'.length))
      return empty
    }
    throw new Error(`Unexpected request: ${path}`)
  })

  const user = userEvent.setup()
  render(<LedgerPage />)
  expect(await screen.findByText('本月暂无账目')).toBeTruthy()
  expect(screen.getByLabelText('月份')).toHaveProperty('value', '2026-10')
  expect(requestedMonths).toEqual(['2026-10'])

  await user.click(screen.getByRole('button', { name: '上个月' }))
  await waitFor(() => expect(requestedMonths).toEqual(['2026-10', '2026-09']))
  const params = new URLSearchParams(window.location.search)
  expect(params.get('month')).toBe('2026-09')
  expect(params.get('tab')).toBe('ledger')
})

test('opens the appropriate compose dialog with N shortcut and ignores it in unsafe contexts', async () => {
  let fail = true
  let categories: LedgerCategory[] = [food]
  mockFetch(path => {
    if (fail) throw new Error('offline')
    if (path === '/api/ledger/categories') return categories
    if (path === '/api/ledger/months/2026-12') return empty
    throw new Error(`Unexpected request: ${path}`)
  })

  const user = userEvent.setup()
  render(<LedgerPage />)
  expect(await screen.findByRole('alert')).toBeTruthy()
  await user.keyboard('n')
  expect(screen.queryByRole('dialog')).toBeNull()

  fail = false
  await user.click(screen.getByRole('button', { name: '重试' }))
  expect(await screen.findByText('本月暂无账目')).toBeTruthy()

  const monthInput = screen.getByLabelText('月份')
  monthInput.focus()
  await user.keyboard('n')
  expect(screen.queryByRole('dialog')).toBeNull()

  monthInput.blur()
  fireEvent.keyDown(window, { key: 'n', ctrlKey: true })
  expect(screen.queryByRole('dialog')).toBeNull()

  await user.keyboard('n')
  const entryDialog = screen.getByRole('dialog', { name: '记一笔' })
  await user.click(within(entryDialog).getByRole('button', { name: '关闭编辑窗口' }))

  cleanup()
  categories = []
  render(<LedgerPage />)
  expect(await screen.findByRole('button', { name: '新建分类' })).toBeTruthy()
  await user.keyboard('N')
  expect(screen.getByRole('dialog', { name: '新建分类' })).toBeTruthy()
})

test('links validation errors and moves focus to invalid amount and category name inputs', async () => {
  mockFetch(path => {
    if (path === '/api/ledger/categories') return [food]
    if (path === '/api/ledger/months/2026-12') return { ...empty, entries: [entry], missingCurrencies: ['KWD'] }
    throw new Error(`Unexpected request: ${path}`)
  })

  const user = userEvent.setup()
  render(<LedgerPage />)
  expect(await screen.findByRole('region', { name: '月度人民币汇总' })).toBeTruthy()

  await user.click(screen.getByRole('button', { name: '记一笔' }))
  const entryDialog = screen.getByRole('dialog', { name: '记一笔' })
  const amountInput = within(entryDialog).getByLabelText('金额')
  const currencyInput = within(entryDialog).getByLabelText('币种')
  expect(amountInput.getAttribute('autocomplete')).toBe('off')
  expect(currencyInput.getAttribute('autocomplete')).toBe('off')
  expect(currencyInput.getAttribute('spellcheck')).toBe('false')
  await user.type(amountInput, '0')
  await user.selectOptions(within(entryDialog).getByLabelText('分类'), food.id)
  await user.click(within(entryDialog).getByRole('button', { name: '添加' }))

  const entryAlert = within(entryDialog).getByRole('alert')
  expect(entryAlert.id).toBe('ledger-form-error')
  expect(entryAlert.textContent).toBe('请输入大于 0 的金额')
  expect(amountInput.getAttribute('aria-invalid')).toBe('true')
  expect(amountInput.getAttribute('aria-describedby')).toBe('ledger-form-error')
  expect(document.activeElement).toBe(amountInput)
  await user.click(within(entryDialog).getByRole('button', { name: '关闭编辑窗口' }))

  await user.click(screen.getByText('管理分类'))
  await user.click(screen.getByRole('button', { name: '编辑分类「餐饮」' }))
  const categoryDialog = screen.getByRole('dialog', { name: '编辑分类' })
  const archiveCheckbox = within(categoryDialog).getByRole('checkbox', { name: '归档分类' })
  expect(archiveCheckbox.closest('label')).not.toBeNull()
  const nameInput = within(categoryDialog).getByLabelText('分类名称')
  expect(nameInput.getAttribute('autocomplete')).toBe('off')
  await user.clear(nameInput)
  await user.type(nameInput, '   ')
  await user.click(within(categoryDialog).getByRole('button', { name: '保存' }))

  const categoryAlert = within(categoryDialog).getByRole('alert')
  expect(categoryAlert.id).toBe('ledger-form-error')
  expect(categoryAlert.textContent).toBe('请填写分类名称')
  expect(nameInput.getAttribute('aria-invalid')).toBe('true')
  expect(nameInput.getAttribute('aria-describedby')).toBe('ledger-form-error')
  expect(document.activeElement).toBe(nameInput)
})
