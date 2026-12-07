import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { test } from 'node:test'
import worker from '../dist/server/index.js'

const origin = 'https://muse.example'
const readToken = '1'.repeat(64)
const writeToken = '2'.repeat(64)
const ledgerToken = '3'.repeat(64)
const secondLedgerToken = '4'.repeat(64)
const hash = token => createHash('sha256').update(token).digest('hex')
const env = {
  MUSE_OWNER_EMAIL: 'owner@example.test',
  MUSE_SESSION_SECRET: 'test-secret-used-for-worker-verification',
  MUSE_AGENT_READ_HASH: hash(readToken),
  MUSE_AGENT_WRITE_HASH: hash(writeToken),
  MUSE_LEDGER_READ_HASHES: JSON.stringify({ analyst: hash(ledgerToken), reporter: hash(secondLedgerToken) }),
  SUPABASE_URL: 'https://supabase.example',
  SUPABASE_PUBLISHABLE_KEY: 'test-public-key',
  MUSE_DB_TOKEN: 'test-db-token',
}

function request(path, { method = 'GET', token, body, form, headers, runtimeEnv = env } = {}) {
  return worker.fetch(new Request(origin + path, {
    method,
    headers: {
      ...headers,
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: form ? new URLSearchParams(form) : body && JSON.stringify(body),
  }), runtimeEnv)
}

function auth(path, form, requestOrigin = origin) {
  return request(`/auth/${path}`, { method: 'POST', form, headers: { Origin: requestOrigin } })
}

async function ownerCookie(t) {
  const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.pathname, '/auth/v1/verify')
    assert.deepEqual(JSON.parse(options.body), { email: env.MUSE_OWNER_EMAIL, token: '000123', type: 'email' })
    return Response.json({ access_token: 'verified-in-test', user: { email: env.MUSE_OWNER_EMAIL } })
  })
  const response = await auth('verify', { email: env.MUSE_OWNER_EMAIL, code: '000123' })
  assert.equal(response.status, 303)
  assert.equal(response.headers.get('Location'), '/')
  assert.match(response.headers.get('Set-Cookie'), /Path=\/; HttpOnly; Secure; SameSite=Lax/)
  mock.mock.restore()
  return response.headers.get('Set-Cookie').split(';')[0]
}

test('protects records from anonymous users, read-only writes and cross-site browser writes', async t => {
  const page = await request('/')
  assert.match(await page.text(), /发送验证码/)
  assert.equal((await request('/api/dashboard')).status, 401)
  assert.equal((await request('/api/todos', { method: 'POST', token: readToken })).status, 403)
  const headers = { 'oai-authenticated-user-id': 'owner', 'oai-authenticated-user-email': env.MUSE_OWNER_EMAIL }
  assert.equal((await request('/api/dashboard', { headers })).status, 401)
  const Cookie = await ownerCookie(t)
  const tampered = Cookie.replace(/\.[A-Za-z0-9_-]/, match => match === '.A' ? '.B' : '.A')
  assert.equal((await request('/api/dashboard', { headers: { Cookie: tampered } })).status, 401)
  assert.equal((await request('/api/todos', {
    method: 'POST', body: { title: 'test' }, headers: { Cookie, Origin: 'https://unrelated.example' },
  })).status, 403)
})

test('sends codes only to the configured email and never sets a cookie for an invalid code', async t => {
  const endpoints = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    endpoints.push(url.pathname)
    assert.equal(options.headers.apikey, env.SUPABASE_PUBLISHABLE_KEY)
    if (url.pathname === '/auth/v1/otp') {
      assert.deepEqual(JSON.parse(options.body), { email: env.MUSE_OWNER_EMAIL, create_user: false })
      return Response.json({})
    }
    return Response.json({ error_code: 'otp_expired' }, { status: 403 })
  })
  const unknown = await auth('email', { email: 'other@example.test' })
  assert.equal(unknown.status, 200)
  assert.match(await unknown.text(), /邮箱验证码/)
  assert.deepEqual(endpoints, [])
  assert.equal((await auth('email', { email: env.MUSE_OWNER_EMAIL }, 'https://unrelated.example')).status, 403)
  const sent = await auth('email', { email: env.MUSE_OWNER_EMAIL.toUpperCase() })
  assert.equal(sent.status, 200)
  assert.match(await sent.text(), /autocomplete="one-time-code"/)
  const invalid = await auth('verify', { email: env.MUSE_OWNER_EMAIL, code: '992211' })
  assert.equal(invalid.status, 401)
  assert.equal(invalid.headers.get('Set-Cookie'), null)
  assert.deepEqual(endpoints, ['/auth/v1/otp', '/auth/v1/verify'])
})

test('returns account email only to a browser session verified by email OTP', async t => {
  for (const token of [undefined, readToken, writeToken]) {
    const response = await request('/auth/session', { token })
    assert.equal(response.status, 401)
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.deepEqual(await response.json(), { error: 'Authentication required' })
  }
  const Cookie = await ownerCookie(t)
  const response = await request('/auth/session', { headers: { Cookie } })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  assert.deepEqual(await response.json(), { email: env.MUSE_OWNER_EMAIL })
})

test('logs out only on a same-origin POST and requires a fresh browser login', async t => {
  const Cookie = await ownerCookie(t)
  for (const method of ['GET', 'DELETE']) {
    const response = await request('/auth/logout', { method, headers: { Cookie, Origin: origin } })
    assert.equal(response.status, 405)
    assert.equal(response.headers.get('Allow'), 'POST')
    assert.equal(response.headers.get('Set-Cookie'), null)
  }
  for (const Origin of ['https://unrelated.example', undefined]) {
    const response = await request('/auth/logout', { method: 'POST', headers: { Cookie, ...(Origin && { Origin }) } })
    assert.equal(response.status, 403)
    assert.equal(response.headers.get('Set-Cookie'), null)
  }
  const exited = await request('/auth/logout', { method: 'POST', headers: { Cookie, Origin: origin } })
  assert.equal(exited.status, 303)
  assert.equal(exited.headers.get('Location'), '/')
  assert.equal(exited.headers.get('Cache-Control'), 'no-store')
  assert.equal(exited.headers.get('Set-Cookie'), '__Host-muse_session=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax')

  assert.equal((await request('/auth/session')).status, 401)
  assert.equal((await request('/api/dashboard')).status, 401)
  assert.match(await (await request('/')).text(), /发送验证码/)
  assert.equal((await request('/auth/logout', { method: 'POST', headers: { Origin: origin } })).status, 303)

  const loggedInAgain = await request('/auth/session', { headers: { Cookie: await ownerCookie(t) } })
  assert.equal(loggedInAgain.status, 200)
  assert.deepEqual(await loggedInAgain.json(), { email: env.MUSE_OWNER_EMAIL })
})

test('serves the bundled dashboard and every built stylesheet and module at its browser URL after email verification', async t => {
  const response = await request('/', { headers: { Cookie: await ownerCookie(t) } })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  const html = await response.text()
  assert.match(html, /<div id="root"><\/div>/)
  const assets = await readdir(new URL('../apps/web/dist/assets/', import.meta.url))
  assert.ok(assets.some(file => file.endsWith('.js')))
  assert.ok(assets.some(file => file.endsWith('.css')))
  for (const name of assets) {
    const path = `/assets/${name}`
    const asset = await request(path)
    assert.equal(asset.status, 200, path)
    assert.match(asset.headers.get('Content-Type'), name.endsWith('.css') ? /text\/css/ : /javascript/)
  }
})

test('authorized agents create, read, complete and delete a todo through the Supabase adapter', async t => {
  const rows = new Map()
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.href, `${env.SUPABASE_URL}/rest/v1/rpc/muse_web_records`)
    assert.equal(options.headers.apikey, env.SUPABASE_PUBLISHABLE_KEY)
    const args = JSON.parse(options.body)
    assert.equal(args.p_token, env.MUSE_DB_TOKEN)
    const id = args.p_id
    if (args.p_operation === 'insert') {
      rows.set(id, args.p_data)
      return Response.json(args.p_data)
    }
    if (args.p_operation === 'get') return Response.json(rows.get(id) ?? null)
    if (args.p_operation === 'toggle') {
      const row = rows.get(id)
      row.done = !row.done
      return Response.json(row)
    }
    if (args.p_operation === 'delete') return Response.json(rows.delete(id))
    throw new Error(`Unexpected operation: ${args.p_operation}`)
  })
  const response = await request('/api/todos', { method: 'POST', token: writeToken, body: { title: 'verify' } })
  assert.equal(response.status, 201)
  const row = await response.json()
  const path = `/api/todos/${row.id}`
  assert.equal((await (await request(path, { token: readToken })).json()).title, 'verify')
  const completed = await request(`${path}/toggle`, { method: 'PATCH', token: writeToken })
  assert.equal((await completed.json()).done, true)
  assert.equal((await request(path, { method: 'DELETE', token: writeToken })).status, 204)
  assert.equal((await request(path, { token: readToken })).status, 404)
})

test('ledger readers are individually revocable and restricted to ledger reads', async t => {
  const month = '2026-12'
  const entry = {
    id: 'expense-1', type: 'expense', amount: 30, currency: 'CNY', categoryId: 'food',
    date: `${month}-01`, note: 'test expense', createdAt: `${month}-01T14:00:00.000Z`, cnyRate: 1, rateDate: `${month}-01`,
  }
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.href, `${env.SUPABASE_URL}/rest/v1/rpc/muse_web_ledger`)
    const args = JSON.parse(options.body)
    assert.equal(args.p_token, env.MUSE_DB_TOKEN)
    calls.push([args.p_operation, args.p_kind, args.p_data])
    if (args.p_operation === 'latest-expense') return Response.json(entry)
    if (args.p_kind === 'ledger-entry') return Response.json([entry])
    return Response.json([{ id: 'food', name: '餐饮', archived: false }])
  })

  assert.equal((await request(`/api/ledger/months/${month}`)).status, 401)
  for (const token of [readToken, writeToken]) {
    assert.equal((await request(`/API/LEDGER/months/${month}`, { token })).status, 403)
    assert.equal((await request('/api/ledger/entries', { method: 'POST', token, body: {} })).status, 403)
  }
  const mixed = { ...env, MUSE_LEDGER_READ_HASHES: JSON.stringify({ legacy: hash(writeToken) }) }
  assert.equal((await request('/api/ledger/categories', { token: writeToken, runtimeEnv: mixed })).status, 403)

  for (const [method, path] of [
    ['POST', '/api/ledger/entries'], ['PUT', '/api/ledger/entries/expense-1'], ['DELETE', '/api/ledger/entries/expense-1'],
    ['POST', '/api/ledger/categories'], ['PATCH', '/api/ledger/categories/food'], ['GET', '/api/dashboard'],
  ]) {
    assert.equal((await request(path, { method, token: ledgerToken })).status, 403, `${method} ${path}`)
  }
  assert.equal((await request('/auth/session', { token: ledgerToken })).status, 401)
  assert.deepEqual(calls, [])

  const response = await request(`/api/ledger/months/${month}`, { token: ledgerToken })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  assert.deepEqual((await response.json()).entries, [entry])
  const head = await request('/api/ledger/categories', { method: 'HEAD', token: secondLedgerToken })
  assert.equal(head.status, 200)
  assert.equal(await head.text(), '')
  assert.deepEqual(await (await request('/api/ledger/latest-expense', { token: ledgerToken })).json(), { entry })
  assert.deepEqual(calls, [
    ['list', 'ledger-entry', { month }], ['list', 'ledger-category', null], ['latest-expense', 'ledger-entry', null],
  ])

  const runtimeEnv = { ...env, MUSE_LEDGER_READ_HASHES: JSON.stringify({ reporter: hash(secondLedgerToken) }) }
  assert.equal((await request('/api/ledger/categories', { token: ledgerToken, runtimeEnv })).status, 401)
  assert.equal((await request('/api/ledger/categories', { token: secondLedgerToken, runtimeEnv })).status, 200)
  runtimeEnv.MUSE_LEDGER_READ_HASHES = '{'
  assert.equal((await request('/api/ledger/categories', { token: secondLedgerToken, runtimeEnv })).status, 401)
})

test('an email-verified owner can write a ledger entry only from the site origin', async t => {
  const Cookie = await ownerCookie(t)
  const input = { type: 'income', amount: 10, currency: 'CNY', categoryId: '4b1aab26-0c30-4c16-8ae2-b194e2d23491', date: '2026-12-06', note: '' }
  const save = Origin => request('/api/ledger/entries', { method: 'POST', body: input, headers: { Cookie, Origin } })
  assert.equal((await save('https://unrelated.example')).status, 403)

  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.href, `${env.SUPABASE_URL}/rest/v1/rpc/muse_web_ledger`)
    const args = JSON.parse(options.body)
    if (args.p_operation === 'get') {
      assert.equal(args.p_id, input.categoryId)
      return Response.json({ id: input.categoryId, name: '其他', archived: false })
    }
    assert.equal(args.p_operation, 'insert')
    return Response.json(args.p_data)
  })
  const response = await save(origin)
  assert.equal(response.status, 201)
  assert.equal((await response.json()).amount, input.amount)
})

test('goals are owner-only and their total follows the saved milestone progress', async t => {
  assert.equal((await request('/api/goals')).status, 401)
  for (const token of [readToken, writeToken, ledgerToken]) {
    assert.equal((await request('/API/GOALS', { token })).status, 403)
    assert.equal((await request('/api/goals', { method: 'POST', token, body: {} })).status, 403)
  }
  const Cookie = await ownerCookie(t)
  let goal, milestone
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.href, `${env.SUPABASE_URL}/rest/v1/rpc/muse_web_goals`)
    const { p_token, p_kind, p_operation, p_id, p_data } = JSON.parse(options.body)
    assert.equal(p_token, env.MUSE_DB_TOKEN)
    if (p_kind === 'goal' && p_operation === 'list') {
      return Response.json(goal ? [{ ...goal, milestones: milestone ? [milestone] : [] }] : [])
    }
    if (p_kind === 'goal' && p_operation === 'insert') {
      goal = p_data
      assert.equal(p_id, goal.id)
      return Response.json(goal)
    }
    assert.equal(p_kind, 'milestone')
    assert.equal(p_data.goalId, goal.id)
    if (p_operation === 'insert') milestone = p_data
    else {
      assert.equal(p_operation, 'update')
      assert.equal(p_id, milestone.id)
      milestone = { ...milestone, ...p_data }
    }
    return Response.json(milestone)
  })

  const headers = { Cookie, Origin: origin }
  assert.equal((await request('/api/goals', {
    method: 'POST', body: { title: 'Learn SQL' }, headers: { Cookie, Origin: 'https://unrelated.example' },
  })).status, 403)
  const createdGoal = await request('/api/goals', { method: 'POST', body: { title: 'Learn SQL', dueDate: null }, headers })
  assert.equal(createdGoal.status, 201)
  const { id: goalId } = await createdGoal.json()
  const body = { title: 'Write queries', dueDate: null, progress: 10 }
  const milestonePath = `/api/goals/${goalId}/milestones`
  const createdMilestone = await request(milestonePath, { method: 'POST', body, headers })
  assert.equal(createdMilestone.status, 201)
  const { id: milestoneId } = await createdMilestone.json()

  const before = await request('/api/goals', { headers: { Cookie } })
  assert.equal(before.headers.get('Cache-Control'), 'no-store')
  assert.equal((await before.json())[0].progress, 10)
  const updated = await request(`${milestonePath}/${milestoneId}`, { method: 'PUT', body: { ...body, progress: 90 }, headers })
  assert.equal(updated.status, 200)
  const after = await request('/api/goals', { headers: { Cookie } })
  const [saved] = await after.json()
  assert.equal(saved.progress, 90)
  assert.equal(saved.milestones[0].progress, 90)
})

test('Gmail is owner-only and stays disabled until OAuth is configured', async t => {
  assert.equal((await request('/api/gmail/status')).status, 401)
  for (const token of [readToken, writeToken, ledgerToken]) {
    assert.equal((await request('/api/gmail/status', { token })).status, 403)
    assert.equal((await request('/API/GMAIL/scan', { method: 'POST', token, body: {} })).status, 403)
  }
  const Cookie = await ownerCookie(t)
  const response = await request('/api/gmail/status', { headers: { Cookie } })
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  assert.deepEqual(await response.json(), { configured: false, connectedEmail: null, geminiAvailable: false })
  assert.equal((await request('/api/gmail/scan', {
    method: 'POST', headers: { Cookie, Origin: 'https://unrelated.example' }, body: {},
  })).status, 403)
  const disclosure = await request('/gmail-privacy')
  assert.equal(disclosure.status, 200)
  assert.match(await disclosure.text(), /有限使用要求/)
})

test('connects Gmail privately, scans without writing subscriptions and persists an ignored suggestion', async t => {
  const runtimeEnv = {
    ...env,
    MUSE_GMAIL_OAUTH_CLIENT_ID: 'test-oauth-client',
    MUSE_GMAIL_OAUTH_CLIENT_SECRET: 'test-oauth-secret',
    MUSE_GMAIL_ENCRYPTION_KEY: 'ab'.repeat(32),
  }
  const Cookie = await ownerCookie(t)
  const headers = { Cookie, Origin: origin }
  const send = (path, method, body, overrides = headers) => request(`/api/gmail/${path}`, {
    method, body, headers: overrides, runtimeEnv,
  })
  const mailbox = 'invoices@example.test'
  const refreshToken = 'private-test-refresh'
  const scope = 'https://www.googleapis.com/auth/gmail.readonly'
  let connection = null
  let tokenDenied = false
  let invalidStorageResult = false
  const warnings = t.mock.method(console, 'warn', () => {})
  const ignored = new Set()
  const tokenForms = []
  const recordOperations = []
  t.mock.method(globalThis, 'fetch', async (input, options = {}) => {
    const url = new URL(input)
    if (url.hostname === 'supabase.example') {
      const { p_token, p_operation, p_data } = JSON.parse(options.body)
      assert.equal(p_token, env.MUSE_DB_TOKEN)
      if (url.pathname.endsWith('/muse_web_records')) {
        recordOperations.push(p_operation)
        assert.equal(p_operation, 'list')
        return Response.json([])
      }
      assert.equal(url.pathname, '/rest/v1/rpc/muse_web_gmail')
      if (p_operation === 'get') return Response.json(connection)
      if (p_operation === 'connect') {
        if (invalidStorageResult) return Response.json('true')
        const { connectionId: id, email, sealedRefreshToken } = p_data
        assert.equal(email, mailbox)
        assert.match(sealedRefreshToken, /^v1\./)
        assert.ok(!sealedRefreshToken.includes(refreshToken))
        connection = { id, email, sealedRefreshToken }
        return Response.json(true)
      }
      assert.equal(p_data.connectionId, connection.id)
      if (p_operation === 'dismissed') return Response.json([...ignored])
      if (p_operation === 'dismiss') {
        ignored.add(p_data.suggestionId)
        return Response.json(true)
      }
      assert.equal(p_operation, 'disconnect')
      connection = null
      ignored.clear()
      return Response.json(true)
    }
    if (url.hostname === 'oauth2.googleapis.com') {
      const form = Object.fromEntries(options.body)
      tokenForms.push(form)
      if (url.pathname === '/revoke') {
        assert.deepEqual(form, { token: refreshToken })
        return new Response(null, { status: 200 })
      }
      if (form.grant_type === 'authorization_code') {
        assert.equal(form.code, 'test-code')
        assert.match(form.code_verifier, /^[a-z0-9_-]{43}$/i)
        if (tokenDenied) return Response.json({ error: 'invalid_client', error_description: 'private-provider-detail' }, { status: 401 })
        return Response.json({ access_token: 'read-access', refresh_token: refreshToken, scope })
      }
      assert.equal(form.refresh_token, refreshToken)
      return Response.json({ access_token: 'read-access', scope })
    }
    assert.equal(url.hostname, 'gmail.googleapis.com')
    assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer read-access')
    if (url.pathname.endsWith('/profile')) return Response.json({ emailAddress: mailbox })
    if (url.pathname.endsWith('/messages')) return Response.json({ messages: [{ id: 'receipt-fixture' }] })
    assert.equal(url.pathname, '/gmail/v1/users/me/messages/receipt-fixture')
    return Response.json({
      snippet: 'Subscription: ChatGPT Plus | Billing cycle: Monthly | Renewal price: USD 20.00 | Next renewal date: 2027-01-06',
      payload: { mimeType: 'text/html', headers: [{ name: 'Subject', value: 'ChatGPT Plus subscription receipt' }] },
    })
  })

  const start = await send('connect', 'POST')
  assert.equal(start.status, 302)
  const google = new URL(start.headers.get('Location'))
  assert.equal(google.hostname, 'accounts.google.com')
  assert.equal(google.searchParams.get('scope'), scope)
  assert.equal(google.searchParams.get('redirect_uri'), `${origin}/api/gmail/callback`)
  const oauthCookie = start.headers.get('Set-Cookie').split(';')[0]
  const callbackHeaders = { Cookie: `${Cookie}; ${oauthCookie}` }
  const tampered = await send('callback?state=invalid&code=test-code', 'GET', undefined, callbackHeaders)
  assert.equal(tampered.headers.get('Location'), '/?tab=subscriptions&gmail=state_error')
  assert.equal(tokenForms.length, 0)
  const callbackUrl = `callback?state=${google.searchParams.get('state')}&code=test-code`
  tokenDenied = true
  const rejected = await send(callbackUrl, 'GET', undefined, callbackHeaders)
  assert.equal(rejected.headers.get('Location'), '/?tab=subscriptions&gmail=client_error')
  assert.deepEqual(warnings.mock.calls.at(-1).arguments[1], { step: 'token_exchange', status: 401, reason: 'invalid_client' })
  assert.ok(!JSON.stringify(warnings.mock.calls.map(call => call.arguments)).includes('private-provider-detail'))
  tokenDenied = false
  invalidStorageResult = true
  const invalidSave = await send(callbackUrl, 'GET', undefined, callbackHeaders)
  assert.equal(invalidSave.headers.get('Location'), '/?tab=subscriptions&gmail=storage_error')
  assert.equal((await (await send('status', 'GET')).json()).connectedEmail, null)
  invalidStorageResult = false
  const callback = await send(callbackUrl, 'GET', undefined, callbackHeaders)
  assert.equal(callback.headers.get('Location'), '/?tab=subscriptions&gmail=connected')
  assert.match(callback.headers.get('Set-Cookie'), /Max-Age=0/)
  assert.deepEqual(await (await send('status', 'GET')).json(), { configured: true, connectedEmail: mailbox, geminiAvailable: false })
  assert.equal((await send('scan', 'POST', { useGemini: true })).status, 409)
  const scan = await send('scan', 'POST', { useGemini: false })
  assert.equal(scan.status, 200)
  const [suggestion] = await scan.json()
  assert.match(suggestion.id, /^[a-f0-9]{64}$/)
  assert.equal(suggestion.name, 'ChatGPT Plus')
  assert.equal(suggestion.price, 20)
  assert.equal(suggestion.renewalDate, '2027-01-06')
  assert.deepEqual(recordOperations, ['list'])

  assert.equal((await send('dismiss', 'POST', { id: suggestion.id })).status, 204)
  assert.deepEqual(await (await send('scan', 'POST', {})).json(), [])
  assert.equal((await send('disconnect', 'POST')).status, 204)
  assert.deepEqual(await (await send('status', 'GET')).json(), { configured: true, connectedEmail: null, geminiAvailable: false })
  assert.equal(ignored.size, 0)
})

test('validates verification code format before owner check to prevent email enumeration', async t => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('fetch should not be called for malformed codes')
  })
  const ownerResponse = await auth('verify', { email: env.MUSE_OWNER_EMAIL, code: 'x' })
  const otherResponse = await auth('verify', { email: 'other@example.test', code: 'x' })
  assert.equal(ownerResponse.status, 400)
  assert.equal(otherResponse.status, 400)
  assert.match(await ownerResponse.text(), /请输入邮件中的数字验证码/)
  assert.match(await otherResponse.text(), /请输入邮件中的数字验证码/)
  assert.equal(fetchMock.mock.callCount(), 0)
})

test('rebuilds Supabase adapter when worker env changes and enforces unified Gemini model validation', async t => {
  const seen = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const args = JSON.parse(options.body)
    seen.push({ href: url.href, token: args.p_token })
    return Response.json([])
  })
  assert.equal((await request('/api/todos', { token: readToken })).status, 200)
  const secondEnv = { ...env, SUPABASE_URL: 'https://supabase-second.example', MUSE_DB_TOKEN: 'second-db-token' }
  assert.equal((await request('/api/todos', { token: readToken, runtimeEnv: secondEnv })).status, 200)
  assert.deepEqual(seen, [
    { href: `${env.SUPABASE_URL}/rest/v1/rpc/muse_web_records`, token: env.MUSE_DB_TOKEN },
    { href: `${secondEnv.SUPABASE_URL}/rest/v1/rpc/muse_web_records`, token: secondEnv.MUSE_DB_TOKEN },
  ])

  const Cookie = await ownerCookie(t)
  t.mock.method(globalThis, 'fetch', async () => Response.json(null))
  const gmailBaseEnv = {
    ...env,
    MUSE_GMAIL_OAUTH_CLIENT_ID: 'test-oauth-client',
    MUSE_GMAIL_OAUTH_CLIENT_SECRET: 'test-oauth-secret',
    MUSE_GMAIL_ENCRYPTION_KEY: 'ab'.repeat(32),
    MUSE_GMAIL_VERTEX_API_KEY: 'test-key',
  }
  const checkGemini = async model => {
    const response = await request('/api/gmail/status', {
      headers: { Cookie },
      runtimeEnv: { ...gmailBaseEnv, MUSE_GMAIL_GEMINI_MODEL: model },
    })
    return (await response.json()).geminiAvailable
  }
  assert.equal(await checkGemini('GEMINI-2.5-FLASH'), false)
  assert.equal(await checkGemini(`gemini-${'a'.repeat(80)}`), false)
  assert.equal(await checkGemini('gemini-2.5-flash'), true)
})
