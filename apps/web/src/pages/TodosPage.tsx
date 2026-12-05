import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { Todo } from '@muse/shared'
import { ModulePage } from '@/components/ModulePage'
import { DateInput } from '@/components/DateInput'
import { DeleteAction } from '@/components/DeleteAction'
import { CheckSquareIcon } from '@/components/icons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  ApiError,
  createTodo,
  deleteTodo,
  listTodos,
  toggleTodo,
  type TodoInput,
} from '@/lib/api'
import { daysUntil, formatDateShort } from '@/lib/format'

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

function TodoRow({ todo, confirming, onConfirming, onChange, onDelete, checkboxRef }: {
  todo: Todo
  checkboxRef: (button: HTMLButtonElement | null) => void
  confirming: boolean
  onConfirming: (value: boolean) => void
  onChange: (updated: Todo) => void
  onDelete: () => Promise<void>
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function toggle() {
    if (pending) return
    setPending(true)
    setError('')
    try {
      onChange(await toggleTodo(todo.id))
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : '更新失败，请重试')
    } finally {
      setPending(false)
    }
  }

  const overdue = !todo.done && todo.dueDate !== null && daysUntil(todo.dueDate) < 0
  return (
    <li className="module-row task-row">
      <Checkbox id={`todo-check-${todo.id}`} ref={checkboxRef} checked={todo.done} aria-disabled={pending} aria-busy={pending}
        onCheckedChange={() => void toggle()} className="task-toggle"
        aria-label={`标记「${todo.title}」为${todo.done ? '未完成' : '已完成'}`} />
      <div className="record-body">
        <label htmlFor={`todo-check-${todo.id}`} className={`record-title block cursor-pointer ${todo.done ? 'text-muted-foreground line-through' : ''}`}>{todo.title}</label>
        <div className="record-meta">
          <Badge variant={todo.done ? 'outline' : priorityVariant[todo.priority]}>{todo.priority}</Badge>
          {todo.dueDate ? (
            <time dateTime={todo.dueDate} className={overdue ? 'text-destructive' : ''}>
              {formatDateShort(todo.dueDate)}　{dueLabel(todo)}
            </time>
          ) : <span>无截止日期</span>}
          {pending && <span role="status">更新中…</span>}
        </div>
        {error && <p role="alert" className="mt-1 text-sm text-destructive">{error}</p>}
      </div>
      <div className="record-actions">
        <DeleteAction label={`删除待办「${todo.title}」`} confirming={confirming} onConfirming={onConfirming} onDelete={onDelete} />
      </div>
    </li>
  )
}

export function TodosPage() {
  const titleField = useRef<HTMLInputElement>(null)
  const createdRow = useRef('')
  const [todos, setTodos] = useState<Todo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState<Todo['priority']>('中')
  const [dueDate, setDueDate] = useState('')
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setTodos(await listTodos())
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
      setFormError('请填写待办内容')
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
      setTitle('')
      setDueDate('')
      setPriority('中')
      setNotice(`已添加待办：${created.title}`)
      setTodos(previous => [...previous, created])
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : '添加失败，请重试')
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
    <ModulePage title="待办" loading={loading} error={error} notice={notice} onRetry={() => void load()}
      action={<Button type="button" className="compose-shortcut" onClick={() => titleField.current?.focus()}>+ 添加待办</Button>}
      summary={`${openCount ? `${openCount} 项未完成` : '没有未完成的待办'}，已完成 ${todos.length - openCount} 项`}>
      <div className="module-layout compose-layout">
        <section className="module-records" aria-labelledby="todo-list-heading">
          <h2 id="todo-list-heading" className="records-heading" tabIndex={-1}>待办清单</h2>
          {ordered.length ? (
            <ul className="record-list">
              {ordered.map(todo => <TodoRow key={todo.id} todo={todo} confirming={confirmDeleteId === todo.id}
                checkboxRef={button => {
                  if (button && createdRow.current === todo.id) {
                    createdRow.current = ''
                    button.focus()
                  }
                }}
                onConfirming={value => setConfirmDeleteId(value ? todo.id : null)}
                onChange={updated => setTodos(previous => previous.map(item => item.id === updated.id ? updated : item))}
                onDelete={() => handleDelete(todo)} />)}
            </ul>
          ) : (
            <div className="module-empty"><CheckSquareIcon /><p>暂无待办</p><button type="button" onClick={() => titleField.current?.focus()}>写下第一件事</button></div>
          )}
        </section>
        <form onSubmit={handleCreate} aria-labelledby="todo-compose-heading" className="module-tools entry-panel">
          <h2 id="todo-compose-heading" className="panel-heading">添加待办</h2>
          <Label htmlFor="todo-title">待办内容</Label>
          <Input ref={titleField} id="todo-title" value={title} onChange={event => setTitle(event.target.value)}
            placeholder="写下要做的事" aria-invalid={Boolean(formError && !title.trim())}
            aria-describedby={formError ? 'todo-form-error' : undefined} className="entry-input" />
          <fieldset className="entry-field">
            <legend className="field-label">优先级</legend>
            <div className="choice-group">
              {(['高', '中', '低'] as const).map(value => (
                <button key={value} type="button" aria-pressed={priority === value} onClick={() => setPriority(value)}>{value}</button>
              ))}
            </div>
          </fieldset>
          <div className="entry-field">
            <Label htmlFor="todo-due">截止日期<span className="field-hint">选填</span></Label>
            <DateInput id="todo-due" value={dueDate} onChange={event => setDueDate(event.target.value)} />
          </div>
          {formError && <p id="todo-form-error" role="alert" className="mt-3 text-sm text-destructive">{formError}</p>}
          <Button type="submit" disabled={creating} className="entry-submit">{creating ? '添加中…' : '添加'}</Button>
        </form>
      </div>
    </ModulePage>
  )
}
