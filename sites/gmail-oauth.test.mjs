import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('./gmail-oauth.ts', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'esm',
})
const {
  clearGmailOAuthCookie, finishGmailOAuth, GmailOAuthCallbackError, isGmailConfigured, refreshGmailAccess, revokeGmailAccess, startGmailOAuth,
} = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)

const env = {
  MUSE_GMAIL_OAUTH_CLIENT_ID: 'fixture-client-id',
  MUSE_GMAIL_OAUTH_CLIENT_SECRET: 'fixture-client-secret',
  MUSE_GMAIL_ENCRYPTION_KEY: '12'.repeat(32),
}
const origin = 'https://muse.example'
const scope = 'https://www.googleapis.com/auth/gmail.readonly'
const session = 'browser-session-one'
const profileEmail = 'mailbox@example.test'
const refreshToken = 'fixture-refresh-token'

async function flow() {
  const start = await startGmailOAuth(new URL(`${origin}/api/gmail/connect`), session, env)
  const location = new URL(start.headers.get('Location'))
  const cookie = start.headers.get('Set-Cookie').split(';')[0]
  const callback = new URL(location.searchParams.get('redirect_uri'))
  callback.searchParams.set('state', location.searchParams.get('state'))
  callback.searchParams.set('code', 'fixture-auth-code')
  return { start, location, cookie, callback }
}

function complete({ callback, cookie }, fetcher, binding = session) {
  const headers = cookie ? { Cookie: cookie } : undefined
  return finishGmailOAuth(new Request(callback, { headers }), callback, binding, env, fetcher)
}

async function provider(url) {
  if (url.hostname === 'oauth2.googleapis.com') {
    return Response.json({ access_token: 'fixture-access-token', refresh_token: refreshToken, scope })
  }
  assert.equal(url.href, 'https://gmail.googleapis.com/gmail/v1/users/me/profile')
  return Response.json({ emailAddress: profileEmail })
}

test('validates standalone 32-byte hex configuration and requires HTTPS with a session', async () => {
  assert.equal(isGmailConfigured(env), true)
  assert.equal(isGmailConfigured({ ...env, MUSE_GMAIL_ENCRYPTION_KEY: env.MUSE_GMAIL_ENCRYPTION_KEY.slice(1) }), false)
  assert.equal(isGmailConfigured({ ...env, MUSE_GMAIL_ENCRYPTION_KEY: 'zz'.repeat(32) }), false)
  assert.equal(isGmailConfigured({ ...env, MUSE_GMAIL_OAUTH_CLIENT_SECRET: ' ' }), false)
  await assert.rejects(startGmailOAuth(new URL('http://muse.example/'), session, env), { status: 400 })
  await assert.rejects(startGmailOAuth(new URL(origin), '', env), { status: 401 })
  await assert.rejects(startGmailOAuth(new URL(origin), session, {}), { status: 503 })
})

test('exchanges an authorization code with S256, reads the Gmail profile, and seals the refresh token', async () => {
  const current = await flow()
  const { start, location, cookie, callback } = current
  assert.equal(start.status, 302)
  assert.equal(start.headers.get('Cache-Control'), 'no-store')
  assert.match(start.headers.get('Set-Cookie'), /^__Host-muse-gmail-oauth=v1\.[^;]+; Max-Age=600; Path=\/; HttpOnly; Secure; SameSite=Lax$/)
  assert.equal(clearGmailOAuthCookie, '__Host-muse-gmail-oauth=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax')
  assert.equal(location.origin + location.pathname, 'https://accounts.google.com/o/oauth2/v2/auth')
  assert.equal(location.searchParams.get('response_type'), 'code')
  assert.equal(location.searchParams.get('scope'), scope)
  assert.equal(location.searchParams.get('access_type'), 'offline')
  assert.equal(location.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(location.searchParams.get('client_secret'), null)
  assert.equal(callback.origin + callback.pathname, `${origin}/api/gmail/callback`)
  assert.equal(cookie.includes(location.searchParams.get('state')), false)

  const result = await complete(current, async (url, options) => {
    assert.equal(options.redirect, 'manual')
    if (url.pathname === '/token') {
      assert.equal(url.href, 'https://oauth2.googleapis.com/token')
      assert.equal(options.method, 'POST')
      const { code_verifier: verifier, ...form } = Object.fromEntries(options.body)
      assert.match(verifier, /^[A-Za-z0-9_-]{43}$/)
      assert.equal(createHash('sha256').update(verifier).digest('base64url'), location.searchParams.get('code_challenge'))
      assert.deepEqual(form, {
        grant_type: 'authorization_code', code: 'fixture-auth-code', redirect_uri: `${origin}/api/gmail/callback`,
        client_id: env.MUSE_GMAIL_OAUTH_CLIENT_ID, client_secret: env.MUSE_GMAIL_OAUTH_CLIENT_SECRET,
      })
    } else {
      assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer fixture-access-token')
    }
    return provider(url)
  })
  assert.equal(result.email, profileEmail)
  assert.match(result.sealedRefreshToken, /^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+$/)
  assert.equal(result.sealedRefreshToken.includes(refreshToken), false)
  assert.notEqual((await complete(await flow(), provider)).sealedRefreshToken, result.sealedRefreshToken)
})

test('rejects missing, mismatched, duplicated, expired or unbound state before sending a Google request', async t => {
  const now = Date.now()
  const clock = t.mock.method(Date, 'now', () => now)
  const current = await flow()
  let providerCalls = 0
  const fetcher = async () => { providerCalls += 1; return Response.json({}) }
  const wrong = new URL(current.callback)
  wrong.searchParams.set('state', '0'.repeat(43))
  const duplicate = new URL(current.callback)
  duplicate.searchParams.append('state', duplicate.searchParams.get('state'))
  const missing = new URL(current.callback)
  missing.searchParams.delete('state')
  const anotherHost = new URL(current.callback)
  anotherHost.hostname = 'another.example'
  const denied = new URL(current.callback)
  denied.searchParams.set('error', 'access_denied')
  for (const callback of [wrong, duplicate, missing, anotherHost]) {
    await assert.rejects(complete({ ...current, callback }, fetcher), { status: 400, step: 'state' })
  }
  await assert.rejects(complete({ ...current, callback: denied }, fetcher),
    { status: 400, step: 'google_return', providerReason: 'access_denied', providerStatus: undefined })
  denied.searchParams.set('error', 'unexpected-private-reason')
  await assert.rejects(complete({ ...current, callback: denied }, fetcher),
    { status: 400, step: 'google_return', providerReason: undefined })
  await assert.rejects(complete(current, fetcher, 'another-browser-session'), { status: 400, step: 'state' })
  await assert.rejects(complete({ ...current, cookie: '' }, fetcher), { status: 400, step: 'state' })
  await assert.rejects(complete({ ...current, cookie: `${current.cookie}; ${current.cookie}` }, fetcher), { status: 400, step: 'state' })
  clock.mock.mockImplementation(() => now + 600_000)
  await assert.rejects(complete(current, fetcher), { status: 400, step: 'state' })
  assert.equal(providerCalls, 0)
})

test('rejects a different grant, missing refresh token or invalid Gmail profile', async () => {
  const current = await flow()
  const cases = [
    [{ access_token: 'fixture', refresh_token: refreshToken, scope: `${scope} https://mail.google.com/` }, 403, 'token_scope'],
    [{ access_token: 'fixture', scope }, 502, 'token_missing_refresh'],
    [{ refresh_token: refreshToken, scope }, 502, 'token_exchange'],
  ]
  for (const [tokens, status, step] of cases) {
    let calls = 0
    await assert.rejects(complete(current, async () => { calls += 1; return Response.json(tokens) }),
      { status, step, providerStatus: 200 })
    assert.equal(calls, 1)
  }
  await assert.rejects(complete(current, (url) => url.pathname === '/token'
    ? provider(url) : Response.json({ emailAddress: 'mailbox@example.test\nother' })),
  { status: 502, step: 'profile', providerStatus: 200 })
})

test('callback diagnostics distinguish provider HTTP and network failures and disclose only fixed reason codes', async () => {
  const current = await flow()
  const privateDetail = 'provider-private-detail'
  const providerErrors = [
    ['token_exchange', 401, { error: 'invalid_client', error_description: privateDetail }, 'invalid_client'],
    ['token_exchange', 429, { error: privateDetail }, undefined],
    ['profile', 403, { error: { message: privateDetail, details: [{ reason: 'SERVICE_DISABLED', metadata: privateDetail }] } }, 'service_disabled'],
    ['profile', 403, { error: { errors: [{ reason: 'insufficientPermissions' }] } }, 'scope_insufficient'],
    ['profile', 500, { error: { details: [{ reason: privateDetail }] } }, undefined],
  ]
  for (const [step, providerStatus, body, providerReason] of providerErrors) {
    const fetcher = url => url.pathname === '/token' && step === 'profile'
      ? provider(url) : Response.json(body, { status: providerStatus })
    await assert.rejects(complete(current, fetcher), error => {
      assert.ok(error instanceof GmailOAuthCallbackError)
      assert.equal(error.status, 502)
      assert.equal(error.step, step)
      assert.equal(error.providerStatus, providerStatus)
      assert.equal(error.providerReason, providerReason)
      assert.equal(error.cause, undefined)
      assert.equal(error.message.includes(privateDetail), false)
      assert.equal(JSON.stringify(error).includes(privateDetail), false)
      return true
    })
  }

  for (const step of ['token_exchange', 'profile']) {
    const fetcher = url => {
      if (url.pathname === '/token' && step === 'profile') return provider(url)
      throw new Error(privateDetail)
    }
    await assert.rejects(complete(current, fetcher), {
      status: 502, step, providerStatus: undefined, providerReason: undefined, message: 'Google Gmail service is unavailable',
    })
  }

  let calls = 0
  await assert.rejects(complete(current, async (_url, options) => {
    calls += 1
    assert.equal(options.redirect, 'manual')
    return new Response(null, { status: 307, headers: { Location: 'https://untrusted.example' } })
  }), { status: 502, step: 'token_exchange', providerStatus: 307 })
  assert.equal(calls, 1)
})

test('refreshes only an authenticated token envelope and distinguishes invalid_grant from a transient outage', async () => {
  const current = await flow()
  const { sealedRefreshToken } = await complete(current, provider)
  const newToken = await refreshGmailAccess(sealedRefreshToken, env, async (url, options) => {
    assert.equal(url.href, 'https://oauth2.googleapis.com/token')
    assert.equal(options.method, 'POST')
    assert.deepEqual(Object.fromEntries(options.body), {
      grant_type: 'refresh_token', refresh_token: refreshToken,
      client_id: env.MUSE_GMAIL_OAUTH_CLIENT_ID, client_secret: env.MUSE_GMAIL_OAUTH_CLIENT_SECRET,
    })
    return Response.json({ access_token: 'new-fixture-access-token' })
  })
  assert.equal(newToken, 'new-fixture-access-token')
  await assert.rejects(refreshGmailAccess(sealedRefreshToken, env, async () =>
    Response.json({ error: 'invalid_grant', error_description: 'provider-private-detail' }, { status: 400 })),
  { status: 401, message: 'Gmail connection expired. Connect again.' })
  await assert.rejects(refreshGmailAccess(sealedRefreshToken, env, async () =>
    new Response(null, { status: 503 })), { status: 502 })

  let calls = 0
  const fetcher = async () => { calls += 1; return Response.json({}) }
  const corrupted = sealedRefreshToken.replace(/(\.[^.]+\.)(.)/, (_, prefix, char) => `${prefix}${char === 'a' ? 'b' : 'a'}`)
  await assert.rejects(refreshGmailAccess(corrupted, env, fetcher), { status: 500 })
  await assert.rejects(refreshGmailAccess(current.cookie.slice(current.cookie.indexOf('=') + 1), env, fetcher), { status: 500 })
  assert.equal(calls, 0)
})

test('disconnects active and already invalid credentials while surfacing a transient failure', async () => {
  const { sealedRefreshToken } = await complete(await flow(), provider)
  await revokeGmailAccess(sealedRefreshToken, env, async (url, options) => {
    assert.equal(url.href, 'https://oauth2.googleapis.com/revoke')
    assert.equal(options.method, 'POST')
    assert.deepEqual(Object.fromEntries(options.body), { token: refreshToken })
    return new Response(null)
  })
  await revokeGmailAccess(sealedRefreshToken, env, async () => Response.json({ error: 'invalid_token' }, { status: 400 }))
  await assert.rejects(revokeGmailAccess(sealedRefreshToken, env, async () => Response.json({ error: 'unknown' }, { status: 400 })), { status: 502 })
  await assert.rejects(revokeGmailAccess(sealedRefreshToken, env, async () => { throw new Error('provider-private-detail') }),
    { status: 502, message: 'Google Gmail service is unavailable' })
})
