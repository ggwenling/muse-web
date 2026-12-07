import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import type { Subscription } from '@muse/shared'
import { SubscriptionsPage } from './SubscriptionsPage'

const subscriptions: Subscription[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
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
    id: '22222222-2222-4222-8222-222222222222',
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
  vi.unstubAllGlobals()
})

test('opens the touch editor at its heading and focuses the first invalid field on submit', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
  mockFetch(url => url.endsWith('monthly-total')
    ? { totalCNY: 0, byCategory: {}, rateDate: '2026-12-05' }
    : [])
  const user = userEvent.setup()
  render(<SubscriptionsPage initialCreate />)
  const heading = await screen.findByRole('heading', { name: '添加订阅' })
  expect(document.activeElement).toBe(heading)
  await user.click(screen.getByRole('button', { name: '添加订阅' }))
  expect(document.activeElement).toBe(screen.getByLabelText('名称'))
})

test('renders subscriptions and the monthly total', async () => {
  mockFetch(url => {
    if (url === '/api/subscriptions') return subscriptions
    if (url === '/api/subscriptions/monthly-total') {
      return { totalCNY: 288.5, byCategory: { AI: 216.5, 音乐: 72 }, rateDate: '2026-12-05' }
    }
    throw new Error(`unexpected ${url}`)
  })

  render(<SubscriptionsPage />)

  await waitFor(() => {
    expect(screen.getByText('ChatGPT Plus')).toBeTruthy()
  })
  expect(screen.getByText('Spotify')).toBeTruthy()
  expect(screen.getByText(/每月合计/)).toBeTruthy()
  expect(screen.getByText(/288\.50/)).toBeTruthy()
  expect(screen.getByText('AI')).toBeTruthy()
  expect(screen.getByText('音乐')).toBeTruthy()
  expect(screen.getByRole('button', { name: '编辑订阅「ChatGPT Plus」' })).toBeTruthy()
  expect(screen.getByRole('button', { name: '删除订阅「ChatGPT Plus」' })).toBeTruthy()
  expect(screen.getByRole('button', { name: '编辑订阅「Spotify」' })).toBeTruthy()
  expect(screen.getByRole('button', { name: '删除订阅「Spotify」' })).toBeTruthy()
})

test('shows the empty state when there are no subscriptions', async () => {
  mockFetch(url => {
    if (url === '/api/subscriptions') return []
    if (url === '/api/subscriptions/monthly-total') {
      return { totalCNY: 0, byCategory: {}, rateDate: '2026-12-05' }
    }
    throw new Error(`unexpected ${url}`)
  })

  render(<SubscriptionsPage />)

  await waitFor(() => {
    expect(screen.getByText('暂无订阅')).toBeTruthy()
  })
})

test('shows an error and retry when loading fails', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'))

  render(<SubscriptionsPage />)

  await waitFor(() => {
    expect(screen.getByRole('alert')).toBeTruthy()
  })
  expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
})

test('opens the create form and submits a new subscription', async () => {
  const created: Subscription = {
    id: '33333333-3333-4333-8333-333333333333',
    name: 'Google AI Pro',
    price: 145,
    currency: 'CNY',
    cycle: '月',
    renewalDate: '2026-12-20',
    category: 'AI',
    source: 'Google Play',
    status: 'active',
  }
  mockFetch((url, init) => {
    if (url === '/api/subscriptions' && init?.method === 'POST') return created
    if (url === '/api/subscriptions') return subscriptions
    if (url === '/api/subscriptions/monthly-total') {
      return { totalCNY: 288.5, byCategory: {}, rateDate: '2026-12-05' }
    }
    throw new Error(`unexpected ${url}`)
  })

  const user = userEvent.setup()
  render(<SubscriptionsPage />)
  await waitFor(() => {
    expect(screen.getByText('ChatGPT Plus')).toBeTruthy()
  })

  await user.click(screen.getByRole('button', { name: '添加订阅' }))
  expect(document.activeElement).toBe(screen.getByLabelText('名称'))
  await user.click(screen.getByRole('button', { name: '添加订阅' }))
  expect(document.activeElement).toBe(screen.getByLabelText('名称'))
  await user.type(screen.getByLabelText('名称'), 'Google AI Pro')
  await user.type(screen.getByLabelText('金额'), '145')
  await user.type(screen.getByLabelText('续费日期'), '2026-12-20')
  await user.type(screen.getByLabelText('来源'), 'Google Play')
  await user.click(screen.getByRole('button', { name: '添加订阅' }))

  await waitFor(() => {
    expect(screen.getByText('Google AI Pro')).toBeTruthy()
  })
  expect(screen.getByText(/已添加 Google AI Pro/)).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '添加订阅' }))
})

test('deletes a subscription after confirming', async () => {
  mockFetch((url, init) => {
    if (url === '/api/subscriptions/22222222-2222-4222-8222-222222222222' && init?.method === 'DELETE') {
      return undefined
    }
    if (url === '/api/subscriptions') return subscriptions
    if (url === '/api/subscriptions/monthly-total') {
      return { totalCNY: 288.5, byCategory: {}, rateDate: '2026-12-05' }
    }
    throw new Error(`unexpected ${url}`)
  })

  const user = userEvent.setup()
  render(<SubscriptionsPage />)
  await waitFor(() => {
    expect(screen.getByText('Spotify')).toBeTruthy()
  })

  const spotifyRow = screen.getByText('Spotify').closest('li')
  if (!spotifyRow) throw new Error('Spotify row not found')
  await user.click(within(spotifyRow).getByRole('button', { name: '删除订阅「Spotify」' }))
  await user.click(screen.getByRole('button', { name: '确认删除' }))

  await waitFor(() => {
    expect(screen.queryByText('Spotify')).toBeNull()
  })
  expect(screen.getByText(/已删除 Spotify/)).toBeTruthy()
})

test('returns keyboard focus to the same edit button after cancelling', async () => {
  mockFetch(url => url.endsWith('monthly-total')
    ? { totalCNY: 0, byCategory: {}, rateDate: '2026-12-05' }
    : subscriptions)
  const user = userEvent.setup()
  render(<SubscriptionsPage />)
  const row = (await screen.findByText('ChatGPT Plus')).closest('li')!
  const opener = within(row).getByRole('button', { name: '编辑订阅「ChatGPT Plus」' })
  await user.click(opener)
  expect(document.activeElement).toBe(screen.getByLabelText('名称'))
  await user.click(screen.getByRole('button', { name: '取消' }))
  expect(document.activeElement).toBe(opener)
})

test('does not cancel the subscription form when Escape closes a Select menu or IME composition', async () => {
  mockFetch(url => url.endsWith('monthly-total')
    ? { totalCNY: 0, byCategory: {}, rateDate: '2026-12-05' }
    : subscriptions)
  const user = userEvent.setup()
  render(<SubscriptionsPage />)

  await user.click(await screen.findByRole('button', { name: '添加订阅' }))
  const nameInput = screen.getByLabelText('名称') as HTMLInputElement
  await user.type(nameInput, 'Notion')

  // Escape during CJK IME composition must not cancel the form.
  fireEvent.keyDown(nameInput, { key: 'Escape', isComposing: true })
  expect(screen.getByLabelText('名称')).toBeTruthy()
  expect(nameInput.value).toBe('Notion')

  // Escape while a Radix Select menu is open closes the menu without discarding the form.
  const categoryTrigger = screen.getByRole('combobox', { name: '分类' })
  const originalScrollIntoView = Element.prototype.scrollIntoView
  Element.prototype.scrollIntoView = vi.fn()
  try {
    categoryTrigger.focus()
    await user.keyboard('{ArrowDown}')
    expect(await screen.findByRole('listbox')).toBeTruthy()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
    expect((screen.getByLabelText('名称') as HTMLInputElement).value).toBe('Notion')

    // Plain Escape with no open Select or IME cancels the form cleanly.
    await user.keyboard('{Escape}')
    expect(screen.queryByLabelText('名称')).toBeNull()
  } finally {
    Element.prototype.scrollIntoView = originalScrollIntoView
  }
})

test('ignores the N shortcut while loading or showing an error', async () => {
  let fail = true
  mockFetch(url => {
    if (fail) throw new Error('offline')
    if (url.endsWith('monthly-total')) return { totalCNY: 0, byCategory: {}, rateDate: '2026-12-05' }
    return []
  })
  const user = userEvent.setup()
  render(<SubscriptionsPage />)

  expect(await screen.findByRole('alert')).toBeTruthy()
  await user.keyboard('n')
  fail = false
  await user.click(screen.getByRole('button', { name: '重试' }))
  expect(await screen.findByText('暂无订阅')).toBeTruthy()
  expect(screen.queryByLabelText('名称')).toBeNull()
})
