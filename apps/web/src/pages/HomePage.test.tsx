import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import type { DashboardData } from '@/lib/api'
import { HomePage } from './HomePage'

const dashboard: DashboardData = {
  todayTodos: [
    { id: 't1', title: '复习数据库原理', priority: '高', dueDate: '2026-12-05', done: false },
  ],
  upcoming: [
    {
      id: 'r1',
      title: 'ChatGPT Plus 续费',
      date: '2026-12-28',
      daysBefore: 3,
      source: 'subscription',
      sourceId: 's1',
    },
  ],
  upcomingSubscriptions: [
    {
      id: 's1',
      name: 'ChatGPT Plus',
      price: 30,
      currency: 'USD',
      cycle: '月',
      renewalDate: '2026-12-28',
      category: 'AI',
      source: 'Google Play',
      status: 'active',
    },
  ],
  monthlyTotalCNY: 288.5,
  monthlyTotalComplete: true,
}

const subscriptions = [
  {
    id: 's1',
    name: 'ChatGPT Plus',
    price: 30,
    currency: 'USD',
    cycle: '月',
    renewalDate: '2026-12-28',
    category: 'AI',
    source: 'Google Play',
    status: 'active',
  },
  {
    id: 's2',
    name: 'Spotify',
    price: 10,
    currency: 'USD',
    cycle: '月',
    renewalDate: '2026-12-10',
    category: '音乐',
    source: '官网',
    status: 'active',
  },
]

const todos = [
  { id: 't1', title: '复习数据库原理', priority: '高', dueDate: '2026-12-05', done: false },
  { id: 't2', title: '交 IT 企业调研报告', priority: '中', dueDate: '2026-12-07', done: false },
]

const reminders = [
  {
    id: 'r1',
    title: 'ChatGPT Plus 续费',
    date: '2026-12-28',
    daysBefore: 3,
    source: 'subscription',
    sourceId: 's1',
  },
  { id: 'r2', title: '交水电费', date: '2026-12-15', daysBefore: 1, source: 'manual', sourceId: null },
]

function mockFetch(handler: (url: string) => unknown) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const body = handler(url)
    return new Response(JSON.stringify(body), { status: 200 })
  })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

test('renders profile, stats, today focus and one-line summaries', async () => {
  mockFetch(url => {
    if (url === '/api/dashboard') return dashboard
    if (url === '/api/subscriptions') return subscriptions
    if (url === '/api/todos') return todos
    if (url === '/api/reminders') return reminders
    throw new Error(`unexpected ${url}`)
  })

  render(<HomePage onNavigate={() => {}} />)

  await waitFor(() => {
    expect(screen.getByText('张文灵')).toBeTruthy()
  })
  expect(screen.getByText('今日概览')).toBeTruthy()
  // Stats: 2 active subscriptions, 2 incomplete todos, 2 reminders, ¥288.50 total
  expect(screen.getByText('本月订阅')).toBeTruthy()
  expect(screen.getByText('未完成待办')).toBeTruthy()
  expect(screen.getByText('待处理提醒')).toBeTruthy()
  expect(screen.getByText(/288\.50/)).toBeTruthy()
  expect(screen.getByText('今天有 1 个待办。')).toBeTruthy()
  expect(screen.getByRole('button', { name: '7 天内有 1 笔续费' })).toBeTruthy()
  // One-line summaries: next renewal is Spotify (12-10), most urgent todo is 复习数据库原理 (today), nearest reminder is 交水电费 (12-15)
  expect(screen.getByText(/下一笔：Spotify/)).toBeTruthy()
  expect(screen.getByText(/最紧急：复习数据库原理/)).toBeTruthy()
  expect(screen.getByText(/最近提醒：交水电费/)).toBeTruthy()
  // No detail lists on the home page: no prices, no checkboxes, no full reminder list
  expect(screen.queryByText('$10.00')).toBeNull()
  expect(screen.queryByRole('checkbox')).toBeNull()
  expect(screen.queryByText('ChatGPT Plus 续费')).toBeNull()
})

test('summary rows navigate to their tabs', async () => {
  mockFetch(url => {
    if (url === '/api/dashboard') return dashboard
    if (url === '/api/subscriptions') return subscriptions
    if (url === '/api/todos') return todos
    if (url === '/api/reminders') return reminders
    throw new Error(`unexpected ${url}`)
  })

  const onNavigate = vi.fn()
  const user = userEvent.setup()
  render(<HomePage onNavigate={onNavigate} />)

  await waitFor(() => {
    expect(screen.getByText('张文灵')).toBeTruthy()
  })
  await user.click(screen.getByRole('button', { name: /下一笔：Spotify/ }))
  expect(onNavigate).toHaveBeenCalledWith('subscriptions')
  await user.click(screen.getByRole('button', { name: /最紧急：复习数据库原理/ }))
  expect(onNavigate).toHaveBeenCalledWith('todos')
  await user.click(screen.getByRole('button', { name: /最近提醒：交水电费/ }))
  expect(onNavigate).toHaveBeenCalledWith('schedule')
  await user.click(screen.getByRole('button', { name: '7 天内有 1 笔续费' }))
  expect(onNavigate).toHaveBeenLastCalledWith('subscriptions')
})

test('shows empty states when there is nothing', async () => {
  mockFetch(url => {
    if (url === '/api/dashboard') {
      return {
        todayTodos: [],
        upcoming: [],
        upcomingSubscriptions: [],
        monthlyTotalCNY: 0,
        monthlyTotalComplete: true,
      }
    }
    if (url === '/api/subscriptions') return []
    if (url === '/api/todos') return []
    if (url === '/api/reminders') return []
    throw new Error(`unexpected ${url}`)
  })

  render(<HomePage onNavigate={() => {}} />)

  await waitFor(() => {
    expect(screen.getByText('今天没有待办和续费提醒。')).toBeTruthy()
  })
  expect(screen.getByText('暂无订阅')).toBeTruthy()
  expect(screen.getByText('暂无待办')).toBeTruthy()
  expect(screen.getByText('暂无提醒')).toBeTruthy()
})

test('opens subscriptions from the focus section when only a renewal is upcoming', async () => {
  mockFetch(url => url === '/api/dashboard' ? { ...dashboard, todayTodos: [] } : [])
  const onNavigate = vi.fn()
  const user = userEvent.setup()
  render(<HomePage onNavigate={onNavigate} />)

  expect(await screen.findByText('未来 7 天有 1 笔续费。')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: '查看续费' }))
  expect(onNavigate).toHaveBeenCalledWith('subscriptions')
  expect(screen.queryByRole('button', { name: '查看待办' })).toBeNull()
})

test('shows an error and retry when loading fails', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'))

  render(<HomePage onNavigate={() => {}} />)

  await waitFor(() => {
    expect(screen.getByRole('alert')).toBeTruthy()
  })
  expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
})

test('notes when the monthly total is incomplete', async () => {
  mockFetch(url => {
    if (url === '/api/dashboard') return { ...dashboard, monthlyTotalComplete: false }
    if (url === '/api/subscriptions') return subscriptions
    if (url === '/api/todos') return todos
    if (url === '/api/reminders') return reminders
    throw new Error(`unexpected ${url}`)
  })

  render(<HomePage onNavigate={() => {}} />)

  await waitFor(() => {
    expect(screen.getByText(/汇率暂不可用/)).toBeTruthy()
  })
  expect(screen.getByRole('heading', { name: /本月订阅.*小计/ })).toBeTruthy()
})
