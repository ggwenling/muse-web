import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { motion } from 'motion/react'
import type { ReminderEvent } from '@muse/shared'
import { motionTokens } from '@/components/arc/lib/motion-tokens'
import { ApiError, createReminder, deleteReminder, listReminders } from '@/lib/api'
import { daysUntil, formatDateShort } from '@/lib/format'

const sourceLabel: Record<ReminderEvent['source'], string> = {
  subscription: '订阅提醒',
  todo: '待办提醒',
  manual: '手动提醒',
}

function triggerLabel(reminder: ReminderEvent): string {
  const days = daysUntil(reminder.date) - reminder.daysBefore
  if (reminder.source === 'subscription') {
    const d = daysUntil(reminder.date)
    if (d === 0) return '今天提醒'
    if (d === 1) return '明天提醒'
    if (d > 1) return `${d}天后提醒`
    return '已提醒'
  }
  if (days === 0) return '今天提醒'
  if (days === 1) return '明天提醒'
  if (days > 1) return `${days}天后提醒`
  return '已提醒'
}

export function SchedulePage() {
  const [reminders, setReminders] = useState<ReminderEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [title, setTitle] = useState('')
  const [date, setDate] = useState('')
  const [daysBefore, setDaysBefore] = useState('3')
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setReminders(await listReminders())
    } catch (error) {
      setError(error instanceof ApiError ? error.message : '加载失败，请重试')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function handleCreate(event: FormEvent) {
    event.preventDefault()
    setFormError('')
    if (!title.trim()) {
      setFormError('请填写提醒内容')
      return
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setFormError('请选择提醒日期')
      return
    }
    const days = Number(daysBefore)
    if (!Number.isInteger(days) || days < 0) {
      setFormError('提前天数须为不小于 0 的整数')
      return
    }
    setCreating(true)
    try {
      const created = await createReminder({ title: title.trim(), date, daysBefore: days })
      setTitle('')
      setDate('')
      setDaysBefore('3')
      setNotice(`已添加提醒：${created.title}`)
      await load()
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : '添加失败，请重试')
    } finally {
      setCreating(false)
    }
  }

  async function handleDelete(id: string, title: string) {
    await deleteReminder(id)
    setReminders(previous => previous.filter(item => item.id !== id))
    setConfirmDeleteId(null)
    setNotice(`已删除提醒：${title}`)
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 pb-28 pt-8" aria-busy="true">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">日程</h1>
        <p className="mt-6 text-slate-500">加载中…</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="mx-auto max-w-3xl px-4 pb-28 pt-8">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">日程</h1>
        <div role="alert" className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-5">
          <p className="text-slate-900">{error}</p>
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

  return (
    <div className="mx-auto max-w-3xl px-4 pb-28 pt-8">
      <h1 className="text-3xl font-bold tracking-tight text-slate-900">日程</h1>
      <p className="mt-2 text-base text-slate-600">
        订阅续费前 3 天会自动生成提醒；也可以手动添加提醒。
      </p>

      {notice ? (
        <p role="status" className="mt-4 text-sm text-slate-600">
          {notice}
        </p>
      ) : null}

      <form
        onSubmit={handleCreate}
        className="mt-6 rounded-2xl border border-slate-200 bg-white p-4"
        aria-label="添加提醒"
      >
        <div className="flex gap-2">
          <label htmlFor="reminder-title" className="sr-only">
            提醒内容
          </label>
          <input
            id="reminder-title"
            value={title}
            onChange={event => setTitle(event.target.value)}
            placeholder="添加一个提醒…"
            className="min-h-11 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
          />
          <button
            type="submit"
            disabled={creating}
            className="min-h-11 shrink-0 rounded-lg bg-slate-900 px-5 py-2.5 text-base font-medium text-white disabled:opacity-50"
          >
            {creating ? '添加中…' : '添加'}
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label htmlFor="reminder-date" className="text-sm text-slate-500">
            提醒日期
          </label>
          <input
            id="reminder-date"
            type="date"
            value={date}
            onChange={event => setDate(event.target.value)}
            className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
          />
          <label htmlFor="reminder-days" className="ml-2 text-sm text-slate-500">
            提前
          </label>
          <input
            id="reminder-days"
            inputMode="numeric"
            value={daysBefore}
            onChange={event => setDaysBefore(event.target.value)}
            className="min-h-11 w-20 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
          />
          <span className="text-sm text-slate-500">天提醒</span>
        </div>
        {formError ? (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {formError}
          </p>
        ) : null}
      </form>

      {reminders.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <p className="text-lg font-medium text-slate-900">暂无提醒</p>
          <p className="mt-2 text-slate-500">订阅续费前 3 天会自动生成提醒，或在上方手动添加。</p>
        </div>
      ) : (
        <motion.ul
          initial="hidden"
          animate="show"
          variants={{ hidden: {}, show: { transition: { staggerChildren: motionTokens.stagger.item } } }}
          className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white"
        >
          {reminders.map((reminder, index) => {
            const confirming = confirmDeleteId === reminder.id
            return (
              <motion.li
                key={reminder.id}
                variants={{
                  hidden: { opacity: 0, y: 8 },
                  show: { opacity: 1, y: 0, transition: { duration: motionTokens.duration.standard, ease: [...motionTokens.ease.enter] } },
                }}
                className={index === reminders.length - 1 ? '' : 'border-b border-slate-200'}
              >
                <div className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base text-slate-900">{reminder.title}</p>
                    <p className="mt-0.5 text-sm text-slate-500">
                      {formatDateShort(reminder.date)} · {sourceLabel[reminder.source]}
                      {reminder.source === 'manual' && reminder.daysBefore > 0
                        ? ` · 提前 ${reminder.daysBefore} 天`
                        : ''}
                      {' · '}
                      {triggerLabel(reminder)}
                    </p>
                  </div>
                  {reminder.source === 'manual' ? (
                    confirming ? (
                      <span className="flex shrink-0 gap-2">
                        <button
                          type="button"
                          onClick={() => void handleDelete(reminder.id, reminder.title)}
                          className="min-h-11 rounded-lg bg-red-600 px-3 text-sm font-medium text-white"
                        >
                          确认删除
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700"
                        >
                          取消
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(reminder.id)}
                        aria-label={`删除提醒「${reminder.title}」`}
                        className="min-h-11 shrink-0 rounded-lg border border-slate-300 bg-white px-3 text-sm text-red-700"
                      >
                        删除
                      </button>
                    )
                  ) : null}
                </div>
              </motion.li>
            )
          })}
        </motion.ul>
      )}
    </div>
  )
}
