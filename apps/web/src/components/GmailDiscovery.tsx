import { useCallback, useEffect, useState, type MouseEvent } from 'react'
import type { GmailStatus, GmailSuggestion } from '@muse/shared'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { disconnectGmail, dismissGmailSuggestion, getGmailStatus, scanGmail } from '@/lib/gmail-api'
import '@/gmail.css'

const callbackMessages: Record<string, string> = {
  denied: '已取消 Gmail 授权',
  error: 'Gmail 授权未完成，请重试',
  state_error: 'Gmail 授权会话已失效，请在原标签页重新连接。',
  google_error: 'Google 未返回有效的授权，请重新连接。',
  client_error: 'Google 拒绝了站点的 OAuth 客户端凭据，请检查部署配置。',
  token_error: 'Google 未能完成 Gmail 授权交换，请重试。',
  scope_error: 'Google 返回的权限与 Gmail 只读权限不一致，请重新连接。',
  refresh_error: 'Google 未提供 Gmail 刷新凭据，请重新连接。',
  profile_error: '无法读取 Gmail 账户资料，请检查 Gmail API 配置。',
  storage_error: '站点未能保存 Gmail 连接，请重试。',
}

interface GmailDiscoveryProps {
  hidden: boolean
  accepted: string[]
  onReview: (suggestion: GmailSuggestion, button: HTMLButtonElement) => void
}

export function GmailDiscovery({ hidden, accepted, onReview }: GmailDiscoveryProps) {
  const [status, setStatus] = useState<GmailStatus | null>(null)
  const [suggestions, setSuggestions] = useState<GmailSuggestion[] | null>(null)
  const [pending, setPending] = useState<'scan' | 'dismiss' | 'disconnect' | null>(null)
  const [consent, setConsent] = useState(false)
  const [error, setError] = useState('')
  const [initialOutcome] = useState(() => new URLSearchParams(window.location.search).get('gmail'))
  const [notice, setNotice] = useState(() =>
    initialOutcome && Object.hasOwn(callbackMessages, initialOutcome) ? callbackMessages[initialOutcome] : ''
  )

  useEffect(() => {
    const url = new URL(window.location.href)
    if (!url.searchParams.has('gmail')) return
    url.searchParams.delete('gmail')
    try {
      window.history.replaceState(window.history.state, '', url)
    } catch {
      // An embedded site can restrict history changes.
    }
  }, [])

  const scan = useCallback(async (useGemini: boolean, signal?: AbortSignal) => {
    setPending('scan')
    setConsent(false)
    setError('')
    try {
      const found = await scanGmail(useGemini, signal)
      if (!signal?.aborted) {
        setSuggestions(found)
        setNotice('扫描完成')
      }
    } catch (cause) {
      if (!signal?.aborted) {
        setNotice('')
        setError(cause instanceof ApiError && cause.status === 401
          ? 'Gmail 授权已失效，请断开后重新连接。'
          : '扫描失败，请重试')
      }
    } finally {
      if (!signal?.aborted) setPending(null)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void getGmailStatus(controller.signal).then(result => {
      if (controller.signal.aborted || result?.configured !== true) return
      setStatus(result)
      if (result.connectedEmail) {
        if (initialOutcome === 'connected') setNotice('已连接 Gmail')
        void scan(false, controller.signal)
      }
    }).catch(() => {
      // Gmail availability must not interrupt the subscription page.
    })
    return () => controller.abort()
  }, [initialOutcome, scan])

  async function dismiss(event: MouseEvent<HTMLButtonElement>, suggestion: GmailSuggestion) {
    const button = event.currentTarget
    const heading = button.closest('section')?.querySelector<HTMLElement>('h2')
    setPending('dismiss')
    setError('')
    try {
      await dismissGmailSuggestion(suggestion.id)
      setSuggestions(current => current?.filter(item => item.id !== suggestion.id) ?? [])
      setNotice(`已忽略 ${suggestion.name}`)
      if (document.activeElement === button || document.activeElement === document.body) heading?.focus({ preventScroll: true })
    } catch {
      setError('未能忽略建议，请重试')
    } finally {
      setPending(null)
    }
  }

  async function disconnect(event: MouseEvent<HTMLButtonElement>) {
    const button = event.currentTarget
    const heading = button.closest('section')?.querySelector<HTMLElement>('h2')
    setPending('disconnect')
    setError('')
    try {
      await disconnectGmail()
      setStatus(current => current && { ...current, connectedEmail: null })
      setSuggestions(null)
      setConsent(false)
      setNotice('已断开 Gmail')
      if (document.activeElement === button || document.activeElement === document.body) heading?.focus({ preventScroll: true })
    } catch {
      setError('未能断开 Gmail，请重试')
    } finally {
      setPending(null)
    }
  }

  if (!status) return null
  const visible = suggestions?.filter(suggestion => !accepted.includes(suggestion.id))

  return (
    <section className="entry-panel gmail-discovery" aria-labelledby="gmail-discovery-heading" hidden={hidden}>
      <header className="gmail-discovery-header">
        <h2 id="gmail-discovery-heading" tabIndex={-1} className="records-heading">Gmail 发现</h2>
        <a href="/gmail-privacy">Gmail 数据使用</a>
      </header>
      <p role="status" aria-live="polite" className="gmail-status">
        {pending === 'scan' ? '正在扫描订阅收据…' : notice}
      </p>
      {error && <p role="alert" className="gmail-error">{error}</p>}
      {status.connectedEmail ? (
        <>
          <p className="gmail-email">{status.connectedEmail}</p>
          <div className="gmail-actions">
            <Button type="button" variant="outline" disabled={pending !== null}
              onClick={() => void scan(false)}>重新扫描</Button>
            <Button type="button" variant="ghost" disabled={pending !== null}
              onClick={event => void disconnect(event)}>断开 Gmail</Button>
          </div>
          {status.geminiAvailable && (
            <div className="gmail-gemini">
              <label className="gmail-consent">
                <input type="checkbox" checked={consent} disabled={pending !== null}
                  onChange={event => setConsent(event.target.checked)} aria-describedby="gmail-gemini-disclosure" />
                同意本次扫描使用 Gemini
              </label>
              <p id="gmail-gemini-disclosure">仅将提取出的金额、币种、周期和日期发送给 Google Cloud 的付费 Gemini 服务。</p>
              <Button type="button" variant="outline" disabled={!consent || pending !== null}
                onClick={() => void scan(true)}>用 Gemini 扫描</Button>
            </div>
          )}
          {visible?.length ? (
            <ul className="record-list gmail-suggestions" aria-label="订阅建议">
              {visible.map(suggestion => (
                <li key={suggestion.id} className="gmail-suggestion">
                  <p className="record-title">{suggestion.name}</p>
                  <div className="record-meta">
                    <span>{formatMoney(suggestion.price, suggestion.currency)} / {suggestion.cycle}</span>
                    <time dateTime={suggestion.renewalDate}>{suggestion.renewalDate} 续费</time>
                  </div>
                  <div className="gmail-actions">
                    <Button type="button" variant="outline" disabled={pending !== null}
                      aria-label={`核对并添加「${suggestion.name}」`}
                      onClick={event => onReview(suggestion, event.currentTarget)}>核对并添加</Button>
                    <Button type="button" variant="ghost" disabled={pending !== null}
                      aria-label={`忽略建议「${suggestion.name}」`}
                      onClick={event => void dismiss(event, suggestion)}>忽略</Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : visible && pending !== 'scan' && !error ? <p className="gmail-status">暂无订阅建议</p> : null}
        </>
      ) : (
        <form action="/api/gmail/connect" method="post">
          <p className="gmail-status">连接后会通过 Gmail 只读权限查找订阅收据。</p>
          <Button type="submit" variant="outline">连接 Gmail</Button>
        </form>
      )}
    </section>
  )
}
