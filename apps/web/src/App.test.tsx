import { cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'
import '@/test/dialog'

let failGoalsRoute = false

vi.mock('@/pages/GoalsPage', async importOriginal => {
  const actual = await importOriginal<typeof import('@/pages/GoalsPage')>()
  return {
    default: function MockGoalsPage() {
      if (failGoalsRoute) throw new Error('Failed to fetch dynamically imported module')
      return <actual.default />
    },
  }
})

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
  failGoalsRoute = false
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

  const nav = screen.getByRole('navigation', { name: '主要' })
  await user.click(within(nav).getByRole('link', { name: '订阅' }))
  await waitFor(() => {
    expect(screen.getByRole('heading', { level: 1, name: '订阅' })).toBeTruthy()
  })
  expect(screen.getByText('暂无订阅')).toBeTruthy()

  await user.click(within(nav).getByRole('link', { name: '待办' }))
  await waitFor(() => {
    expect(screen.getByRole('heading', { level: 1, name: '待办' })).toBeTruthy()
  })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByLabelText('待办内容')).toBeNull()

  await user.click(within(nav).getByRole('link', { name: '日程' }))
  await waitFor(() => {
    expect(screen.getByRole('heading', { level: 1, name: '日程' })).toBeTruthy()
  })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByLabelText('提醒内容')).toBeNull()

  await user.click(within(nav).getByRole('link', { name: '首页' }))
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
  const nav = screen.getByRole('navigation', { name: '主要' })
  expect(within(nav).getByRole('link', { name: '订阅' }).getAttribute('aria-current')).toBe('page')

  await user.click(within(nav).getByRole('link', { name: '首页' }))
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
  const ledgerTab = within(screen.getByRole('navigation', { name: '主要' })).getByRole('link', { name: '记账' })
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
  const nav = screen.getByRole('navigation', { name: '主要' })
  const goals = within(nav).getByRole('link', { name: '目标' })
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
  expect(screen.getByRole('link', { name: tabName }).getAttribute('aria-current')).toBe('page')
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

  const nav = screen.getByRole('navigation', { name: '主要' })
  const todosTab = within(nav).getByRole('link', { name: '待办' })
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

  await user.click(await screen.findByRole('button', { name: '添加待办' }))
  const dialog = await screen.findByRole('dialog', { name: '添加待办' })
  fireEvent.keyDown(window, { key: '1', altKey: true })
  expect(screen.getByRole('dialog', { name: '添加待办' })).toBe(dialog)
  expect(window.location.search).toBe('?tab=todos')

  fireEvent(dialog, new Event('cancel', { cancelable: true }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  fireEvent.keyDown(window, { key: '1', altKey: true })
  expect(await screen.findByRole('heading', { level: 1, name: '你好，文灵' })).toBeTruthy()
})

test('catches a lazy GoalsPage failure in ErrorBoundary and recovers on retry', async () => {
  mockFetch(url => {
    if (url === '/api/dashboard') return dashboard
    if (url === '/api/ledger/latest-expense') return { entry: null }
    return []
  })
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  failGoalsRoute = true

  const user = userEvent.setup()
  render(<App />)
  const nav = screen.getByRole('navigation', { name: '主要' })
  await user.click(within(nav).getByRole('link', { name: '目标' }))

  const alert = await screen.findByRole('alert')
  expect(within(alert).getByRole('heading', { level: 2, name: '加载失败' })).toBeTruthy()
  const retry = within(alert).getByRole('button', { name: '重试' })

  failGoalsRoute = false
  await user.click(retry)

  expect(await screen.findByRole('heading', { level: 1, name: '目标' })).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(consoleError).toHaveBeenCalled()
})

test('renders bottom nav items as real links without hijacking Ctrl/Meta clicks', async () => {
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
  await screen.findByRole('heading', { level: 1, name: '你好，文灵' })

  const nav = screen.getByRole('navigation', { name: '主要' })
  const homeLink = within(nav).getByRole('link', { name: '首页' })
  const ledgerLink = within(nav).getByRole('link', { name: '记账' })
  const goalsLink = within(nav).getByRole('link', { name: '目标' })
  expect(homeLink.getAttribute('href')).toBe('/')
  expect(ledgerLink.getAttribute('href')).toBe('/?tab=ledger')
  expect(goalsLink.getAttribute('href')).toBe('/?tab=goals')

  const preventedByApp: boolean[] = []
  function preventJsdomNav(event: MouseEvent) {
    preventedByApp.push(event.defaultPrevented)
    event.preventDefault()
  }
  window.addEventListener('click', preventJsdomNav)
  try {
    const ctrlClick = createEvent.click(ledgerLink, { ctrlKey: true, button: 0 })
    fireEvent(ledgerLink, ctrlClick)
    expect(window.location.search).toBe('')
    expect(homeLink.getAttribute('aria-current')).toBe('page')

    const metaClick = createEvent.click(goalsLink, { metaKey: true, button: 0 })
    fireEvent(goalsLink, metaClick)
    expect(window.location.search).toBe('')
    expect(homeLink.getAttribute('aria-current')).toBe('page')
  } finally {
    window.removeEventListener('click', preventJsdomNav)
  }
  expect(preventedByApp).toEqual([false, false])

  await user.click(ledgerLink)
  expect(await screen.findByRole('heading', { level: 1, name: '记账' })).toBeTruthy()
  expect(window.location.search).toBe('?tab=ledger')
  expect(ledgerLink.getAttribute('aria-current')).toBe('page')

  window.history.replaceState(null, '', '/?tab=ledger&month=2026-11')
  await user.click(homeLink)
  expect(await screen.findByRole('heading', { level: 1, name: '你好，文灵' })).toBeTruthy()
  expect(window.location.search).toBe('')
})

test('sets closedby and uses pointer coordinates for fallback dialog backdrop dismissal', async () => {
  mockFetch(url => (url === '/api/dashboard' ? dashboard : []))
  window.history.replaceState(null, '', '/?tab=todos')
  const user = userEvent.setup()
  render(<App />)

  await user.click(await screen.findByRole('button', { name: '添加待办' }))
  const dialog = await screen.findByRole<HTMLDialogElement>('dialog', { name: '添加待办' })
  expect(dialog.getAttribute('closedby')).toBe('any')

  vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue({
    left: 100,
    top: 100,
    right: 500,
    bottom: 400,
    width: 400,
    height: 300,
    x: 100,
    y: 100,
    toJSON: () => ({}),
  })

  // Clicking on the dialog's own border/padding/scrollbar area must not close it.
  fireEvent.pointerDown(dialog, { clientX: 498, clientY: 200 })
  fireEvent.click(dialog, { clientX: 498, clientY: 200, detail: 1 })
  expect(screen.getByRole('dialog', { name: '添加待办' })).toBe(dialog)

  // Keyboard-triggered click (detail=0, 0,0) must not close it.
  fireEvent.pointerDown(dialog, { clientX: 10, clientY: 10 })
  fireEvent.click(dialog, { clientX: 0, clientY: 0, detail: 0 })
  expect(screen.getByRole('dialog', { name: '添加待办' })).toBe(dialog)

  // Clicking outside the dialog rect dismisses it when native closedBy is unavailable.
  fireEvent.pointerDown(dialog, { clientX: 20, clientY: 20 })
  fireEvent.click(dialog, { clientX: 20, clientY: 20, detail: 1 })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})
