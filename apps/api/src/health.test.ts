import request from 'supertest'
import { test } from 'vitest'
import { app } from './index.js'

test('GET /api/health returns the health status', async () => {
  await request(app).get('/api/health').expect(200, { status: 'ok' })
})
