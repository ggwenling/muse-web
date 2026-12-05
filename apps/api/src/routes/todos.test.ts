import request from 'supertest'
import { expect, test } from 'vitest'
import { createApp } from '../index.js'

test('creates, reads, edits and deletes a todo', async () => {
  const api = request(createApp())

  await api.get('/api/todos').expect(200, [])

  const { body: created } = await api.post('/api/todos').send({ title: '  交报告  ' }).expect(201)
  expect(created).toEqual({
    id: expect.any(String),
    title: '交报告',
    priority: '中',
    dueDate: null,
    done: false,
  })

  const todoPath = `/api/todos/${created.id}`
  await api.get(todoPath).expect(200, created)

  const edited = { ...created, title: '交项目报告', priority: '高', dueDate: '2026-12-10' }
  await api.put(todoPath).send({
    title: edited.title,
    priority: edited.priority,
    dueDate: edited.dueDate,
  }).expect(200, edited)
  await api.get('/api/todos').expect(200, [edited])

  const undated = { ...edited, dueDate: null }
  await api.put(todoPath).send({ dueDate: null }).expect(200, undated)
  await api.get(todoPath).expect(200, undated)

  await api.delete(todoPath).expect(204)
  await api.get(todoPath).expect(404)
  await api.put(todoPath).send({ title: '已删除' }).expect(404)
  await api.patch(`${todoPath}/toggle`).expect(404)
  await api.delete(todoPath).expect(404)
  await api.get('/api/todos').expect(200, [])
})

test('toggles the stored completion state on each request', async () => {
  const api = request(createApp())
  const { body: todo } = await api.post('/api/todos').send({ title: '整理笔记' }).expect(201)
  const todoPath = `/api/todos/${todo.id}`

  await api.patch(`${todoPath}/toggle`).expect(200, { ...todo, done: true })
  await api.get(todoPath).expect(200, { ...todo, done: true })
  await api.patch(`${todoPath}/toggle`).expect(200, todo)

  await Promise.all([
    api.patch(`${todoPath}/toggle`).expect(200),
    api.patch(`${todoPath}/toggle`).expect(200),
  ])
  await api.get(todoPath).expect(200, todo)
})

test('sorts incomplete first, then by date with null last, then by priority', async () => {
  const api = request(createApp())
  const todos = [
    { title: '已完成', priority: '高', dueDate: '2026-12-01', done: true },
    { title: '同日低', priority: '低', dueDate: '2026-12-06' },
    { title: '无日期高', priority: '高' },
    { title: '较晚高', priority: '高', dueDate: '2026-12-07' },
    { title: '同日中', priority: '中', dueDate: '2026-12-06' },
    { title: '较早低', priority: '低', dueDate: '2026-12-05' },
    { title: '同日高', priority: '高', dueDate: '2026-12-06' },
  ]
  for (const todo of todos) await api.post('/api/todos').send(todo).expect(201)

  const { body } = await api.get('/api/todos').expect(200)
  expect(body.map(({ title }: { title: string }) => title)).toEqual([
    '较早低', '同日高', '同日中', '同日低', '较晚高', '无日期高', '已完成',
  ])
})

test('rejects malformed input and keeps the stored todo intact', async () => {
  const api = request(createApp())
  const invalidInputs = [
    {},
    [],
    { title: '   ' },
    { title: 123 },
    { title: '报告\0内容' },
    { title: '有效标题', priority: '紧急' },
    { title: '有效标题', dueDate: '2026-02-30' },
    { title: '有效标题', dueDate: '2026-12-04T08:00:00Z' },
    { title: '有效标题', done: 'false' },
  ]
  for (const input of invalidInputs) await api.post('/api/todos').send(input).expect(400)
  await api.get('/api/todos').expect(200, [])

  const { body: todo } = await api.post('/api/todos').send({ title: '保留' }).expect(201)
  const todoPath = `/api/todos/${todo.id}`
  await api.put(todoPath).send({ dueDate: '' }).expect(400)
  await api.put(todoPath).send({ id: 'other' }).expect(400)
  await api.get(todoPath).expect(200, todo)
  await api.get('/api/todos/missing').expect(404)
  await api.get('/api/todos/%00').expect(404)
})
