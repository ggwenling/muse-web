import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import type { DashboardData } from '@/lib/api'
import { HomePage } from './HomePage'

const today = '2026-12-07'
const todayTodo = { id: 't1', title: '复习数据库原理', priority: '高', dueDate: today, done: false } as const
const subscription = {
  id: 's1', name: 'ChatGPT Plus', price: 30, currency: 'USD', cycle: '月',
  renewalDate: '2026-12-11', category: 'AI', source: 'Google Play', status: 'active',
} as const
const dashboard: DashboardData = {
  todayTodos: [todayTodo], upcoming: [],
  upcomingSubscriptions: [subscription],
  monthlyTotalCNY: 288.5, monthlyTotalComplete: true,
}
const resources: Record<string, unknown> = {
  '/auth/session': null,
  '/api/dashboard': dashboard,
  '/api/ledger/latest-expense': { entry: null },
  '/api/subscriptions': [subscription, { ...subscription, id: 's2', status: 'cancelled' }],
  '/api/todos': [
    todayTodo,
    { ...todayTodo, id: 't2', dueDate: '2026-12-11' },
    { ...todayTodo, id: 't3', dueDate: '2026-12-14' },
    { ...todayTodo, id: 't4', done: true },
  ],
  '/api/reminders': [
    { id: 'r1', title: '续费', date: '2026-12-08', daysBefore: 3, source: 'subscription', sourceId: 's1' },
    { id: 'r2', title: '交水电费', date: '2026-12-09', daysBefore: 2, source: 'manual', sourceId: null },
    { id: 'r3', title: '培训', date: '2026-12-15', daysBefore: 1, source: 'manual', sourceId: null },
  ],
}

function mockHome(overrides: Record<string, unknown> = {}) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${today}T04:00:00Z`))
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const payload = { ...resources, ...overrides }[url]
    if (payload === undefined) throw new Error(`unexpected ${url}`)
    return new Response(JSON.stringify(payload), { status: 200 })
  })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

test('renders real counts and spend, then switches the overview to this week', async () => {
  mockHome()
  const user = userEvent.setup()
  render(<HomePage onNavigate={() => {}} />)
  const overview = screen.getByRole('region', { name: '今日概览' })
  expect(overview.querySelector('.home-metrics')?.hasAttribute('aria-live')).toBe(false)
  expect(await within(overview).findByRole('button', { name: '1 未完成待办' })).toBeTruthy()
  expect(within(overview).getByRole('button', { name: '1 待处理提醒' })).toBeTruthy()
  expect(within(overview).getByRole('button', { name: '1 生效订阅' })).toBeTruthy()
  expect(screen.getByRole('status').textContent).toBe('今天有 1 个到期待办、1 条提醒，7 天内有 1 笔续费')
  expect(screen.getByRole('region', { name: '本月订阅' }).textContent).toContain('¥288.50')

  const week = within(overview).getByRole('button', { name: '本周' })
  await user.click(week)
  expect(week.getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('heading', { name: '本周概览' })).toBeTruthy()
  expect(within(overview).getByRole('button', { name: '2 未完成待办' })).toBeTruthy()
  expect(within(overview).getByRole('button', { name: '2 待处理提醒' })).toBeTruthy()
  expect(within(overview).getByRole('button', { name: '1 生效订阅' })).toBeTruthy()
})

test('overview rows and the date menu navigate to the corresponding modules', async () => {
  mockHome()
  const onNavigate = vi.fn()
  const user = userEvent.setup()
  render(<HomePage onNavigate={onNavigate} />)

  await user.click(await screen.findByRole('button', { name: '1 生效订阅' }))
  expect(onNavigate).toHaveBeenLastCalledWith('subscriptions')
  await user.click(screen.getByRole('button', { name: '1 未完成待办' }))
  expect(onNavigate).toHaveBeenLastCalledWith('todos')
  await user.click(screen.getByRole('button', { name: '1 待处理提醒' }))
  expect(onNavigate).toHaveBeenLastCalledWith('schedule')
  await user.click(screen.getByRole('button', { name: /12月7日.*星期一/ }))
  await user.click(screen.getByRole('button', { name: '7 天内有 1 笔续费' }))
  expect(onNavigate).toHaveBeenLastCalledWith('subscriptions')
})

test('shows the latest expense before the dashboard finishes loading and opens the ledger', async () => {
  const fetchMock = mockHome()
  const normalFetch = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation((input, init) => {
    if (input === '/api/dashboard') return new Promise(() => {})
    if (input === '/api/ledger/latest-expense') return Promise.resolve(Response.json({
      entry: { id: 'e1', type: 'expense', amount: 12.345, currency: 'KWD', date: '2026-12-06' },
    }))
    return normalFetch(input, init)
  })
  const onNavigate = vi.fn()
  const user = userEvent.setup()
  render(<HomePage onNavigate={onNavigate} />)

  const expense = await screen.findByRole('button', { name: /最近一笔支出.*KWD 12\.345.*12月6日/ })
  expect(screen.getByRole('status').textContent).toBe('正在加载今日概览…')
  await user.click(expense)
  expect(onNavigate).toHaveBeenCalledWith('ledger')
})

test('shows an upcoming renewal after its reminder day without opening the date menu', async () => {
  const renewal = { ...subscription, renewalDate: '2026-12-09' }
  mockHome({
    '/api/dashboard': { ...dashboard, todayTodos: [], upcomingSubscriptions: [renewal] },
    '/api/subscriptions': [renewal], '/api/todos': [],
    '/api/reminders': [{ id: 'r1', title: '续费', source: 'subscription', sourceId: renewal.id, date: '2026-12-06', daysBefore: 3 }],
  })
  render(<HomePage onNavigate={() => {}} />)
  expect(await within(screen.getByRole('status')).findByText('7 天内有 1 笔续费')).toBeTruthy()
})

test('matches the reference empty state with zeros', async () => {
  mockHome({
    '/api/dashboard': { ...dashboard, todayTodos: [], upcomingSubscriptions: [], monthlyTotalCNY: 0 },
    '/api/subscriptions': [], '/api/todos': [], '/api/reminders': [],
  })
  render(<HomePage onNavigate={() => {}} />)
  expect(await screen.findByText('今天没有待办和续费提醒')).toBeTruthy()
  expect(screen.getByRole('button', { name: '0 未完成待办' })).toBeTruthy()
  expect(screen.getByRole('button', { name: '0 待处理提醒' })).toBeTruthy()
  expect(screen.getByRole('button', { name: '0 生效订阅' })).toBeTruthy()
  expect(screen.getByText('0 个生效订阅')).toBeTruthy()
})

test('opens the signed-in account from the avatar and submits logout to the Worker', async () => {
  mockHome({ '/auth/session': { email: 'owner@example.test' } })
  const user = userEvent.setup()
  render(<HomePage onNavigate={() => {}} />)

  const avatar = await screen.findByRole('button', { name: '账号' })
  expect(screen.queryByText('owner@example.test')).toBeNull()
  avatar.focus()
  await user.keyboard('{Enter}')
  expect(avatar.getAttribute('aria-expanded')).toBe('true')
  expect(screen.getByText('owner@example.test')).toBeTruthy()
  await user.tab()
  const logout = screen.getByRole('button', { name: '退出登录' })
  expect(document.activeElement).toBe(logout)
  const form = logout.closest('form')
  expect(form?.getAttribute('action')).toBe('/auth/logout')
  expect(form?.getAttribute('method')).toBe('post')
  await user.keyboard('{Escape}')
  expect(avatar.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(avatar)
  expect(screen.queryByRole('button', { name: '退出登录' })).toBeNull()
})

test('closes the creation panel on Escape and returns focus to its trigger', async () => {
  mockHome()
  const user = userEvent.setup()
  render(<HomePage onNavigate={() => {}} />)
  const trigger = screen.getByRole('button', { name: '新建' })
  await user.click(trigger)
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '添加订阅' }))
  await user.keyboard('{Escape}')
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(trigger)
  await user.click(trigger)
  await user.tab({ shift: true })
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '管理订阅' }))
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
})

test('shows an error and retry when loading fails', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'))
  render(<HomePage onNavigate={() => {}} />)
  const alert = await screen.findByRole('alert')
  expect(alert).toBeTruthy()
  expect(alert.parentElement?.classList.contains('home-error')).toBe(true)
  expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
})

test('focuses the last menu item when pressing ArrowUp immediately after opening a disclosure', async () => {
  mockHome()
  const user = userEvent.setup()
  render(<HomePage onNavigate={() => {}} />)
  await screen.findByRole('button', { name: '1 未完成待办' })

  const createTrigger = screen.getByRole('button', { name: '新建' })
  await user.click(createTrigger)
  await user.keyboard('{ArrowUp}')
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '添加提醒' }))
  await user.keyboard('{Escape}')

  const dateTrigger = screen.getByRole('button', { name: /12月7日.*星期一/ })
  await user.click(dateTrigger)
  await user.keyboard('{ArrowUp}')
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '7 天内有 1 笔续费' }))
})

test('notes that the monthly total is incomplete when exchange rates are missing', async () => {
  mockHome({ '/api/dashboard': { ...dashboard, monthlyTotalComplete: false } })
  render(<HomePage onNavigate={() => {}} />)
  await waitFor(() => expect(screen.getByText(/汇率暂不可用/)).toBeTruthy())
})

test('keeps the account menu mounted during pointer interaction when blur has null relatedTarget', async () => {
  mockHome({ '/auth/session': { email: 'owner@example.test' } })
  const user = userEvent.setup()
  render(<HomePage onNavigate={() => {}} />)
  const avatar = await screen.findByRole('button', { name: '账号' })
  await user.click(avatar)

  const logout = screen.getByRole('button', { name: '退出登录' })
  fireEvent.pointerDown(logout)
  fireEvent.mouseDown(logout)
  fireEvent.blur(avatar, { relatedTarget: null })
  expect(avatar.getAttribute('aria-expanded')).toBe('true')
  expect(screen.getByRole('button', { name: '退出登录' })).toBeTruthy()
  fireEvent.mouseUp(window)
  fireEvent.pointerUp(window)

  const email = screen.getByText('owner@example.test')
  fireEvent.pointerDown(email)
  fireEvent.mouseDown(email)
  fireEvent.blur(avatar, { relatedTarget: null })
  expect(avatar.getAttribute('aria-expanded')).toBe('true')
  expect(screen.getByText('owner@example.test')).toBeTruthy()
  fireEvent.mouseUp(window)
  fireEvent.pointerUp(window)

  fireEvent.pointerDown(document.body)
  expect(avatar.getAttribute('aria-expanded')).toBe('false')

  // Opening via pointer click must not leave pointerInside stuck true on subsequent non-pointer blur.
  await user.click(avatar)
  expect(avatar.getAttribute('aria-expanded')).toBe('true')
  fireEvent.blur(avatar, { relatedTarget: null })
  expect(avatar.getAttribute('aria-expanded')).toBe('false')
})
