import request from 'supertest'
import { expect, test } from 'vitest'
import { createApp } from '../index.js'

test('uses the Hong Kong calendar day and includes reminder triggers through day seven', async () => {
  const client = request(createApp({ now: () => new Date('2026-12-03T16:30:00Z') }))
  await client.get('/api/dashboard').expect(200, {
    todayTodos: [],
    upcoming: [],
    upcomingSubscriptions: [],
    monthlyTotalCNY: 0,
    monthlyTotalComplete: true,
  })

  const today = await client.post('/api/todos').send({
    title: '今天',
    priority: '高',
    dueDate: '2026-12-04',
  }).expect(201)
  await client.post('/api/todos').send({
    title: '已完成',
    priority: '低',
    dueDate: '2026-12-04',
    done: true,
  }).expect(201)
  await client.post('/api/todos').send({
    title: '明天',
    priority: '中',
    dueDate: '2026-12-05',
  }).expect(201)

  const subscription = await client.post('/api/subscriptions').send({
    name: '工具订阅',
    price: 120,
    currency: 'CNY',
    cycle: '年',
    renewalDate: '2026-12-07',
    category: '工具',
    source: '手动',
  }).expect(201)

  const daySeven = await client.post('/api/reminders').send({
    title: '考试',
    date: '2026-12-13',
    daysBefore: 2,
  }).expect(201)
  await client.post('/api/reminders').send({
    title: '昨天',
    date: '2026-12-03',
  }).expect(201)
  await client.post('/api/reminders').send({
    title: '第八天',
    date: '2026-12-12',
  }).expect(201)

  const response = await client.get('/api/dashboard').expect(200)
  expect(response.body).toEqual({
    todayTodos: [today.body],
    upcoming: [
      expect.objectContaining({ title: '工具订阅续费', date: '2026-12-04', source: 'subscription' }),
      daySeven.body,
    ],
    upcomingSubscriptions: [subscription.body],
    monthlyTotalCNY: 10,
    monthlyTotalComplete: true,
  })
})

test('keeps the dashboard usable when the first exchange-rate request fails', async () => {
  const client = request(createApp({
    now: () => new Date('2026-12-04T00:00:00Z'),
    fetchRates: async () => { throw new Error('offline') },
  }))

  for (const [currency, price] of [['CNY', 19], ['USD', 5]] as const) {
    await client.post('/api/subscriptions').send({
      name: currency,
      price,
      currency,
      cycle: '月',
      renewalDate: '2026-12-10',
      category: '工具',
      source: '手动',
    }).expect(201)
  }
  const response = await client.get('/api/dashboard').expect(200)
  expect(response.body).toMatchObject({ monthlyTotalCNY: 19, monthlyTotalComplete: false })
  expect(response.body.upcoming).toHaveLength(2)
})

test('lists actual upcoming renewals independently of their reminder trigger dates', async () => {
  const client = request(createApp({ now: () => new Date('2026-12-04T00:00:00Z') }))
  const createSubscription = async (name: string, renewalDate: string, status = 'active') => {
    const response = await client.post('/api/subscriptions').send({
      name, renewalDate, status, price: 10, currency: 'CNY', cycle: '月', category: '工具', source: '手动',
    }).expect(201)
    return response.body
  }

  const lastDay = await createSubscription('第七天续费', '2026-12-11')
  await createSubscription('第八天续费', '2026-12-12')
  const tomorrow = await createSubscription('明天续费', '2026-12-05')
  const today = await createSubscription('今天续费', '2026-12-04')
  await createSubscription('昨天续费', '2026-12-03')
  await createSubscription('已取消订阅', '2026-12-06', 'cancelled')

  const { body } = await client.get('/api/dashboard').expect(200)
  expect(body.upcomingSubscriptions.map(({ id }: { id: string }) => id)).toEqual([today.id, tomorrow.id, lastDay.id])
  expect(body.upcoming.map(({ title }: { title: string }) => title)).toEqual(['第七天续费续费', '第八天续费续费'])
})
