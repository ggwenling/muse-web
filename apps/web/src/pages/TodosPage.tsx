import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { Todo } from '@muse/shared'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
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

export function TodosPage() {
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
      setTitle('')
      setDueDate('')
      setPriority('中')
      setNotice(`已添加待办：${created.title}`)
      await load()
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : '添加失败，请重试')
    } finally {
      setCreating(false)
    }
  }

  async function handleToggle(todo: Todo) {
    const updated = await toggleTodo(todo.id)
    setTodos(previous => previous.map(item => (item.id === updated.id ? updated : item)))
  }

  async function handleDelete(id: string, title: string) {
    await deleteTodo(id)
    setTodos(previous => previous.filter(item => item.id !== id))
    setConfirmDeleteId(null)
    setNotice(`已删除待办：${title}`)
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 pb-28 pt-8" aria-busy="true">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">待办</h1>
        <p className="mt-6 text-slate-500">加载中…</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="mx-auto max-w-3xl px-4 pb-28 pt-8">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">待办</h1>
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

  const open = todos.filter(todo => !todo.done)
  const done = todos.filter(todo => todo.done)

  return (
    <div className="mx-auto max-w-3xl px-4 pb-28 pt-8">
      <h1 className="text-3xl font-bold tracking-tight text-slate-900">待办</h1>
      <p className="mt-2 text-base text-slate-600">
        {open.length === 0 ? '没有未完成的待办' : `${open.length} 项未完成`}
        {done.length > 0 ? ` · 已完成 ${done.length} 项` : ''}
      </p>

      {notice ? (
        <p role="status" className="mt-4 text-sm text-slate-600">
          {notice}
        </p>
      ) : null}

      <Card className="mt-6 p-4">
        <form onSubmit={handleCreate} aria-label="添加待办">
          <div className="flex gap-2">
            <Label htmlFor="todo-title" className="sr-only">
              待办内容
            </Label>
            <Input
              id="todo-title"
              value={title}
              onChange={event => setTitle(event.target.value)}
              placeholder="添加一个待办…"
              className="min-h-11 flex-1 text-base"
            />
            <Button type="submit" disabled={creating} className="min-h-11 shrink-0 text-base">
              {creating ? '添加中…' : '添加'}
            </Button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-sm text-slate-500">优先级</span>
            {(['高', '中', '低'] as const).map(value => (
              <Button
                key={value}
                type="button"
                variant={priority === value ? 'default' : 'outline'}
                aria-pressed={priority === value}
                onClick={() => setPriority(value)}
                className="min-h-11 rounded-full"
              >
                {value}
              </Button>
            ))}
            <Label htmlFor="todo-due" className="ml-2 text-sm text-slate-500">
              截止日期
            </Label>
            <Input
              id="todo-due"
              type="date"
              value={dueDate}
              onChange={event => setDueDate(event.target.value)}
              className="min-h-11 w-auto text-base"
            />
          </div>
          {formError ? (
            <p role="alert" className="mt-3 text-sm text-red-700">
              {formError}
            </p>
          ) : null}
        </form>
      </Card>

      {todos.length === 0 ? (
        <Card className="mt-6 p-8 text-center">
          <p className="text-lg font-medium text-slate-900">暂无待办</p>
          <p className="mt-2 text-slate-500">在上方输入框写下第一件事，点「添加」。</p>
        </Card>
      ) : (
        <Card className="mt-6 overflow-hidden">
          <motion.ul
            initial="hidden"
            animate="show"
            variants={{ hidden: {}, show: { transition: { staggerChildren: 0.035 } } }}
          >
            <AnimatePresence initial={false}>
              {todos.map((todo, index) => {
                const overdue = !todo.done && todo.dueDate !== null && daysUntil(todo.dueDate) < 0
                const confirming = confirmDeleteId === todo.id
                return (
                  <motion.li
                    key={todo.id}
                    layout
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className={index === todos.length - 1 ? '' : 'border-b border-slate-200'}
                  >
                    <div className="flex items-center gap-3 px-4 py-3">
                      <span className="flex min-h-11 min-w-11 items-center justify-center">
                        <Checkbox
                          checked={todo.done}
                          onCheckedChange={() => void handleToggle(todo)}
                          aria-label={`标记「${todo.title}」为${todo.done ? '未完成' : '已完成'}`}
                          className="h-6 w-6 rounded-full"
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p
                          className={`truncate text-base ${
                            todo.done ? 'text-slate-400 line-through' : 'text-slate-900'
                          }`}
                        >
                          {todo.title}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-slate-500">
                          <Badge variant={priorityVariant[todo.priority]}>{todo.priority}</Badge>
                          {todo.dueDate ? (
                            <span className={overdue ? 'text-red-700' : ''}>
                              {formatDateShort(todo.dueDate)} · {dueLabel(todo)}
                            </span>
                          ) : (
                            <span>无截止日期</span>
                          )}
                        </p>
                      </div>
                      {confirming ? (
                        <span className="flex shrink-0 gap-2">
                          <Button
                            type="button"
                            variant="destructive"
                            onClick={() => void handleDelete(todo.id, todo.title)}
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
                          onClick={() => setConfirmDeleteId(todo.id)}
                          aria-label={`删除待办「${todo.title}」`}
                          className="min-h-11 shrink-0 text-destructive"
                        >
                          删除
                        </Button>
                      )}
                    </div>
                  </motion.li>
                )
              })}
            </AnimatePresence>
          </motion.ul>
        </Card>
      )}
    </div>
  )
}
