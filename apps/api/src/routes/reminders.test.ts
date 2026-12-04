import request from 'supertest'
import { describe, expect, test, vi } from 'vitest'
import { createMemoryStore } from '../db.js'
import { createApp } from '../index.js'

describe('/api/reminders', () => {
  test('creates, lists in date order, and deletes manual reminders', async () => {
    const client = request(createApp())
    await client.get('/api/reminders').expect(200, [])

    const later = await client.post('/api/reminders').send({
      title: '学费',
      date: '2026-12-20',
      daysBefore: 2,
    }).expect(201)
    const earlier = await client.post('/api/reminders').send({
      title: '面试',
      date: '2026-12-10',
    }).expect(201)

    expect(earlier.body).toEqual({
      id: expect.any(String),
      title: '面试',
      date: '2026-12-10',
      daysBefore: 0,
      source: 'manual',
      sourceId: null,
    })
    expect(later.body.daysBefore).toBe(2)
    await client.get('/api/reminders').expect(200, [earlier.body, later.body])
    await client.delete(`/api/reminders/${later.body.id}`).expect(204)
    await client.get('/api/reminders').expect(200, [earlier.body])
    await client.delete(`/api/reminders/${later.body.id}`).expect(404)
  })

  test('rejects an ID containing a NUL before it reaches the store', async () => {
    const store = createMemoryStore()
    const deleteManualReminder = vi.spyOn(store, 'deleteManualReminder')

    await request(createApp({ store })).delete('/api/reminders/invalid%00id').expect(404)
    expect(deleteManualReminder).not.toHaveBeenCalled()
  })

  test.each([
    { title: ' ', date: '2026-12-10' },
    { title: '考试', date: '2026-02-29' },
    { title: '考试', date: '2026-12-10T00:00:00Z' },
    { title: '考试', date: '2026-12-10', daysBefore: -1 },
    { title: '考试', date: '2026-12-10', daysBefore: 1.5 },
    { title: '考试', date: '2026-12-10', daysBefore: 9_999_999 },
    { title: '考试', date: '2026-12-10', source: 'subscription' },
  ])('rejects invalid manual reminder input %j', async (body) => {
    await request(createApp()).post('/api/reminders').send(body).expect(400)
  })
})
