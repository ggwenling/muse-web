import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { ReminderEvent } from '@muse/shared'
import { ModuleEmpty, ModulePage } from '@/components/ModulePage'
import { ComposeDialog } from '@/components/ComposeDialog'
import { DateInput } from '@/components/DateInput'
import { DeleteAction } from '@/components/DeleteAction'
import { CalendarIcon, PlusIcon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ApiError, createReminder, deleteReminder, isAbortError, listReminders } from '@/lib/api'
import { daysUntil, formatDateShort } from '@/lib/format'
import { EASE_EXIT, EASE_OUT_EXPO, itemStaggerDelay, SPRING_LAYOUT, useSafeReducedMotion } from '@/lib/motion'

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

export function SchedulePage({ initialCreate = false }: { initialCreate?: boolean }) {
  const titleField = useRef<HTMLInputElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const createdRow = useRef('')
  const [composeOpen, setComposeOpen] = useState(initialCreate)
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
  const [formErrorPulse, setFormErrorPulse] = useState(0)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [justCreatedId, setJustCreatedId] = useState<string | null>(null)
  const reduced = useSafeReducedMotion()
  const requestId = useRef(0)
  const controllerRef = useRef<AbortController | null>(null)

  const load = useCallback(async () => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    const currentRequest = ++requestId.current
    setLoading(true)
    setError('')
    try {
      const items = await listReminders(controller.signal)
      if (currentRequest !== requestId.current || controller.signal.aborted) return
      setReminders(items)
    } catch (error) {
      if (currentRequest !== requestId.current || isAbortError(error)) return
      setError(error instanceof ApiError ? error.message : '加载失败，请重试')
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
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (loading || error || composeOpen || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.isComposing || document.querySelector('dialog[open]')) return
      if (event.key !== 'n' && event.key !== 'N') return
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return
      event.preventDefault()
      setComposeOpen(true)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [loading, error, composeOpen])

  useEffect(() => {
    if (!justCreatedId) return
    const timer = window.setTimeout(() => setJustCreatedId(null), 950)
    return () => window.clearTimeout(timer)
  }, [justCreatedId])

  useLayoutEffect(() => {
    if (composeOpen || !createdRow.current) return
    document.getElementById(`reminder-title-${createdRow.current}`)?.focus()
    createdRow.current = ''
  }, [composeOpen])

  function openCompose(event: MouseEvent<HTMLButtonElement>) {
    event.currentTarget.focus({ preventScroll: true })
    setComposeOpen(true)
  }

  function dismissCompose() {
    setFormError(null)
    setComposeOpen(false)
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault()
    if (creating) return
    setFormError(null)
    if (!title.trim()) {
      setFormError({ field: 'title', message: '请填写提醒内容' })
      setFormErrorPulse(n => n + 1)
      titleField.current?.focus()
      return
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setFormError({ field: 'date', message: '请选择事项日期' })
      setFormErrorPulse(n => n + 1)
      dateField.current?.focus()
      return
    }
    const days = Number(daysBefore)
    if (!daysBefore.trim() || !reminderDay(date, days)) {
      setFormError({ field: 'days', message: '请填写有效的提前天数，当天提醒可填 0' })
      setFormErrorPulse(n => n + 1)
      daysField.current?.focus()
      return
    }
    setCreating(true)
    try {
      const created = await createReminder({ title: title.trim(), date, daysBefore: days })
      createdRow.current = created.id
      setJustCreatedId(created.id)
      setTitle('')
      setDate('')
      setDaysBefore('3')
      setNotice(`已添加提醒：${created.title}`)
      setReminders(previous => [...previous, created])
      setComposeOpen(false)
    } catch (error) {
      setFormError({ message: error instanceof ApiError ? error.message : '添加失败，请重试' })
      setFormErrorPulse(n => n + 1)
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
    <ModulePage kind="schedule" title="日程" loading={loading} error={error} notice={notice} onNoticeDismiss={() => setNotice('')} onRetry={() => void load()}
      action={<Button ref={addButton} type="button" aria-label="+ 添加提醒" aria-haspopup="dialog" className="module-add" onClick={openCompose}><PlusIcon />添加提醒</Button>}
      summary="订阅续费前 3 天自动提醒。">
      <div className="module-layout module-list-layout">
        <section className="module-records" aria-labelledby="schedule-list-heading">
          <h2 id="schedule-list-heading" className="records-heading" tabIndex={-1}>提醒日历<span className="record-count">{timeline.length} 项</span></h2>
          {timeline.length ? (
            <ul className="record-list">
              <AnimatePresence initial={false}>
                {timeline.map(({ reminder, trigger }, index) => {
                  const justCreated = justCreatedId === reminder.id
                  return (
                    <motion.li
                      key={reminder.id}
                      layout={reduced ? false : 'position'}
                      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reduced ? { opacity: 0, transition: { duration: 0.12 } } : { opacity: 0, x: -12, transition: { duration: 0.17, ease: EASE_EXIT } }}
                      transition={{
                        opacity: { duration: 0.22, ease: EASE_OUT_EXPO, delay: justCreated ? 0 : itemStaggerDelay(index) },
                        y: { duration: 0.26, ease: EASE_OUT_EXPO, delay: justCreated ? 0 : itemStaggerDelay(index) },
                        layout: SPRING_LAYOUT,
                      }}
                      className={`module-row schedule-row ${justCreated ? 'is-just-created' : ''} ${confirmDeleteId === reminder.id ? 'is-confirming-delete' : ''}`}
                    >
                      <time dateTime={trigger} className="schedule-day" aria-label={trigger}>
                        <span>{Number(trigger.slice(5, 7))}月</span><strong>{trigger.slice(8)}</strong>
                      </time>
                      <div className="record-body">
                        <p id={`reminder-title-${reminder.id}`} className="record-title" tabIndex={-1}>{reminder.title}</p>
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
                    </motion.li>
                  )
                })}
              </AnimatePresence>
            </ul>
          ) : (
            <ModuleEmpty icon={<CalendarIcon />} title="暂无提醒" action="添加第一条提醒"
              onAction={openCompose} />
          )}
        </section>
        <ComposeDialog open={composeOpen} title="添加提醒" submitting={creating} noValidate
          fallbackFocus={addButton} onDismiss={dismissCompose} onSubmit={handleCreate}>
          <div className="compose-title-field">
            <Label htmlFor="reminder-title">提醒内容</Label>
            <Input id="reminder-title" name="reminderTitle" autoComplete="off"
              aria-invalid={formError?.field === 'title'}
              aria-describedby={formError?.field === 'title' ? 'reminder-error' : undefined}
              ref={titleField} value={title}
              onChange={event => {
                setTitle(event.target.value)
                if (formError?.field === 'title') setFormError(null)
              }}
              placeholder="例如交水电费…" className="entry-input" />
          </div>
          <div className="entry-field">
            <Label htmlFor="reminder-date">事项日期</Label>
            <DateInput id="reminder-date" name="reminderDate"
              aria-invalid={formError?.field === 'date'}
              aria-describedby={formError?.field === 'date' ? 'reminder-error' : undefined}
              ref={dateField} value={date}
              onChange={event => {
                setDate(event.target.value)
                if (formError?.field === 'date') setFormError(null)
              }} />
          </div>
          <div className="entry-field">
            <Label htmlFor="reminder-days">提前天数</Label>
            <div className="reminder-days-row">
              <Input type="number" min={0} step={1} id="reminder-days" name="reminderDays" autoComplete="off"
              aria-invalid={formError?.field === 'days'}
              aria-describedby={formError?.field === 'days' ? 'reminder-error' : undefined}
              ref={daysField} inputMode="numeric" value={daysBefore}
              onChange={event => {
                setDaysBefore(event.target.value)
                if (formError?.field === 'days') setFormError(null)
              }}
                className="entry-input" />
              <span aria-hidden="true">天</span>
            </div>
          </div>
          <AnimatePresence>
            {preview && (
              <motion.p
                key={preview}
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.12 } }}
                transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                className="mt-3 text-sm text-secondary-foreground"
              >
                将在 <time dateTime={preview}>{formatDateShort(preview)}</time> 提醒
              </motion.p>
            )}
          </AnimatePresence>
          {formError && <p key={formErrorPulse} id="reminder-error" role="alert" className="field-error-shake mt-3 text-sm text-destructive">{formError.message}</p>}
        </ComposeDialog>
      </div>
    </ModulePage>
  )
}
