import { useCallback, useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import type { ReminderEvent, Subscription, Todo } from '@muse/shared'
import { motionTokens } from '@/components/arc/lib/motion-tokens'
import {
  BellIcon,
  CalendarIcon,
  CheckSquareIcon,
  ChevronRightIcon,
  LayersIcon,
  PlusIcon,
  TargetIcon,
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

export type HomeNavigateTarget = 'subscriptions' | 'todos' | 'schedule'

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

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 pb-28 pt-6" aria-busy="true">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">首页</h1>
        <p className="mt-10 text-slate-500">加载中…</p>
      </div>
    )
  }

  if (error || !dashboard) {
    return (
      <div className="mx-auto max-w-3xl px-4 pb-28 pt-6">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">首页</h1>
        <div role="alert" className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-5">
          <p className="text-slate-900">{error || '加载失败，请重试'}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-3 min-h-11 rounded-lg bg-slate-900 px-4 py-2.5 text-base font-medium text-white"
          >
            重试
          </button>
        </div>
      </div>
    )
  }

  const todayFocus =
    dashboard.todayTodos.length === 0 && dashboard.upcomingSubscriptions.length === 0
      ? '今天没有待办和续费提醒。'
      : `${dashboard.todayTodos.length}个待办、${dashboard.upcomingSubscriptions.length}个续费提醒`

  return (
    <div className="mx-auto max-w-3xl px-4 pb-28 pt-6">
      {/* Header */}
      <header className="flex items-center justify-between">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">首页</h1>
        <button
          type="button"
          aria-label="添加订阅"
          onClick={() => onNavigate('subscriptions')}
          className="flex min-h-11 min-w-11 items-center justify-center rounded-full bg-white text-slate-700 shadow-sm ring-1 ring-slate-200"
        >
          <PlusIcon width={20} height={20} />
        </button>
      </header>

      {/* Profile */}
      <div className="mt-6 flex flex-col items-center">
        <div
          aria-hidden="true"
          className="flex h-20 w-20 items-center justify-center rounded-full bg-blue-100 text-3xl font-semibold text-blue-800"
        >
          张
        </div>
        <p className="mt-3 text-2xl font-bold tracking-tight text-slate-900">张文灵</p>
        <p className="mt-1 text-base text-slate-500">今日概览</p>
      </div>

      <motion.div
        initial="hidden"
        animate="show"
        variants={{ hidden: {}, show: { transition: { staggerChildren: motionTokens.stagger.item } } }}
        className="mt-6 space-y-6"
      >
        {/* Stats grid */}
        <motion.section
          variants={{
            hidden: { opacity: 0, y: 8 },
            show: { opacity: 1, y: 0, transition: { duration: motionTokens.duration.standard, ease: [...motionTokens.ease.enter] } },
          }}
          aria-label="数据概览"
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-emerald-600">
                <LayersIcon width={20} height={20} />
              </span>
              <p className="mt-3 text-2xl font-bold text-slate-900">{activeSubscriptions.length}</p>
              <p className="mt-0.5 text-sm text-slate-500">本月订阅</p>
            </div>
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-100 text-blue-600">
                <CheckSquareIcon width={20} height={20} />
              </span>
              <p className="mt-3 text-2xl font-bold text-slate-900">{incompleteTodos.length}</p>
              <p className="mt-0.5 text-sm text-slate-500">未完成待办</p>
            </div>
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-100 text-amber-600">
                <BellIcon width={20} height={20} />
              </span>
              <p className="mt-3 text-2xl font-bold text-slate-900">{reminders.length}</p>
              <p className="mt-0.5 text-sm text-slate-500">待处理提醒</p>
            </div>
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-100 text-indigo-600">
                <WalletIcon width={20} height={20} />
              </span>
              <p className="mt-3 truncate text-2xl font-bold text-slate-900">
                {formatMoney(dashboard.monthlyTotalCNY, 'CNY')}
              </p>
              <p className="mt-0.5 text-sm text-slate-500">
                本月订阅合计{dashboard.monthlyTotalComplete ? '' : '（汇率暂不可用）'}
              </p>
            </div>
          </div>
        </motion.section>

        {/* Today focus */}
        <motion.section
          variants={{
            hidden: { opacity: 0, y: 8 },
            show: { opacity: 1, y: 0, transition: { duration: motionTokens.duration.standard, ease: [...motionTokens.ease.enter] } },
          }}
          aria-labelledby="today-focus-heading"
        >
          <button
            type="button"
            onClick={() => onNavigate('todos')}
            className="flex w-full items-center gap-3 rounded-2xl bg-white p-4 text-left shadow-sm ring-1 ring-slate-200"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-600">
              <TargetIcon width={22} height={22} />
            </span>
            <span className="min-w-0 flex-1">
              <span id="today-focus-heading" className="block text-base font-semibold text-slate-900">
                今日重点
              </span>
              <span className="mt-0.5 block truncate text-sm text-slate-500">{todayFocus}</span>
            </span>
            <ChevronRightIcon width={20} height={20} className="shrink-0 text-slate-400" />
          </button>
        </motion.section>

        {/* Next-up summaries: one line per section, details live in the tabs */}
        <motion.section
          variants={{
            hidden: { opacity: 0, y: 8 },
            show: { opacity: 1, y: 0, transition: { duration: motionTokens.duration.standard, ease: [...motionTokens.ease.enter] } },
          }}
          aria-label="各模块概览"
        >
          <ul className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
            <li className="border-b border-slate-200">
              <button
                type="button"
                onClick={() => onNavigate('subscriptions')}
                className="flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-600">
                  <LayersIcon width={18} height={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-medium text-slate-900">订阅</span>
                  <span className="mt-0.5 block truncate text-sm text-slate-500">
                    {nextSubscription
                      ? `下一笔：${nextSubscription.name} · ${formatDateShort(nextSubscription.renewalDate)}续费`
                      : '暂无订阅'}
                  </span>
                </span>
                <ChevronRightIcon width={20} height={20} className="shrink-0 text-slate-400" />
              </button>
            </li>
            <li className="border-b border-slate-200">
              <button
                type="button"
                onClick={() => onNavigate('todos')}
                className="flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-600">
                  <CheckSquareIcon width={18} height={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-medium text-slate-900">待办</span>
                  <span className="mt-0.5 block truncate text-sm text-slate-500">
                    {urgentTodo ? `最紧急：${urgentTodo.title} · ${dueLabel(urgentTodo)}` : '暂无待办'}
                  </span>
                </span>
                <ChevronRightIcon width={20} height={20} className="shrink-0 text-slate-400" />
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onNavigate('schedule')}
                className="flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-violet-600">
                  <CalendarIcon width={18} height={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-medium text-slate-900">日程</span>
                  <span className="mt-0.5 block truncate text-sm text-slate-500">
                    {nextReminder
                      ? `最近提醒：${nextReminder.title} · ${formatDateShort(nextReminder.date)}`
                      : '暂无提醒'}
                  </span>
                </span>
                <ChevronRightIcon width={20} height={20} className="shrink-0 text-slate-400" />
              </button>
            </li>
          </ul>
        </motion.section>
      </motion.div>
    </div>
  )
}
