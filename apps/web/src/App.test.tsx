import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'
import '@/test/dialog'

function mockFetch(handler: (url: string) => unknown) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const body = handler(url)
    return new Response(JSON.stringify(body), { status: 200 })
  })
}

const dashboard = {
  todayTodos: [],
  upcoming: [],
  upcomingSubscriptions: [],
  monthlyTotalCNY: 0,
  monthlyTotalComplete: true,
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

test('renders the home page with profile and stats', async () => {
  mockFetch(url => {
    if (url === '/api/dashboard') return dashboard
    if (url === '/api/subscriptions') return []
    if (url === '/api/todos') return []
    if (url === '/api/reminders') return []
    throw new Error(`unexpected ${url}`)
  })

  render(<App />)

  await waitFor(() => {
    expect(screen.getByRole('img', { name: '张文灵' })).toBeTruthy()
  })
  expect(screen.getByRole('heading', { level: 1, name: '你好，文灵' })).toBeTruthy()
  expect(screen.getByText('今日概览')).toBeTruthy()
})

test('navigates between pages via the bottom tab bar', async () => {
  mockFetch(url => {
    if (url === '/api/dashboard') return dashboard
    if (url === '/api/subscriptions') return []
    if (url === '/api/subscriptions/monthly-total') {
      return { totalCNY: 0, byCategory: {}, rateDate: '2026-12-05' }
    }
    if (url === '/api/todos') return []
    if (url === '/api/reminders') return []
    throw new Error(`unexpected ${url}`)
  })

  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => {
    expect(screen.getByRole('img', { name: '张文灵' })).toBeTruthy()
  })

  const nav = screen.getByRole('navigation', { name: '主要导航' })
  await user.click(within(nav).getByRole('button', { name: '订阅' }))
  await waitFor(() => {
    expect(screen.getByRole('heading', { level: 1, name: '订阅' })).toBeTruthy()
  })
  expect(screen.getByText('暂无订阅')).toBeTruthy()

  await user.click(within(nav).getByRole('button', { name: '待办' }))
  await waitFor(() => {
    expect(screen.getByRole('heading', { level: 1, name: '待办' })).toBeTruthy()
  })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByLabelText('待办内容')).toBeNull()

  await user.click(within(nav).getByRole('button', { name: '日程' }))
  await waitFor(() => {
    expect(screen.getByRole('heading', { level: 1, name: '日程' })).toBeTruthy()
  })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByLabelText('提醒内容')).toBeNull()

  await user.click(within(nav).getByRole('button', { name: '首页' }))
  await waitFor(() => {
    expect(screen.getByRole('img', { name: '张文灵' })).toBeTruthy()
  })
})

test('opens the creation form from 添加订阅 and the list from 管理订阅', async () => {
  mockFetch(url => {
    if (url === '/api/dashboard') return dashboard
    if (url === '/api/subscriptions/monthly-total') return { totalCNY: 0, byCategory: {}, rateDate: null }
    return []
  })

  const user = userEvent.setup()
  render(<App />)
  await user.click(screen.getByRole('button', { name: '新建' }))
  await user.click(await screen.findByRole('button', { name: '添加订阅' }))
  expect(await screen.findByRole('textbox', { name: '名称' })).toBeTruthy()
  const nav = screen.getByRole('navigation', { name: '主要导航' })
  expect(within(nav).getByRole('button', { name: '订阅' }).getAttribute('aria-current')).toBe('page')

  await user.click(within(nav).getByRole('button', { name: '首页' }))
  await user.click(await screen.findByRole('button', { name: '管理订阅' }))
  expect(await screen.findByText('暂无订阅')).toBeTruthy()
  expect(screen.queryByRole('textbox', { name: '名称' })).toBeNull()
})

test('opens the ledger from primary navigation and restores its URL', async () => {
  mockFetch(url => {
    if (url === '/api/dashboard') return dashboard
    if (url === '/api/ledger/latest-expense') return { entry: null }
    if (url.startsWith('/api/ledger/months/')) {
      return { entries: [], incomeCny: 0, expenseCny: 0, missingCurrencies: [] }
    }
    return []
  })
  const user = userEvent.setup()
  render(<App />)
  const ledgerTab = within(screen.getByRole('navigation')).getByRole('button', { name: '记账' })
  await user.click(ledgerTab)
  expect(await screen.findByRole('heading', { name: '记账', level: 1 })).toBeTruthy()
  expect(ledgerTab.getAttribute('aria-current')).toBe('page')
  expect(window.location.search).toBe('?tab=ledger')
  expect(document.title).toBe('Muse Web · 记账')

  window.history.replaceState(null, '', '/')
  fireEvent(window, new PopStateEvent('popstate'))
  expect(await screen.findByRole('heading', { name: '你好，文灵' })).toBeTruthy()
  window.history.replaceState(null, '', '/?tab=ledger')
  fireEvent(window, new PopStateEvent('popstate'))
  expect(await screen.findByRole('heading', { name: '记账', level: 1 })).toBeTruthy()
})

test('opens targets from the primary navigation and follows browser history', async () => {
  mockFetch(url => {
    if (url === '/api/dashboard') return dashboard
    if (url === '/api/ledger/latest-expense') return { entry: null }
    return []
  })
  const user = userEvent.setup()
  render(<App />)
  const nav = screen.getByRole('navigation', { name: '主要导航' })
  const goals = within(nav).getByRole('button', { name: '目标' })
  await user.click(goals)
  expect(await screen.findByRole('heading', { level: 1, name: '目标' })).toBeTruthy()
  expect(goals.getAttribute('aria-current')).toBe('page')
  expect(window.location.search).toBe('?tab=goals')
  expect(document.title).toBe('Muse Web · 目标')

  window.history.replaceState(null, '', '/')
  fireEvent(window, new PopStateEvent('popstate'))
  expect(await screen.findByRole('heading', { name: '你好，文灵' })).toBeTruthy()
  window.history.replaceState(null, '', '/?tab=goals')
  fireEvent(window, new PopStateEvent('popstate'))
  expect(await screen.findByRole('heading', { level: 1, name: '目标' })).toBeTruthy()
})

test.each([
  ['添加待办', '待办', '待办内容'],
  ['添加提醒', '日程', '提醒内容'],
])('opens the %s editor from the new menu', async (action, tabName, field) => {
  mockFetch(url => url === '/api/dashboard' ? dashboard : [])
  const user = userEvent.setup()
  render(<App />)
  await user.click(screen.getByRole('button', { name: '新建' }))
  await user.click(screen.getByRole('button', { name: action }))
  const dialog = await screen.findByRole('dialog', { name: action })
  expect(within(dialog).getByRole('textbox', { name: field })).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: action }))
  fireEvent(dialog, new Event('cancel', { cancelable: true }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('button', { name: tabName }).getAttribute('aria-current')).toBe('page')
})

test('syncs active tab with URL query, document title, and keyboard arrow navigation', async () => {
  mockFetch(url => {
    if (url === '/api/dashboard') return dashboard
    if (url === '/api/subscriptions/monthly-total') return { totalCNY: 0, byCategory: {}, rateDate: '2026-12-06' }
    return []
  })

  window.history.replaceState(null, '', '/?tab=todos')
  const user = userEvent.setup()
  render(<App />)

  expect(await screen.findByRole('heading', { level: 1, name: '待办' })).toBeTruthy()
  expect(document.title).toBe('Muse Web · 待办')

  const nav = screen.getByRole('navigation', { name: '主要导航' })
  const todosTab = within(nav).getByRole('button', { name: '待办' })
  todosTab.focus()
  await user.keyboard('{ArrowRight}')

  expect(await screen.findByRole('heading', { level: 1, name: '日程' })).toBeTruthy()
  expect(window.location.search).toBe('?tab=schedule')
  expect(document.title).toBe('Muse Web · 日程')
})

test('blocks Alt+1..6 tab shortcuts while a modal dialog is open', async () => {
  mockFetch(url => {
    if (url === '/api/dashboard') return dashboard
    if (url === '/api/subscriptions/monthly-total') return { totalCNY: 0, byCategory: {}, rateDate: '2026-12-06' }
    return []
  })

  window.history.replaceState(null, '', '/?tab=todos')
  const user = userEvent.setup()
  render(<App />)

  await user.click(await screen.findByRole('button', { name: '+ 添加待办' }))
  const dialog = await screen.findByRole('dialog', { name: '添加待办' })
  fireEvent.keyDown(window, { key: '1', altKey: true })
  expect(screen.getByRole('dialog', { name: '添加待办' })).toBe(dialog)
  expect(window.location.search).toBe('?tab=todos')

  fireEvent(dialog, new Event('cancel', { cancelable: true }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  fireEvent.keyDown(window, { key: '1', altKey: true })
  expect(await screen.findByRole('heading', { level: 1, name: '你好，文灵' })).toBeTruthy()
})
