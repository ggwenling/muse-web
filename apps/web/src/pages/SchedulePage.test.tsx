import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import type { ReminderEvent } from '@muse/shared'
import { SchedulePage } from './SchedulePage'
import '@/test/dialog'

const reminders: ReminderEvent[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'ChatGPT Plus 续费',
    date: '2026-12-28',
    daysBefore: 3,
    source: 'subscription',
    sourceId: 'sub-1',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    title: '交水电费',
    date: '2026-12-15',
    daysBefore: 1,
    source: 'manual',
    sourceId: null,
  },
]

function mockFetch(handler: (url: string, init?: RequestInit) => unknown) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const body = handler(url, init)
    return new Response(JSON.stringify(body), { status: 200 })
  })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

test('renders reminders with source labels', async () => {
  mockFetch(url => {
    if (url === '/api/reminders') return reminders
    throw new Error(`unexpected ${url}`)
  })

  render(<SchedulePage />)

  await waitFor(() => {
    expect(screen.getByText('ChatGPT Plus 续费')).toBeTruthy()
  })
  expect(screen.getByText('交水电费')).toBeTruthy()
  expect(screen.getByText(/订阅提醒/)).toBeTruthy()
  expect(screen.getByText(/手动提醒/)).toBeTruthy()
})

test('shows the empty state when there are no reminders', async () => {
  mockFetch(url => {
    if (url === '/api/reminders') return []
    throw new Error(`unexpected ${url}`)
  })

  render(<SchedulePage />)

  await waitFor(() => {
    expect(screen.getByText('暂无提醒')).toBeTruthy()
  })
})

test('shows an error and retry when loading fails', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'))

  render(<SchedulePage />)

  await waitFor(() => {
    expect(screen.getByRole('alert')).toBeTruthy()
  })
  expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
})

test('creates a manual reminder and shows it in the list', async () => {
  const created: ReminderEvent = {
    id: '33333333-3333-4333-8333-333333333333',
    title: '体检',
    date: '2026-12-20',
    daysBefore: 3,
    source: 'manual',
    sourceId: null,
  }
  let list = reminders
  mockFetch((url, init) => {
    if (url === '/api/reminders' && init?.method === 'POST') {
      list = [...list, created]
      return created
    }
    if (url === '/api/reminders') return list
    throw new Error(`unexpected ${url}`)
  })

  const user = userEvent.setup()
  render(<SchedulePage />)
  await waitFor(() => {
    expect(screen.getByText('交水电费')).toBeTruthy()
  })

  await user.click(screen.getByRole('button', { name: '+ 添加提醒' }))
  const dialog = screen.getByRole('dialog', { name: '添加提醒' })
  await user.type(within(dialog).getByLabelText('提醒内容'), '体检')
  expect(screen.getByText('选择日期').getAttribute('aria-hidden')).toBe('true')
  await user.type(screen.getByLabelText('事项日期'), '2026-12-20')
  expect(screen.queryByText('选择日期')).toBeNull()
  expect(screen.getByText('12月17日').getAttribute('datetime')).toBe('2026-12-17')
  await user.click(screen.getByRole('button', { name: '添加' }))

  await waitFor(() => {
    expect(screen.getByText('体检')).toBeTruthy()
  })
  expect(screen.getByText(/已添加提醒：体检/)).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByText('体检'))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('deletes a manual reminder after confirming', async () => {
  mockFetch((url, init) => {
    if (url === '/api/reminders/22222222-2222-4222-8222-222222222222' && init?.method === 'DELETE') {
      return undefined
    }
    if (url === '/api/reminders') return reminders
    throw new Error(`unexpected ${url}`)
  })

  const user = userEvent.setup()
  render(<SchedulePage />)
  await waitFor(() => {
    expect(screen.getByText('交水电费')).toBeTruthy()
  })

  const row = screen.getByText('交水电费').closest('li')
  if (!row) throw new Error('reminder row not found')
  await user.click(within(row).getByRole('button', { name: '删除提醒「交水电费」' }))
  await user.click(screen.getByRole('button', { name: '确认删除' }))

  await waitFor(() => {
    expect(screen.queryByText('交水电费')).toBeNull()
  })
  expect(screen.getByText(/已删除提醒：交水电费/)).toBeTruthy()
})

test('does not offer delete for subscription reminders', async () => {
  mockFetch(url => {
    if (url === '/api/reminders') return reminders
    throw new Error(`unexpected ${url}`)
  })

  render(<SchedulePage />)
  await waitFor(() => {
    expect(screen.getByText('ChatGPT Plus 续费')).toBeTruthy()
  })

  const row = screen.getByText('ChatGPT Plus 续费').closest('li')
  if (!row) throw new Error('reminder row not found')
  expect(within(row).queryByRole('button', { name: /删除/ })).toBeNull()
})

test('orders the list by reminder day across a month boundary without subtracting subscription lead time twice', async () => {
  mockFetch(() => [
    { ...reminders[0], date: '2027-01-01' },
    { ...reminders[1], date: '2027-01-03', daysBefore: 5 },
  ])
  render(<SchedulePage />)
  const rows = await screen.findAllByRole('listitem')
  expect(within(rows[0]).getByText('交水电费')).toBeTruthy()
  expect(within(rows[0]).getByLabelText('2026-12-29').getAttribute('datetime')).toBe('2026-12-29')
  expect(within(rows[1]).getByLabelText('2027-01-01').getAttribute('datetime')).toBe('2027-01-01')
})

test('ignores the N shortcut while loading fails and does not auto-open after retry', async () => {
  let fail = true
  mockFetch(() => {
    if (fail) throw new Error('offline')
    return []
  })
  const user = userEvent.setup()
  render(<SchedulePage />)

  expect(await screen.findByRole('alert')).toBeTruthy()
  await user.keyboard('n')
  fail = false
  await user.click(screen.getByRole('button', { name: '重试' }))
  expect(await screen.findByText('暂无提醒')).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
})
