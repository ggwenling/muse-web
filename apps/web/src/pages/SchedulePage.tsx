import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { motion } from 'motion/react'
import type { ReminderEvent } from '@muse/shared'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
        <Alert variant="destructive" className="mt-6">
          <AlertTitle>加载失败</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
          <Button type="button" onClick={() => void load()} className="mt-3 min-h-11">
            重试
          </Button>
        </Alert>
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

      <Card className="mt-6 p-4">
        <form onSubmit={handleCreate} aria-label="添加提醒">
          <div className="flex gap-2">
            <Label htmlFor="reminder-title" className="sr-only">
              提醒内容
            </Label>
            <Input
              id="reminder-title"
              value={title}
              onChange={event => setTitle(event.target.value)}
              placeholder="添加一个提醒…"
              className="min-h-11 flex-1 text-base"
            />
            <Button type="submit" disabled={creating} className="min-h-11 shrink-0 text-base">
              {creating ? '添加中…' : '添加'}
            </Button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Label htmlFor="reminder-date" className="text-sm text-slate-500">
              提醒日期
            </Label>
            <Input
              id="reminder-date"
              type="date"
              value={date}
              onChange={event => setDate(event.target.value)}
              className="min-h-11 w-auto text-base"
            />
            <Label htmlFor="reminder-days" className="ml-2 text-sm text-slate-500">
              提前
            </Label>
            <Input
              id="reminder-days"
              inputMode="numeric"
              value={daysBefore}
              onChange={event => setDaysBefore(event.target.value)}
              className="min-h-11 w-20 text-base"
            />
            <span className="text-sm text-slate-500">天提醒</span>
          </div>
          {formError ? (
            <p role="alert" className="mt-3 text-sm text-red-700">
              {formError}
            </p>
          ) : null}
        </form>
      </Card>

      {reminders.length === 0 ? (
        <Card className="mt-6 p-8 text-center">
          <p className="text-lg font-medium text-slate-900">暂无提醒</p>
          <p className="mt-2 text-slate-500">订阅续费前 3 天会自动生成提醒，或在上方手动添加。</p>
        </Card>
      ) : (
        <Card className="mt-6 overflow-hidden">
          <motion.ul
            initial="hidden"
            animate="show"
            variants={{ hidden: {}, show: { transition: { staggerChildren: 0.035 } } }}
          >
            {reminders.map((reminder, index) => {
              const confirming = confirmDeleteId === reminder.id
              return (
                <motion.li
                  key={reminder.id}
                  variants={{
                    hidden: { opacity: 0, y: 8 },
                    show: { opacity: 1, y: 0, transition: { duration: 0.2, ease: [0.16, 1, 0.3, 1] } },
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
                          <Button
                            type="button"
                            variant="destructive"
                            onClick={() => void handleDelete(reminder.id, reminder.title)}
                            className="min-h-11"
                          >
                            确认删除
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-11"
                          >
                            取消
                          </Button>
                        </span>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setConfirmDeleteId(reminder.id)}
                          aria-label={`删除提醒「${reminder.title}」`}
                          className="min-h-11 shrink-0 text-destructive"
                        >
                          删除
                        </Button>
                      )
                    ) : null}
                  </div>
                </motion.li>
              )
            })}
          </motion.ul>
        </Card>
      )}
    </div>
  )
}
