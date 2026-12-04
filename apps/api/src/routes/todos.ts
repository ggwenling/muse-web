import { randomUUID } from 'node:crypto'
import type { Todo } from '@muse/shared'
import { Router } from 'express'
import { isDateOnly } from '../dates.js'
import type { Store } from '../db.js'
import { HttpError } from '../http-error.js'

type TodoFields = Omit<Todo, 'id'>

const priorityOrder = { 高: 0, 中: 1, 低: 2 }

export function compareTodos(left: Todo, right: Todo): number {
  if (left.done !== right.done) return left.done ? 1 : -1
  if (left.dueDate !== right.dueDate) {
    if (left.dueDate === null) return 1
    if (right.dueDate === null) return -1
    return left.dueDate < right.dueDate ? -1 : 1
  }
  return priorityOrder[left.priority] - priorityOrder[right.priority]
}

function readTodoFields(body: unknown): Partial<TodoFields> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'Expected a todo object')
  }

  const { title, priority, dueDate, done } = body as Record<string, unknown>
  const changes: Partial<TodoFields> = {}

  if (title !== undefined) {
    if (typeof title !== 'string' || !title.trim() || title.includes('\0')) {
      throw new HttpError(400, 'Title must be nonempty text')
    }
    changes.title = title.trim()
  }
  if (priority !== undefined) {
    if (priority !== '高' && priority !== '中' && priority !== '低') {
      throw new HttpError(400, 'Priority must be 高, 中, or 低')
    }
    changes.priority = priority
  }
  if (dueDate !== undefined) {
    if (dueDate !== null && !isDateOnly(dueDate)) {
      throw new HttpError(400, 'Due date must be YYYY-MM-DD or null')
    }
    changes.dueDate = dueDate
  }
  if (done !== undefined) {
    if (typeof done !== 'boolean') throw new HttpError(400, 'Done must be a boolean')
    changes.done = done
  }

  return changes
}

function requireTodo(todo: Todo | undefined): Todo {
  if (!todo) throw new HttpError(404, 'Todo not found')
  return todo
}

export function createTodosRouter(store: Store): Router {
  const router = Router()
  router.param('id', (_request, _response, next, id: string) => {
    next(id.includes('\0') ? new HttpError(404, 'Todo not found') : undefined)
  })

  router.get('/', async (_request, response) => {
    response.json((await store.listTodos()).sort(compareTodos))
  })

  router.get('/:id', async (request, response) => {
    response.json(requireTodo(await store.getTodo(request.params.id)))
  })

  router.post('/', async (request, response) => {
    const { title, priority = '中', dueDate = null, done = false } = readTodoFields(request.body)
    if (title === undefined) throw new HttpError(400, 'Title is required')

    const todo = await store.createTodo({ id: randomUUID(), title, priority, dueDate, done })
    response.status(201).json(todo)
  })

  router.put('/:id', async (request, response) => {
    const changes = readTodoFields(request.body)
    if (!Object.keys(changes).length) throw new HttpError(400, 'Provide at least one todo field')
    response.json(requireTodo(await store.updateTodo(request.params.id, changes)))
  })

  router.patch('/:id/toggle', async (request, response) => {
    response.json(requireTodo(await store.toggleTodo(request.params.id)))
  })

  router.delete('/:id', async (request, response) => {
    if (!(await store.deleteTodo(request.params.id))) throw new HttpError(404, 'Todo not found')
    response.status(204).end()
  })

  return router
}
