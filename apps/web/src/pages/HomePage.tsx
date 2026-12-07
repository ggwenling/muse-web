import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { AlertCircle, ArrowUpRight, ChevronDown, CircleCheck, Clock } from 'lucide-react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import type { LedgerEntry, ReminderEvent, Subscription, Todo } from '@muse/shared'
import { PlusIcon, WalletIcon } from '@/components/icons'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  ApiError, getBrowserAccount, getDashboard, isAbortError, listReminders, listSubscriptions, listTodos, type DashboardData,
} from '@/lib/api'
import { formatDateShort, formatLedgerAmount, formatMoney, shiftDateDays, todayInHongKong } from '@/lib/format'
import { getLatestLedgerExpense } from '@/lib/ledger-api'
import {
  EASE_EXIT,
  EASE_OUT_EXPO,
  RollingDigits,
  SPRING_PILL,
  SPRING_POPOVER,
  useCarbonSheen,
  useSafeReducedMotion,
} from '@/lib/motion'

export type HomeNavigateTarget = 'subscriptions' | 'todos' | 'schedule' | 'ledger' | 'add-subscription' | 'add-todo' | 'add-reminder'

const weekdayFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Hong_Kong',
  weekday: 'long',
})

const popoverOrigin: Record<string, { origin: string; offsetY: number }> = {
  'home-date': { origin: 'top left', offsetY: -6 },
  'home-account-menu': { origin: 'top right', offsetY: -6 },
  'home-month': { origin: 'top right', offsetY: -6 },
  'home-new': { origin: 'bottom right', offsetY: 8 },
}

function HomeDisclosure({ className, label, buttonLabel, children }: {
  className: string
  label: ReactNode
  buttonLabel?: string
  children: ReactNode
}) {
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const pointerInside = useRef(false)
  const [open, setOpen] = useState(false)
  const reduced = useSafeReducedMotion()
  const placement = popoverOrigin[className] ?? { origin: 'top left', offsetY: -6 }

  useEffect(() => {
    pointerInside.current = false
    if (!open) return
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false)
    }
    function clearPointer() {
      pointerInside.current = false
    }
    document.addEventListener('pointerdown', dismiss)
    window.addEventListener('pointerup', clearPointer)
    window.addEventListener('pointercancel', clearPointer)
    window.addEventListener('mouseup', clearPointer)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      window.removeEventListener('pointerup', clearPointer)
      window.removeEventListener('pointercancel', clearPointer)
      window.removeEventListener('mouseup', clearPointer)
    }
  }, [open])

  return (
    <div className={`home-disclosure ${className}`} ref={root}
      onPointerDownCapture={() => { if (open) pointerInside.current = true }}
      onMouseDownCapture={() => { if (open) pointerInside.current = true }}
      onBlur={event => {
        if (pointerInside.current && !event.relatedTarget) return
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }} onKeyDown={event => {
      if (!open) return
      if (event.key === 'Escape') {
        setOpen(false)
        trigger.current?.focus()
        return
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
        const items = Array.from(root.current?.querySelectorAll<HTMLButtonElement>('.home-popover button') ?? [])
        if (!items.length) return
        event.preventDefault()
        const current = items.indexOf(document.activeElement as HTMLButtonElement)
        if (event.key === 'Home') items[0].focus()
        else if (event.key === 'End') items[items.length - 1].focus()
        else if (event.key === 'ArrowDown') items[current === -1 ? 0 : (current + 1) % items.length].focus()
        else items[current === -1 ? items.length - 1 : (current - 1 + items.length) % items.length].focus()
      }
    }}>
      <button ref={trigger} type="button" className="home-disclosure-trigger" aria-expanded={open}
        aria-label={buttonLabel} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>{label}</button>
      <AnimatePresence>
        {open && (
          <motion.div
            key="popover"
            className="home-popover"
            id={id}
            tabIndex={-1}
            style={{ transformOrigin: placement.origin }}
            initial={
              reduced
                ? { opacity: 0 }
                : { opacity: 0, y: placement.offsetY, scale: 0.94 }
            }
            animate={
              reduced
                ? { opacity: 1 }
                : { opacity: 1, y: 0, scale: 1 }
            }
            exit={
              className === 'home-account-menu' ? undefined : reduced
                ? { opacity: 0, transition: { duration: 0.1 } }
                : { opacity: 0, y: placement.offsetY * 0.6, scale: 0.96, transition: { duration: 0.13, ease: EASE_EXIT } }
            }
            transition={reduced ? { duration: 0.12 } : SPRING_POPOVER}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

interface HomeData {
  dashboard: DashboardData
  subscriptions: Subscription[]
  todos: Todo[]
  reminders: ReminderEvent[]
}

export function HomePage({ onNavigate }: { onNavigate: (target: HomeNavigateTarget) => void }) {
  const [data, setData] = useState<HomeData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [accountEmail, setAccountEmail] = useState('')
  const [latestExpense, setLatestExpense] = useState<LedgerEntry | null>(null)
  const [period, setPeriod] = useState<'today' | 'week'>('today')
  const periodChanged = useRef(false)
  const reduced = useSafeReducedMotion()
  const requestId = useRef(0)
  const controllerRef = useRef<AbortController | null>(null)
  const { ref: accountRef, sheenProps: accountSheen } = useCarbonSheen<HTMLElement>()

  const load = useCallback(async () => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    const currentRequest = ++requestId.current
    setLoading(true)
    setError('')
    try {
      const [dashboard, subscriptions, todos, reminders] = await Promise.all([
        getDashboard(controller.signal),
        listSubscriptions(controller.signal),
        listTodos(controller.signal),
        listReminders(controller.signal),
      ])
      if (currentRequest !== requestId.current || controller.signal.aborted) return
      setData({ dashboard, subscriptions, todos, reminders })
    } catch (cause) {
      if (currentRequest !== requestId.current || isAbortError(cause)) return
      setError(cause instanceof ApiError ? cause.message : '加载失败，请重试')
    } finally {
      if (currentRequest === requestId.current && !controller.signal.aborted) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    void load()
    return () => {
      controllerRef.current?.abort()
    }
  }, [load])

  useEffect(() => {
    const controller = new AbortController()
    void getBrowserAccount(controller.signal).then(account => {
      if (!controller.signal.aborted) setAccountEmail(account?.email ?? '')
    }, () => {
      // Local Express can serve the dashboard without a Sites browser session.
    })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void getLatestLedgerExpense(controller.signal).then(entry => {
      if (!controller.signal.aborted) setLatestExpense(entry)
    }, () => {})
    return () => controller.abort()
  }, [])

  const now = new Date()
  const today = todayInHongKong(now)
  const [year, monthPart] = today.split('-')
  const month = Number(monthPart)
  const weekday = weekdayFormat.format(now)
  const sunday = shiftDateDays(today, (7 - new Date(`${today}T00:00:00Z`).getUTCDay()) % 7) || today
  const endDate = period === 'today' ? today : sunday

  const active = data?.subscriptions.filter(item => item.status === 'active') ?? []
  const todoCount = data?.todos.filter(item => !item.done && (!item.dueDate || item.dueDate <= endDate)).length ?? 0
  function countReminders(through: string) {
    return data?.reminders.filter(item => {
      const date = item.source === 'subscription' ? item.date : shiftDateDays(item.date, -item.daysBefore)
      return Boolean(date) && date >= today && date <= through
    }).length ?? 0
  }
  const reminderCount = countReminders(endDate)
  const dueToday = data?.dashboard.todayTodos.length ?? 0
  const upcomingRenewals = data?.dashboard.upcomingSubscriptions.length ?? 0
  const dueReminders = period === 'today' ? reminderCount : countReminders(today)
  const digest = [
    dueToday ? `${dueToday} 个到期待办` : '',
    dueReminders ? `${dueReminders} 条提醒` : '',
  ].filter(Boolean).join('、')
  const renewalSummary = upcomingRenewals ? `7 天内有 ${upcomingRenewals} 笔续费` : ''
  const counters = [
    { label: '未完成待办', count: todoCount, target: 'todos' },
    { label: '待处理提醒', count: reminderCount, target: 'schedule' },
    { label: '生效订阅', count: active.length, target: 'subscriptions' },
  ] as const
  const monthAmount = data ? formatMoney(data.dashboard.monthlyTotalCNY, 'CNY').slice(1) : ''
  const decimalPoint = monthAmount.lastIndexOf('.')
  const statusText = loading
    ? '正在加载今日概览…'
    : error
      ? '今日概览暂不可用'
      : [digest && `今天有 ${digest}`, renewalSummary].filter(Boolean).join('，') || '今天没有待办和续费提醒'

  function selectPeriod(next: 'today' | 'week') {
    if (next !== period) periodChanged.current = true
    setPeriod(next)
  }

  return (
    <div className="home-dashboard" aria-busy={loading}>
      <header className="home-masthead">
        <HomeDisclosure className="home-date" label={<><time dateTime={today}>{formatDateShort(today)} · {weekday}</time><ChevronDown className="disclosure-chevron" aria-hidden="true" /></>}>
          <button type="button" className="muse-arrow-trigger" onClick={() => onNavigate('schedule')}>查看日程<ArrowUpRight className="muse-arrow" aria-hidden="true" /></button>
          {upcomingRenewals > 0 && (
            <button type="button" className="muse-arrow-trigger" onClick={() => onNavigate('subscriptions')}>{renewalSummary}<ArrowUpRight className="muse-arrow" aria-hidden="true" /></button>
          )}
        </HomeDisclosure>

        <div className="home-greeting">
          <h1>你好，文灵</h1>
          {accountEmail ? (
            <HomeDisclosure className="home-account-menu" buttonLabel="账号" label={<span className="home-avatar" aria-hidden="true">文</span>}>
              <p className="home-account-email">{accountEmail}</p>
              <form action="/auth/logout" method="post">
                <button type="submit">退出登录</button>
              </form>
            </HomeDisclosure>
          ) : (
            <span className="home-avatar" role="img" aria-label="张文灵">文</span>
          )}
        </div>

        <p className={`home-status ${loading ? 'loading-breathe' : ''} ${error ? 'text-destructive' : ''}`} role="status">
          {error ? (
            <AlertCircle aria-hidden="true" />
          ) : !loading && (digest || renewalSummary) ? (
            <Clock aria-hidden="true" />
          ) : (
            <CircleCheck aria-hidden="true" />
          )}
          <motion.span
            key={statusText}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
          >
            {statusText}
          </motion.span>
        </p>
        {latestExpense && (
          <button type="button" className="home-latest-expense" onClick={() => onNavigate('ledger')}>
            <span>最近一笔支出</span>
            <strong>{formatLedgerAmount(latestExpense.amount, latestExpense.currency)}</strong>
            <time dateTime={latestExpense.date}>{formatDateShort(latestExpense.date)}</time>
            <ArrowUpRight aria-hidden="true" />
          </button>
        )}
      </header>

      {error ? (
        <motion.div
          className="home-error"
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
        >
          <Alert variant="destructive" className="mt-8 bg-card">
            <AlertTitle>加载失败</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
            <Button type="button" onClick={() => void load()} className="mt-3 min-h-11">重试</Button>
          </Alert>
        </motion.div>
      ) : (
        <div className="home-body">
          <section className="home-overview" aria-labelledby="overview-heading">
            <div className="home-overview-head">
              <h2 id="overview-heading">
                <motion.span
                  key={period}
                  className="inline-block"
                  initial={
                    periodChanged.current
                      ? reduced
                        ? { opacity: 0 }
                        : { opacity: 0, y: period === 'week' ? 6 : -6, filter: 'blur(2px)' }
                      : false
                  }
                  animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                  transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
                >
                  {period === 'today' ? '今日概览' : '本周概览'}
                </motion.span>
              </h2>
              <LayoutGroup id="home-period">
                <div className="home-period" role="group" aria-label="概览时段">
                  {([
                    { value: 'today', label: '今日' },
                    { value: 'week', label: '本周' },
                  ] as const).map(({ value, label }) => {
                    const activePeriod = period === value
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={activePeriod}
                        onClick={() => selectPeriod(value)}
                      >
                        {activePeriod && (
                          <motion.span
                            layoutId="home-period-thumb"
                            className="home-period-thumb"
                            aria-hidden="true"
                            transition={SPRING_PILL}
                          />
                        )}
                        <span className="home-period-label">{label}</span>
                      </button>
                    )
                  })}
                </div>
              </LayoutGroup>
            </div>
            <ul className="home-metrics">
              {counters.map(({ label, count, target }) => (
                <li key={target}>
                  <button type="button" aria-label={loading ? `${label}，加载中` : `${count} ${label}`} onClick={() => onNavigate(target)}>
                    <span className={`home-metric-number ${loading ? 'loading-breathe' : ''}`}>
                      {loading ? '—' : <RollingDigits value={String(count)} direction={period === 'week' ? 1 : -1} />}
                    </span>
                    <span className="home-metric-label">{label}<ArrowUpRight aria-hidden="true" /></span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section
            ref={accountRef}
            {...accountSheen}
            className="home-account carbon-surface"
            aria-labelledby="monthly-total-heading"
          >
            <div className="home-account-head">
              <h2 id="monthly-total-heading"><WalletIcon strokeWidth={1.7} />本月订阅</h2>
              <HomeDisclosure className="home-month" label={<>{month}月<ChevronDown className="disclosure-chevron" aria-hidden="true" /></>}>
                <p>{year} 年 {month} 月 · 月度费用</p>
                <p>按当前生效订阅折算，年付金额分摊到 12 个月。</p>
              </HomeDisclosure>
            </div>
            <p className={`home-amount ${loading ? 'loading-breathe' : ''}`}>
              <span className="home-currency">¥</span>
              {loading ? '—' : (
                <span>
                  <RollingDigits value={monthAmount.slice(0, decimalPoint + 1)} />
                  <span className="home-cents">
                    <RollingDigits value={monthAmount.slice(decimalPoint + 1)} />
                  </span>
                </span>
              )}
            </p>
            <p className="home-billing-note">{data?.dashboard.monthlyTotalComplete === false ? '汇率暂不可用，仅含可折算金额' : '折合人民币月度支出'}</p>
            <div className="home-account-footer">
              <span>{loading ? '—' : active.length} 个生效订阅</span>
              <button type="button" onClick={() => onNavigate('subscriptions')}>管理订阅<ArrowUpRight aria-hidden="true" /></button>
            </div>
          </section>
        </div>
      )}

      <HomeDisclosure className="home-new" label={<><PlusIcon />新建</>}>
        <button type="button" onClick={() => onNavigate('add-subscription')}>添加订阅</button>
        <button type="button" onClick={() => onNavigate('add-todo')}>添加待办</button>
        <button type="button" onClick={() => onNavigate('add-reminder')}>添加提醒</button>
      </HomeDisclosure>
    </div>
  )
}
