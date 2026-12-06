import type { GoalRecord, Milestone } from '@muse/shared'
import request from 'supertest'
import { expect, test } from 'vitest'
import { createMemoryStore } from '../db.js'
import { createApp } from '../index.js'

const base = '/api/goals'

async function createGoal(api: ReturnType<typeof request>, title = '完成项目') {
  const { body } = await api.post(base).send({ title, dueDate: null }).expect(201)
  return body as GoalRecord
}

async function createMilestone(api: ReturnType<typeof request>, goal: GoalRecord, title: string, progress: number) {
  const { body } = await api.post(`${base}/${goal.id}/milestones`).send({ title, dueDate: null, progress }).expect(201)
  return body as Milestone
}

test('saves goal metadata and reloads it from the store in a new app instance', async () => {
  const store = createMemoryStore()
  const api = request(createApp({ store }))
  await api.get(base).expect(200, [])
  const { body: created } = await api.post(base).send({ title: '  完成项目  ', dueDate: '2026-12-31' }).expect(201)
  expect(created).toEqual({ id: expect.any(String), title: '完成项目', dueDate: '2026-12-31' })
  const path = `${base}/${created.id}`
  const updated = { ...created, title: '提交项目', dueDate: null }
  await api.put(path).send({ title: updated.title, dueDate: null }).expect(200, updated)
  const reloaded = request(createApp({ store }))
  await reloaded.get(base).expect(200, [{ ...updated, milestones: [], progress: 0 }])
})

test('updates goal progress automatically as an equal rounded mean, including 0 and 100', async () => {
  const api = request(createApp())
  const goal = await createGoal(api)
  const milestones = `${base}/${goal.id}/milestones`
  const first = await createMilestone(api, goal, '完成草稿', 0)
  const second = await createMilestone(api, goal, '提交终稿', 65)
  expect(first).toMatchObject({ goalId: goal.id, title: '完成草稿', progress: 0 })
  const initial = await api.get(base).expect(200)
  expect(initial.body).toEqual([{ ...goal, milestones: expect.arrayContaining([first, second]), progress: 33 }])

  const firstPath = `${milestones}/${first.id}`
  const firstUpdated = { ...first, title: '提交草稿', dueDate: '2026-12-15', progress: 70 }
  await api.put(firstPath).send({ title: firstUpdated.title, dueDate: firstUpdated.dueDate, progress: 70 }).expect(200, firstUpdated)
  const afterEdit = await api.get(base).expect(200)
  expect(afterEdit.body).toEqual([{ ...goal, milestones: expect.arrayContaining([firstUpdated, second]), progress: 68 }])

  const secondPath = `${milestones}/${second.id}`
  const completed = { ...second, progress: 100 }
  await api.put(secondPath).send({ title: second.title, dueDate: null, progress: 100 }).expect(200, completed)
  await api.delete(firstPath).expect(204)
  await api.get(base).expect(200, [{ ...goal, milestones: [completed], progress: 100 }])
  await api.delete(secondPath).expect(204)
  await api.get(base).expect(200, [{ ...goal, milestones: [], progress: 0 }])
})

test('rejects another goal’s milestone and deletes all milestones when their goal is removed', async () => {
  const store = createMemoryStore()
  const api = request(createApp({ store }))
  const goal = await createGoal(api, '第一个目标')
  const other = await createGoal(api, '第二个目标')
  const milestone = await createMilestone(api, goal, '第一步', 20)
  await createMilestone(api, goal, '第二步', 50)
  const otherMilestone = await createMilestone(api, other, '属于其他目标', 60)
  const wrongPath = `${base}/${other.id}/milestones/${milestone.id}`
  await api.put(wrongPath).send({ title: '改错目标了', dueDate: null, progress: 100 }).expect(404)
  await api.delete(wrongPath).expect(404)

  const path = `${base}/${goal.id}`
  await api.delete(path).expect(204)
  await api.delete(path).expect(404)
  await api.post(`${path}/milestones`).send({ title: '晚到的一步', dueDate: null, progress: 10 }).expect(404)
  await api.get(base).expect(200, [{ ...other, milestones: [otherMilestone], progress: 60 }])

  // Recreating the same parent in the test store exposes any orphan milestone.
  await store.createGoal(goal)
  const reloaded = await request(createApp({ store })).get(base).expect(200)
  expect(reloaded.body).toContainEqual({ ...goal, milestones: [], progress: 0 })
})

test('validates titles, dates and milestone integer progress without changing stored goals', async () => {
  const api = request(createApp())
  const goal = await createGoal(api)
  const invalidGoals = [
    { title: '  ', dueDate: null },
    { title: '错误\0标题', dueDate: null },
    { title: '过期日期格式', dueDate: '2026-12-31T00:00:00Z' },
    { title: '不存在的日期', dueDate: '2026-02-29' },
  ]
  for (const input of invalidGoals) await api.post(base).send(input).expect(400)
  await api.put(`${base}/${goal.id}`).send(invalidGoals[0]).expect(400)
  await api.put(`${base}/${crypto.randomUUID()}`).send({ title: '找不到', dueDate: null }).expect(404)
  await api.delete(`${base}/%00`).expect(404)

  const path = `${base}/${goal.id}/milestones`
  for (const progress of [-1, 100.1, 101, 2.5, '30', null]) {
    await api.post(path).send({ title: '无效百分比', dueDate: null, progress }).expect(400)
  }
  const valid = await createMilestone(api, goal, '有效进度', 0)
  await api.put(`${path}/${valid.id}`).send({ title: '拒绝错误更新', dueDate: null, progress: '99' }).expect(400)
  await api.get(base).expect(200, [{ ...goal, milestones: [valid], progress: 0 }])
})
