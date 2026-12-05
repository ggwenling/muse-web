import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { ReminderEvent, Subscription, Todo } from '@muse/shared'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  CalendarIcon,
  CheckSquareIcon,
  ChevronRightIcon,
  LayersIcon,
  PlusIcon,
  WalletIcon,
} from '@/components/icons'
import {
  ApiError,
  getDashboard,
  listReminders,
  listSubscriptions,
  listTodos,
  type DashboardData,
} from '@/lib/api'
import { daysUntil, formatDateShort, formatMoney } from '@/lib/format'

export type HomeNavigateTarget = 'subscriptions' | 'todos' | 'schedule' | 'add-subscription'

function dueLabel(todo: Todo): string {
  if (!todo.dueDate) return '无截止日'
  const days = daysUntil(todo.dueDate)
  if (days === 0) return '今天截止'
  if (days === 1) return '明天截止'
  if (days > 1) return `${days}天后截止`
  return `已逾期${-days}天`
}

export function HomePage({ onNavigate }: { onNavigate: (target: HomeNavigateTarget) => void }) {
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([])
  const [todos, setTodos] = useState<Todo[]>([])
  const [reminders, setReminders] = useState<ReminderEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [dash, subs, items, rems] = await Promise.all([
        getDashboard(),
        listSubscriptions(),
        listTodos(),
        listReminders(),
      ])
      setDashboard(dash)
      setSubscriptions(subs)
      setTodos(items)
      setReminders(rems)
    } catch (error) {
      setError(error instanceof ApiError ? error.message : '加载失败，请重试')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const activeSubscriptions = useMemo(
    () => subscriptions.filter(s => s.status === 'active'),
    [subscriptions],
  )
  const incompleteTodos = useMemo(() => todos.filter(t => !t.done), [todos])

  const nextSubscription = useMemo(() => {
    const sorted = [...activeSubscriptions].sort((a, b) => a.renewalDate.localeCompare(b.renewalDate))
    return sorted[0] ?? null
  }, [activeSubscriptions])

  const urgentTodo = useMemo(() => {
    const sorted = [...incompleteTodos].sort((a, b) => {
      if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate)
      if (a.dueDate) return -1
      if (b.dueDate) return 1
      return 0
    })
    return sorted[0] ?? null
  }, [incompleteTodos])

  const nextReminder = useMemo(() => {
    const sorted = [...reminders].sort((a, b) => a.date.localeCompare(b.date))
    return sorted[0] ?? null
  }, [reminders])

  const today = new Date()
  const month = today.getMonth() + 1
  const day = String(today.getDate()).padStart(2, '0')
  const weekday = today.toLocaleDateString('zh-CN', { weekday: 'long' })
  const localDate = `${today.getFullYear()}-${String(month).padStart(2, '0')}-${day}`
  const header = (
    <header className="home-masthead flex flex-wrap items-center justify-between gap-3 border-b border-border pb-5 sm:pb-6">
      <h1 className="page-title">首页</h1>
      <div className="flex items-center gap-3 sm:gap-5">
        <span className="text-sm text-secondary-foreground">张文灵</span>
        <button type="button" onClick={() => onNavigate('add-subscription')} className="home-add inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-sm font-semibold text-primary-foreground sm:px-4">
          <PlusIcon width={16} height={16} />添加订阅
        </button>
      </div>
    </header>
  )

  if (loading) {
    return (
      <div className="home-dashboard" aria-busy="true">
        {header}
        <p role="status" className="sr-only">加载中…</p>
        <div className="home-layout motion-safe:animate-pulse" aria-hidden="true">
          <div className="home-brief">
            <span className="home-date h-24 bg-muted sm:h-28" />
            <div className="space-y-3">
              <div className="h-4 w-16 rounded bg-muted" />
              <div className="h-6 w-3/4 rounded bg-muted" />
              <div className="h-11 w-24 rounded-lg bg-muted" />
            </div>
          </div>
          <div className="home-counts space-y-3">
            <div className="h-7 w-20 rounded bg-muted" />
            <div className="h-[4.25rem] rounded-lg bg-card" />
          </div>
          <div className="home-modules space-y-3">
            <div className="h-7 w-24 rounded bg-muted" />
            <div className="divide-y divide-border border-y border-border">
              {['todos', 'schedule', 'subscriptions'].map(module => (
                <div key={module} className="flex h-14 items-center gap-3 px-1.5">
                  <span className="h-8 w-8 rounded-lg bg-muted" />
                  <span className="h-4 w-1/2 rounded bg-muted" />
                </div>
              ))}
            </div>
          </div>
          <div className="home-account h-[13.5rem] rounded-xl border border-border bg-card" />
        </div>
      </div>
    )
  }

  if (error || !dashboard) {
    return (
      <div className="home-dashboard">
        {header}
        <Alert variant="destructive" className="mt-6 bg-card">
          <AlertTitle>加载失败</AlertTitle>
          <AlertDescription>{error || '加载失败，请重试'}</AlertDescription>
          <Button type="button" onClick={() => void load()} className="mt-3 min-h-11">重试</Button>
        </Alert>
      </div>
    )
  }

  const dueToday = dashboard.todayTodos.length
  const upcomingRenewals = dashboard.upcomingSubscriptions.length
  const renewalsOnly = dueToday === 0 && upcomingRenewals > 0
  let todayFocus = '今天没有待办和续费提醒。'
  if (dueToday > 0) todayFocus = `今天有 ${dueToday} 个待办。`
  else if (renewalsOnly) todayFocus = `未来 7 天有 ${upcomingRenewals} 笔续费。`

  const counters = [
    { label: '未完成待办', count: incompleteTodos.length, target: 'todos' },
    { label: '待处理提醒', count: reminders.length, target: 'schedule' },
    { label: '生效订阅', count: activeSubscriptions.length, target: 'subscriptions' },
  ] as const

  const modules = [
    {
      target: 'todos', label: '待办', Icon: CheckSquareIcon,
      summary: urgentTodo ? `最紧急：${urgentTodo.title}` : '暂无待办',
      date: urgentTodo?.dueDate, timing: urgentTodo ? dueLabel(urgentTodo) : '',
    },
    {
      target: 'schedule', label: '日程', Icon: CalendarIcon,
      summary: nextReminder ? `最近提醒：${nextReminder.title}` : '暂无提醒',
      date: nextReminder?.date, timing: nextReminder ? formatDateShort(nextReminder.date) : '',
    },
    {
      target: 'subscriptions', label: '订阅', Icon: LayersIcon,
      summary: nextSubscription ? `下一笔：${nextSubscription.name}` : '暂无订阅',
      date: nextSubscription?.renewalDate,
      timing: nextSubscription ? `${formatDateShort(nextSubscription.renewalDate)}续费` : '',
    },
  ] as const

  const monthlyTotal = formatMoney(dashboard.monthlyTotalCNY, 'CNY')

  return (
    <div className="home-dashboard">
      {header}
      <div className="home-layout">
        <section aria-labelledby="today-focus-heading" className="home-brief">
          <time dateTime={localDate} aria-label={`${month}月${day}日${weekday}`} className="home-date">
            <span className="home-month">{month}月</span>
            <span className="home-day">{day}</span>
            <span className="home-weekday">{weekday}</span>
          </time>
          <div className="min-w-0 self-center">
            <h2 id="today-focus-heading" className="text-sm font-medium text-secondary-foreground">今日重点</h2>
            <p className="home-focus-text mb-3 mt-1.5 text-balance font-semibold tracking-tight">{todayFocus}</p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <button type="button" onClick={() => onNavigate(renewalsOnly ? 'subscriptions' : 'todos')} className="home-control inline-flex min-h-11 items-center gap-2 rounded-lg border border-input px-3.5 text-sm font-medium">
                {renewalsOnly ? '查看续费' : '查看待办'}
                <ChevronRightIcon width={14} height={14} />
              </button>
              {dueToday > 0 && upcomingRenewals > 0 && (
                <button type="button" onClick={() => onNavigate('subscriptions')} className="home-control min-h-11 rounded-lg px-2 text-sm text-secondary-foreground underline underline-offset-4">
                  7 天内有 {upcomingRenewals} 笔续费
                </button>
              )}
            </div>
          </div>
        </section>

        <section aria-labelledby="overview-heading" className="home-counts min-w-0">
          <h2 id="overview-heading" className="mb-3 text-lg font-semibold">今日概览</h2>
          <ul className="home-metrics">
            {counters.map(({ target, label, count }) => (
              <li key={target}>
                <button type="button" onClick={() => onNavigate(target)} className="home-control home-metric">
                  <span className="text-xs font-medium text-secondary-foreground">{label}</span>
                  <span className="text-2xl font-semibold leading-tight tabular-nums">{count}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="modules-overview-heading" className="home-modules min-w-0">
          <h2 id="modules-overview-heading" className="mb-3 text-lg font-semibold">各模块概览</h2>
          <ul className="divide-y divide-border border-y border-border">
            {modules.map(({ target, label, summary, date, timing, Icon }) => (
              <li key={target}>
                <button type="button" onClick={() => onNavigate(target)} className="home-control home-module">
                  <span className="home-module-icon"><Icon width={18} height={18} /></span>
                  <span className="home-module-body">
                    <span className="text-base font-medium">{label}</span>
                    <span title={summary} className="line-clamp-2 break-words text-sm text-muted-foreground">{summary}</span>
                  </span>
                  <span className="home-timing">
                    {date ? <time dateTime={date}>{timing}</time> : timing}
                  </span>
                  <ChevronRightIcon width={16} height={16} className="text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="monthly-total-heading" className="home-account min-w-0 rounded-xl border border-border bg-card px-5 pb-2 pt-5 sm:px-6 sm:pt-6">
          <div className="flex items-center gap-2.5">
            <WalletIcon width={18} height={18} className="text-secondary-foreground" />
            <h2 id="monthly-total-heading" className="text-base font-medium"><span>本月订阅</span><span className="ml-1 font-normal text-muted-foreground">{dashboard.monthlyTotalComplete ? '合计' : '小计'}</span></h2>
          </div>
          <p className="home-amount mb-2 mt-5 leading-none text-foreground" style={{ '--amount-length': monthlyTotal.length } as CSSProperties}>
            <span className="mr-1 text-[0.55em] text-secondary-foreground">{monthlyTotal[0]}</span>{monthlyTotal.slice(1)}
          </p>
          <p className="text-sm text-muted-foreground">{dashboard.monthlyTotalComplete ? '折合人民币月度支出' : '汇率暂不可用，仅含可换算币种'}</p>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-x-3 border-t border-dashed border-border pt-1">
            <span className="text-xs text-muted-foreground">{activeSubscriptions.length ? '周期扣费追踪中' : '暂无生效中的订阅'}</span>
            <button type="button" onClick={() => onNavigate('subscriptions')} className="home-control min-h-11 rounded px-2 text-sm font-medium">管理订阅</button>
          </div>
        </section>
      </div>
    </div>
  )
}
