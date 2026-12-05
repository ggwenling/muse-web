import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'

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
    expect(screen.getByText('张文灵')).toBeTruthy()
  })
  expect(screen.getByRole('heading', { level: 1, name: '首页' })).toBeTruthy()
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
    expect(screen.getByText('张文灵')).toBeTruthy()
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

  await user.click(within(nav).getByRole('button', { name: '日程' }))
  await waitFor(() => {
    expect(screen.getByRole('heading', { level: 1, name: '日程' })).toBeTruthy()
  })

  await user.click(within(nav).getByRole('button', { name: '首页' }))
  await waitFor(() => {
    expect(screen.getByText('张文灵')).toBeTruthy()
  })
})
