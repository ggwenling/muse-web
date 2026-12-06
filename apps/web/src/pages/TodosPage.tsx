import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { CalendarDays, SquareCheckBig } from 'lucide-react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import type { Todo } from '@muse/shared'
import { ModuleEmpty, ModulePage } from '@/components/ModulePage'
import { ComposeDialog } from '@/components/ComposeDialog'
import { DateInput } from '@/components/DateInput'
import { DeleteAction } from '@/components/DeleteAction'
import { PlusIcon } from '@/components/icons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  ApiError,
  createTodo,
  deleteTodo,
  isAbortError,
  listTodos,
  toggleTodo,
  type TodoInput,
} from '@/lib/api'
import { daysUntil, formatDateShort } from '@/lib/format'
import {
  EASE_EXIT,
  EASE_OUT_EXPO,
  itemStaggerDelay,
  SPRING_LAYOUT,
  SPRING_PILL,
  useSafeReducedMotion,
} from '@/lib/motion'

const priorityVariant: Record<Todo['priority'], 'destructive' | 'default' | 'secondary'> = {
  高: 'destructive',
  中: 'default',
  低: 'secondary',
}

function dueLabel(todo: Todo): string {
  if (!todo.dueDate) return '无截止日期'
  const days = daysUntil(todo.dueDate)
  if (days === 0) return '今天截止'
  if (days === 1) return '明天截止'
  if (days > 1) return `${days}天后截止`
  return `已逾期${-days}天`
}

function TodoRow({ todo, index, justCreated, confirming, onConfirming, onChange, onDelete }: {
  todo: Todo
  index: number
  justCreated: boolean
  confirming: boolean
  onConfirming: (value: boolean) => void
  onChange: (updated: Todo) => void
  onDelete: () => Promise<void>
}) {
  const [pending, setPending] = useState(false)
  const [optimisticDone, setOptimisticDone] = useState<boolean | null>(null)
  const [justToggled, setJustToggled] = useState(false)
  const [error, setError] = useState('')
  const [errorPulse, setErrorPulse] = useState(0)
  const reduced = useSafeReducedMotion()
  const isDone = optimisticDone ?? todo.done

  useEffect(() => {
    if (!justToggled) return
    const timer = window.setTimeout(() => setJustToggled(false), 360)
    return () => window.clearTimeout(timer)
  }, [justToggled])

  async function toggle() {
    if (pending) return
    const nextDone = !todo.done
    setPending(true)
    setError('')
    setOptimisticDone(nextDone)
    setJustToggled(true)
    try {
      const updated = await toggleTodo(todo.id)
      setOptimisticDone(null)
      onChange(updated)
    } catch (cause) {
      setOptimisticDone(null)
      setJustToggled(false)
      setError(cause instanceof ApiError ? cause.message : '更新失败，请重试')
      setErrorPulse(n => n + 1)
    } finally {
      setPending(false)
    }
  }

  const overdue = !isDone && todo.dueDate !== null && daysUntil(todo.dueDate) < 0
  return (
    <motion.li
      layout={reduced ? false : 'position'}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduced ? { opacity: 0, transition: { duration: 0.12 } } : { opacity: 0, x: -12, transition: { duration: 0.17, ease: EASE_EXIT } }}
      transition={{
        opacity: { duration: 0.22, ease: EASE_OUT_EXPO, delay: justCreated ? 0 : itemStaggerDelay(index) },
        y: { duration: 0.26, ease: EASE_OUT_EXPO, delay: justCreated ? 0 : itemStaggerDelay(index) },
        layout: SPRING_LAYOUT,
      }}
      className={`module-row task-row ${justCreated ? 'is-just-created' : ''} ${confirming ? 'is-confirming-delete' : ''}`}
    >
      <Checkbox id={`todo-check-${todo.id}`} checked={isDone} aria-disabled={pending} aria-busy={pending}
        onCheckedChange={() => void toggle()} className={`task-toggle ${justToggled ? 'is-just-toggled' : ''}`}
        aria-label={`标记「${todo.title}」为${isDone ? '未完成' : '已完成'}`} />
      <div className="record-body">
        <label htmlFor={`todo-check-${todo.id}`} className={`record-title block cursor-pointer ${isDone ? 'text-muted-foreground' : ''}`}>
          <span className={`todo-title-text ${isDone ? 'is-done' : ''}`}>{todo.title}</span>
        </label>
        <div className="record-meta">
          <Badge variant={isDone ? 'outline' : priorityVariant[todo.priority]}>{todo.priority}</Badge>
          {todo.dueDate ? (
            <time dateTime={todo.dueDate} className={overdue ? 'text-destructive' : ''}>
              {formatDateShort(todo.dueDate)}　{dueLabel(todo)}
            </time>
          ) : <span>无截止日期</span>}
          {pending && <span role="status" className="loading-breathe">更新中…</span>}
        </div>
        {error && <p key={errorPulse} role="alert" className="field-error-shake mt-1 text-sm text-destructive">{error}</p>}
      </div>
      <div className="record-actions">
        <DeleteAction label={`删除待办「${todo.title}」`} confirming={confirming} onConfirming={onConfirming} onDelete={onDelete} />
      </div>
    </motion.li>
  )
}

export function TodosPage({ initialCreate = false }: { initialCreate?: boolean }) {
  const titleField = useRef<HTMLInputElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const createdRow = useRef('')
  const [composeOpen, setComposeOpen] = useState(initialCreate)
  const [todos, setTodos] = useState<Todo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState<Todo['priority']>('中')
  const [dueDate, setDueDate] = useState('')
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState('')
  const [formErrorPulse, setFormErrorPulse] = useState(0)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [justCreatedId, setJustCreatedId] = useState<string | null>(null)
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
      const items = await listTodos(controller.signal)
      if (currentRequest !== requestId.current || controller.signal.aborted) return
      setTodos(items)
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
    document.getElementById(`todo-check-${createdRow.current}`)?.focus()
    createdRow.current = ''
  }, [composeOpen])

  function openCompose(event: MouseEvent<HTMLButtonElement>) {
    event.currentTarget.focus({ preventScroll: true })
    setComposeOpen(true)
  }

  function dismissCompose() {
    setFormError('')
    setComposeOpen(false)
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault()
    if (creating) return
    setFormError('')
    if (!title.trim()) {
      setFormError('请填写待办内容')
      setFormErrorPulse(n => n + 1)
      titleField.current?.focus()
      return
    }
    setCreating(true)
    try {
      const input: TodoInput = {
        title: title.trim(),
        priority,
        dueDate: dueDate || null,
        done: false,
      }
      const created = await createTodo(input)
      createdRow.current = created.id
      setJustCreatedId(created.id)
      setTitle('')
      setDueDate('')
      setPriority('中')
      setNotice(`已添加待办：${created.title}`)
      setTodos(previous => [...previous, created])
      setComposeOpen(false)
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : '添加失败，请重试')
      setFormErrorPulse(n => n + 1)
    } finally {
      setCreating(false)
    }
  }

  async function handleDelete(todo: Todo) {
    await deleteTodo(todo.id)
    setTodos(previous => previous.filter(item => item.id !== todo.id))
    setConfirmDeleteId(current => current === todo.id ? null : current)
    setNotice(`已删除待办：${todo.title}`)
  }

  const openCount = todos.filter(todo => !todo.done).length
  const priorities = { 高: 0, 中: 1, 低: 2 }
  const ordered = [...todos].sort((a, b) =>
    Number(a.done) - Number(b.done) ||
    Number(a.dueDate === null) - Number(b.dueDate === null) ||
    (a.dueDate ?? '').localeCompare(b.dueDate ?? '') ||
    priorities[a.priority] - priorities[b.priority]
  )

  return (
    <ModulePage kind="todos" title="待办" loading={loading} error={error} notice={notice} onNoticeDismiss={() => setNotice('')} onRetry={() => void load()}
      action={<Button ref={addButton} type="button" aria-label="+ 添加待办" aria-haspopup="dialog" className="module-add" onClick={openCompose}><PlusIcon />添加待办</Button>}
      summary={`${openCount ? `${openCount} 项未完成` : '没有未完成的待办'}，已完成 ${todos.length - openCount} 项`}>
      <div className="module-layout module-list-layout">
        <section className="module-records" aria-labelledby="todo-list-heading">
          <h2 id="todo-list-heading" className="records-heading" tabIndex={-1}>待办清单</h2>
          {ordered.length ? (
            <ul className="record-list">
              <AnimatePresence initial={false}>
                {ordered.map((todo, index) => (
                  <TodoRow
                    key={todo.id}
                    todo={todo}
                    index={index}
                    justCreated={justCreatedId === todo.id}
                    confirming={confirmDeleteId === todo.id}
                    onConfirming={value => setConfirmDeleteId(value ? todo.id : null)}
                    onChange={updated => setTodos(previous => previous.map(item => item.id === updated.id ? updated : item))}
                    onDelete={() => handleDelete(todo)}
                  />
                ))}
              </AnimatePresence>
            </ul>
          ) : (
            <ModuleEmpty icon={<SquareCheckBig aria-hidden="true" />} title="暂无待办" action="写下第一件事"
              onAction={openCompose} />
          )}
        </section>
        <ComposeDialog open={composeOpen} title="添加待办" submitting={creating}
          fallbackFocus={addButton} onDismiss={dismissCompose} onSubmit={handleCreate}>
          <div className="compose-title-field">
            <Label htmlFor="todo-title">待办内容</Label>
            <Input ref={titleField} id="todo-title" name="todoTitle" autoComplete="off" value={title}
              onChange={event => {
                setTitle(event.target.value)
                if (formError) setFormError('')
              }}
              placeholder="写下要做的事…" aria-invalid={Boolean(formError && !title.trim())}
              aria-describedby={formError ? 'todo-form-error' : undefined} className="entry-input" />
          </div>
          <div className="entry-field todo-priority">
            <span id="todo-priority-label" className="field-label">优先级</span>
            <LayoutGroup id="todo-priority">
              <div className="choice-group" role="group" aria-labelledby="todo-priority-label">
                {(['高', '中', '低'] as const).map(value => {
                  const selected = priority === value
                  return (
                    <button key={value} type="button" aria-pressed={selected} onClick={() => setPriority(value)}>
                      {selected && (
                        <motion.span
                          layoutId="todo-priority-thumb"
                          className="choice-thumb"
                          aria-hidden="true"
                          transition={SPRING_PILL}
                        />
                      )}
                      <span className="choice-label">{value}</span>
                    </button>
                  )
                })}
              </div>
            </LayoutGroup>
          </div>
          <div className="entry-field">
            <Label htmlFor="todo-due">截止日期<span className="field-hint">选填</span></Label>
            <DateInput id="todo-due" name="todoDueDate" value={dueDate} onChange={event => setDueDate(event.target.value)}
              calendarIcon={<CalendarDays size={16} aria-hidden="true" />} />
          </div>
          {formError && <p key={formErrorPulse} id="todo-form-error" role="alert" className="field-error-shake mt-3 text-sm text-destructive">{formError}</p>}
        </ComposeDialog>
      </div>
    </ModulePage>
  )
}
