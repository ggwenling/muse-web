import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { ReminderEvent } from '@muse/shared'
import { ModulePage } from '@/components/ModulePage'
import { DateInput } from '@/components/DateInput'
import { DeleteAction } from '@/components/DeleteAction'
import { CalendarIcon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ApiError, createReminder, deleteReminder, listReminders } from '@/lib/api'
import { daysUntil, formatDateShort } from '@/lib/format'

const sourceLabel: Record<ReminderEvent['source'], string> = {
  subscription: '订阅提醒',
  todo: '待办提醒',
  manual: '手动提醒',
}

function reminderDay(date: string, daysBefore: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(daysBefore) || daysBefore < 0) return ''
  const time = Date.parse(date) - daysBefore * 86_400_000
  return Number.isFinite(time) && time >= Date.parse('0001-01-01') ? new Date(time).toISOString().slice(0, 10) : ''
}

function triggerLabel(date: string): string {
  const days = daysUntil(date)
  if (days === 0) return '今天提醒'
  if (days === 1) return '明天提醒'
  return days > 0 ? `${days}天后提醒` : '提醒日期已过'
}

export function SchedulePage() {
  const titleField = useRef<HTMLInputElement>(null)
  const createdRow = useRef('')
  const dateField = useRef<HTMLInputElement>(null)
  const daysField = useRef<HTMLInputElement>(null)
  const [reminders, setReminders] = useState<ReminderEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [title, setTitle] = useState('')
  const [date, setDate] = useState('')
  const [daysBefore, setDaysBefore] = useState('3')
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState<{ field?: 'title' | 'date' | 'days'; message: string } | null>(null)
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
    setFormError(null)
    if (!title.trim()) {
      setFormError({ field: 'title', message: '请填写提醒内容' })
      titleField.current?.focus()
      return
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setFormError({ field: 'date', message: '请选择事项日期' })
      dateField.current?.focus()
      return
    }
    const days = Number(daysBefore)
    if (!daysBefore.trim() || !reminderDay(date, days)) {
      setFormError({ field: 'days', message: '请填写有效的提前天数，当天提醒可填 0' })
      daysField.current?.focus()
      return
    }
    setCreating(true)
    try {
      const created = await createReminder({ title: title.trim(), date, daysBefore: days })
      createdRow.current = created.id
      setTitle('')
      setDate('')
      setDaysBefore('3')
      setNotice(`已添加提醒：${created.title}`)
      setReminders(previous => [...previous, created])
    } catch (error) {
      setFormError({ message: error instanceof ApiError ? error.message : '添加失败，请重试' })
    } finally {
      setCreating(false)
    }
  }

  async function handleDelete(id: string, title: string) {
    await deleteReminder(id)
    setReminders(previous => previous.filter(item => item.id !== id))
    setConfirmDeleteId(current => current === id ? null : current)
    setNotice(`已删除提醒：${title}`)
  }

  const timeline = reminders.map(reminder => ({
    reminder,
    // Subscription reminders already store the trigger date.
    trigger: reminder.source === 'subscription' ? reminder.date : reminderDay(reminder.date, reminder.daysBefore),
  })).sort((a, b) => a.trigger.localeCompare(b.trigger) || a.reminder.date.localeCompare(b.reminder.date))
  const preview = daysBefore.trim() ? reminderDay(date, Number(daysBefore)) : ''

  return (
    <ModulePage title="日程" loading={loading} error={error} notice={notice} onRetry={() => void load()}
      action={<Button type="button" className="compose-shortcut" onClick={() => titleField.current?.focus()}>+ 添加提醒</Button>}
      summary="订阅续费前 3 天自动提醒。">
      <div className="module-layout compose-layout">
        <section className="module-records" aria-labelledby="schedule-list-heading">
          <h2 id="schedule-list-heading" className="records-heading" tabIndex={-1}>提醒日历<span className="record-count">{timeline.length} 项</span></h2>
          {timeline.length ? (
            <ul className="record-list">
              {timeline.map(({ reminder, trigger }) => (
                <li key={reminder.id} className="module-row schedule-row">
                  <time dateTime={trigger} className="schedule-day" aria-label={trigger}>
                    <span>{Number(trigger.slice(5, 7))}月</span><strong>{trigger.slice(8)}</strong>
                  </time>
                  <div className="record-body">
                    <p className="record-title" tabIndex={-1} ref={element => {
                      if (element && createdRow.current === reminder.id) {
                        createdRow.current = ''
                        element.focus()
                      }
                    }}>{reminder.title}</p>
                    <div className="record-meta">
                      <span>{sourceLabel[reminder.source]}</span><span>{triggerLabel(trigger)}</span>
                      {reminder.source !== 'subscription' && reminder.daysBefore > 0 && (
                        <span>事项在 <time dateTime={reminder.date}>{formatDateShort(reminder.date)}</time>，提前 {reminder.daysBefore} 天</span>
                      )}
                    </div>
                  </div>
                  {reminder.source === 'manual' && <div className="record-actions">
                    <DeleteAction label={`删除提醒「${reminder.title}」`} confirming={confirmDeleteId === reminder.id}
                      onConfirming={value => setConfirmDeleteId(value ? reminder.id : null)}
                      onDelete={() => handleDelete(reminder.id, reminder.title)} />
                  </div>}
                </li>
              ))}
            </ul>
          ) : (
            <div className="module-empty"><CalendarIcon /><p>暂无提醒</p><button type="button" onClick={() => titleField.current?.focus()}>添加第一条提醒</button></div>
          )}
        </section>
        <form noValidate onSubmit={handleCreate} aria-labelledby="reminder-compose-heading" className="module-tools entry-panel">
          <h2 id="reminder-compose-heading" className="panel-heading">添加提醒</h2>
          <Label htmlFor="reminder-title">提醒内容</Label>
          <Input id="reminder-title"
              aria-invalid={formError?.field === 'title'}
              aria-describedby={formError?.field === 'title' ? 'reminder-error' : undefined}
              ref={titleField} value={title} onChange={event => setTitle(event.target.value)}
            placeholder="例如交水电费" className="entry-input" />
          <div className="entry-field">
            <Label htmlFor="reminder-date">事项日期</Label>
            <DateInput id="reminder-date"
              aria-invalid={formError?.field === 'date'}
              aria-describedby={formError?.field === 'date' ? 'reminder-error' : undefined}
              ref={dateField} value={date} onChange={event => setDate(event.target.value)} />
          </div>
          <div className="entry-field">
            <Label htmlFor="reminder-days">提前天数</Label>
            <div className="mt-1.5 flex items-center gap-2">
              <Input type="number" min={0} step={1} id="reminder-days"
              aria-invalid={formError?.field === 'days'}
              aria-describedby={formError?.field === 'days' ? 'reminder-error' : undefined}
              ref={daysField} inputMode="numeric" value={daysBefore} onChange={event => setDaysBefore(event.target.value)}
                className="min-h-11 min-w-0 flex-1 text-base tabular-nums" />
              <span className="text-sm text-muted-foreground">天</span>
            </div>
          </div>
          {preview && <p className="mt-3 text-sm text-secondary-foreground">将在 <time dateTime={preview}>{formatDateShort(preview)}</time> 提醒</p>}
          {formError && <p id="reminder-error" role="alert" className="mt-3 text-sm text-destructive">{formError.message}</p>}
          <Button type="submit" disabled={creating} className="entry-submit">{creating ? '添加中…' : '添加'}</Button>
        </form>
      </div>
    </ModulePage>
  )
}
