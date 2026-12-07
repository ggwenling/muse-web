import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import type { GmailSuggestion, Subscription } from '@muse/shared'
import { GmailDiscovery } from './GmailDiscovery'
import { SubscriptionsPage } from '@/pages/SubscriptionsPage'

const status = { configured: true, connectedEmail: 'person@example.test', geminiAvailable: true }
const suggestion: GmailSuggestion = {
  id: 'suggestion-id',
  name: 'Video Suite',
  price: 8.75,
  currency: 'SGD',
  cycle: '月',
  renewalDate: '2026-12-10',
  category: '视频',
  confidence: 'rule',
}

function mockFetch(handler: (path: string, init?: RequestInit) => unknown) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
    const result = await handler(path, init)
    if (result instanceof Response) return result
    return result === undefined ? new Response(null, { status: 204 }) : Response.json(result)
  })
}

function renderDiscovery() {
  return render(<GmailDiscovery hidden={false} accepted={[]} onReview={vi.fn()} />)
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

test('shows a native authorization action and privacy link after cancellation without changing the active tab', async () => {
  window.history.replaceState({ page: 'subscriptions' }, '', '/?tab=subscriptions&gmail=denied&keep=other')
  const fetch = mockFetch(path => {
    if (path === '/api/gmail/status') return { ...status, connectedEmail: null }
    throw new Error(`Unexpected request: ${path}`)
  })
  renderDiscovery()

  const button = await screen.findByRole('button', { name: '连接 Gmail' })
  expect(button.closest('form')?.getAttribute('method')).toBe('post')
  expect(button.closest('form')?.getAttribute('action')).toBe('/api/gmail/connect')
  expect(screen.getByRole('link', { name: 'Gmail 数据使用' }).getAttribute('href')).toBe('/gmail-privacy')
  expect(screen.getByRole('status').textContent).toBe('已取消 Gmail 授权')
  expect(window.location.search).toBe('?tab=subscriptions&keep=other')
  expect(window.history.state).toEqual({ page: 'subscriptions' })
  expect(fetch).toHaveBeenCalledTimes(1)
})

test.each([
  ['connected', ''],
  ['client_error', 'Google 拒绝了站点的 OAuth 客户端凭据，请检查部署配置。'],
  ['storage_error', '站点未能保存 Gmail 连接，请重试。'],
])('uses verified connection state after callback outcome %s', async (outcome, notice) => {
  window.history.replaceState(null, '', `/?tab=subscriptions&gmail=${outcome}`)
  const fetch = mockFetch(path => {
    if (path === '/api/gmail/status') return { ...status, connectedEmail: null }
    throw new Error(`Unexpected request: ${path}`)
  })
  renderDiscovery()

  expect(await screen.findByRole('button', { name: '连接 Gmail' })).toBeTruthy()
  expect(screen.getByRole('status').textContent).toBe(notice)
  expect(window.location.search).toBe('?tab=subscriptions')
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('automatically scans by rule and only writes an edited suggestion after confirming the review', async () => {
  let saved: Subscription | undefined
  const fetch = mockFetch((path, init) => {
    if (path === '/api/gmail/status') return status
    if (path === '/api/gmail/scan') {
      expect(JSON.parse(String(init?.body))).toEqual({ useGemini: false })
      return [suggestion]
    }
    if (path === '/api/gmail/dismiss') {
      expect(saved?.name).toBe('Video Suite 已核对')
      expect(JSON.parse(String(init?.body))).toEqual({ id: suggestion.id })
      return undefined
    }
    if (path === '/api/subscriptions/monthly-total') return { totalCNY: 0, byCategory: {}, rateDate: '' }
    if (path === '/api/subscriptions' && init?.method === 'POST') {
      saved = { ...JSON.parse(String(init.body)), id: 'saved-subscription' }
      return saved
    }
    if (path === '/api/subscriptions') return saved ? [saved] : []
    throw new Error(`Unexpected request: ${path}`)
  })
  const user = userEvent.setup()

  render(<SubscriptionsPage />)
  const review = await screen.findByRole('button', { name: '核对并添加「Video Suite」' })
  await user.click(review)
  let form = screen.getByRole('region', { name: '核对 Gmail 建议' })
  expect(within(form).getByLabelText('名称')).toHaveProperty('value', 'Video Suite')
  expect(within(form).getByLabelText('金额')).toHaveProperty('value', '8.75')
  expect(within(form).getByLabelText('续费日期')).toHaveProperty('value', '2026-12-10')
  expect(within(form).getByLabelText('来源')).toHaveProperty('value', 'Gmail')
  expect(within(form).getByLabelText('币种').textContent).toContain('SGD')
  await user.click(within(form).getByRole('button', { name: '取消' }))
  expect(document.activeElement).toBe(review)
  expect(fetch.mock.calls.some(([path, init]) => path === '/api/subscriptions' && init?.method === 'POST')).toBe(false)

  await user.click(review)
  form = screen.getByRole('region', { name: '核对 Gmail 建议' })
  await user.type(within(form).getByLabelText('名称'), ' 已核对')
  await user.click(within(form).getByRole('button', { name: '确认添加' }))

  expect(await screen.findByText('Video Suite 已核对')).toBeTruthy()
  expect(saved).toMatchObject({ name: 'Video Suite 已核对', price: 8.75, currency: 'SGD', source: 'Gmail' })
  expect(screen.queryByRole('button', { name: '核对并添加「Video Suite」' })).toBeNull()
  expect(fetch.mock.calls.filter(([path, init]) => path === '/api/subscriptions' && init?.method === 'POST')).toHaveLength(1)
  expect(fetch.mock.calls.filter(([path]) => path === '/api/gmail/dismiss')).toHaveLength(1)
})

test('ignores a suggestion in one action and the next scan leaves it dismissed', async () => {
  let dismissed = false
  const fetch = mockFetch((path, init) => {
    if (path === '/api/gmail/status') return status
    if (path === '/api/gmail/scan') return dismissed ? [] : [suggestion]
    if (path === '/api/gmail/dismiss') {
      expect(JSON.parse(String(init?.body))).toEqual({ id: suggestion.id })
      dismissed = true
      return undefined
    }
    throw new Error(`Unexpected request: ${path}`)
  })
  const user = userEvent.setup()
  renderDiscovery()

  await user.click(await screen.findByRole('button', { name: '忽略建议「Video Suite」' }))
  expect(await screen.findByText('已忽略 Video Suite')).toBeTruthy()
  expect(screen.queryByRole('button', { name: '核对并添加「Video Suite」' })).toBeNull()
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Gmail 发现' }))
  await user.click(screen.getByRole('button', { name: '重新扫描' }))
  expect(await screen.findByText('暂无订阅建议')).toBeTruthy()
  expect(fetch.mock.calls.filter(([path]) => path === '/api/gmail/scan')).toHaveLength(2)
})

test('requires explicit one-scan consent for Gemini, then allows disconnecting Gmail', async () => {
  const scans: boolean[] = []
  mockFetch((path, init) => {
    if (path === '/api/gmail/status') return status
    if (path === '/api/gmail/scan') {
      const { useGemini } = JSON.parse(String(init?.body))
      scans.push(useGemini)
      return []
    }
    if (path === '/api/gmail/disconnect') return undefined
    throw new Error(`Unexpected request: ${path}`)
  })
  const user = userEvent.setup()
  renderDiscovery()

  await screen.findByText('暂无订阅建议')
  const consent = screen.getByRole('checkbox', { name: '同意本次扫描使用 Gemini' })
  const scan = screen.getByRole('button', { name: '用 Gemini 扫描' })
  expect(scan).toHaveProperty('disabled', true)
  expect(scans).toEqual([false])
  await user.click(consent)
  await user.click(scan)
  await waitFor(() => expect(scans).toEqual([false, true]))
  expect(consent).toHaveProperty('checked', false)
  expect(scan).toHaveProperty('disabled', true)
  await user.click(screen.getByRole('button', { name: '断开 Gmail' }))
  expect(await screen.findByRole('button', { name: '连接 Gmail' })).toBeTruthy()
  expect(screen.queryByText(status.connectedEmail)).toBeNull()
})

test('shows a safe reconnection message when Gmail authorization has expired', async () => {
  mockFetch(path => {
    if (path === '/api/gmail/status') return status
    if (path === '/api/gmail/scan') return Response.json({ error: 'Google refresh failed with invalid_grant' }, { status: 401 })
    if (path === '/api/gmail/disconnect') return undefined
    throw new Error(`Unexpected request: ${path}`)
  })
  const user = userEvent.setup()
  renderDiscovery()

  expect((await screen.findByRole('alert')).textContent).toBe('Gmail 授权已失效，请断开后重新连接。')
  expect(screen.getByRole('status').textContent).toBe('')
  await user.click(screen.getByRole('button', { name: '断开 Gmail' }))
  expect(await screen.findByRole('button', { name: '连接 Gmail' })).toBeTruthy()
})
