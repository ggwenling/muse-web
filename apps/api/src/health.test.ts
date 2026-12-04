import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import request from 'supertest'
import { expect, test } from 'vitest'
import { app } from './index.js'

test('GET /api/health returns the health status', async () => {
  await request(app).get('/api/health').expect(200, { status: 'ok' })
})

test('returns 415 for unsupported JSON charset or content encoding', async () => {
  const client = request(app)
  await client.post('/api/todos').set('Content-Type', 'application/json; charset=iso-8859-1')
    .send('{"title":"example"}').expect(415)
  await client.post('/api/todos').set('Content-Type', 'application/json').set('Content-Encoding', 'unknown')
    .send('{"title":"example"}').expect(415)
})

test.each(['', '  '])('production rejects database configuration %j before listening', databaseUrl => {
  const entry = fileURLToPath(new URL('./index.ts', import.meta.url))
  const result = spawnSync(process.execPath, ['--import', 'tsx', entry], {
    env: { ...process.env, NODE_ENV: 'production', DATABASE_URL: databaseUrl, HOST: '127.0.0.1', PORT: '0' },
    timeout: 5000,
    encoding: 'utf8',
    windowsHide: true,
  })
  expect(result.error).toBeUndefined()
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('DATABASE_URL is required in production')
  expect(result.stdout).not.toContain('API listening')
})
