import type { SupabaseEnv } from './supabase-store.js'

export interface AuthEnv extends SupabaseEnv {
  MUSE_OWNER_EMAIL?: string
  MUSE_SESSION_SECRET?: string
}

const cookieName = '__Host-muse_session'
const cookieOptions = 'Path=/; HttpOnly; Secure; SameSite=Lax'
const sessionSeconds = 24 * 60 * 60
const encoder = new TextEncoder()
const codePattern = /^[0-9]{6,10}$/

function ownerEmail(env: AuthEnv) {
  return env.MUSE_OWNER_EMAIL?.trim().toLowerCase()
}

function sessionKey(secret: string) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

export function getSessionCookie(request: Request) {
  return request.headers.get('Cookie')?.split(';').map(value => value.trim())
    .find(value => value.startsWith(cookieName + '='))?.slice(cookieName.length + 1)
}

export async function getSessionEmail(request: Request, env: AuthEnv) {
  const email = ownerEmail(env)
  if (!env.MUSE_SESSION_SECRET || !email) return
  const match = /^(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(getSessionCookie(request) ?? '')
  if (!match || Number(match[1]) <= Date.now() / 1000) return
  const signature = Uint8Array.from(atob(match[2].replaceAll('-', '+').replaceAll('_', '/') + '='), char => char.charCodeAt(0))
  const verified = await crypto.subtle.verify('HMAC', await sessionKey(env.MUSE_SESSION_SECRET),
    signature, encoder.encode(`${email}:${match[1]}`))
  if (verified) return email
}

export async function readEmailSession(request: Request, env: AuthEnv) {
  const headers = { 'Cache-Control': 'no-store' }
  if (request.method !== 'GET') {
    return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } })
  }
  const email = await getSessionEmail(request, env)
  return email
    ? Response.json({ email }, { headers })
    : Response.json({ error: 'Authentication required' }, { status: 401, headers })
}

export function logout(request: Request, origin: string) {
  const headers = { 'Cache-Control': 'no-store' }
  if (request.method !== 'POST') {
    return new Response(null, { status: 405, headers: { ...headers, Allow: 'POST' } })
  }
  if (request.headers.get('Origin') !== origin) return new Response(null, { status: 403, headers })
  return new Response(null, {
    status: 303,
    headers: { ...headers, Location: '/', 'Set-Cookie': `${cookieName}=; Max-Age=0; ${cookieOptions}` },
  })
}

function escapeAttribute(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export function loginPage({ email = '', codeStep = false, error = '', status = 200, head = false } = {}) {
  const address = escapeAttribute(email)
  const body = `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>邮箱登录 · Muse Web</title>
<style>
  :root{color-scheme:dark;background:#13110f;color:#efede9;font:1rem/1.55 system-ui,sans-serif}
  body{margin:0;padding:clamp(1rem,5vw,3rem);display:grid;place-items:center;min-block-size:100svh;box-sizing:border-box}
  main{box-sizing:border-box;width:min(100%,25rem);background:#1e1c19;border:1px solid #423f3b;border-radius:1.25rem;padding:clamp(1.25rem,6vw,2.25rem)}
  h1{margin:0 0 .45rem;font:2rem/1.2 Georgia,serif}
  p{margin:0 0 1rem;color:#ccc6bd}
  form{display:grid;gap:.55rem}
  input,button{box-sizing:border-box;font:inherit;min-height:3rem;border-radius:.65rem;padding:.55rem .8rem}
  input{min-width:0;width:100%;color:inherit;background:#13110f;border:1px solid #736c63}
  button{margin-top:.35rem;border:1px solid transparent;background:#efede9;color:#181512;font-weight:650;cursor:pointer}
  a{color:#e5c8a2;display:inline-block;margin-top:.8rem}
  :focus-visible{outline:2px solid #e5c8a2;outline-offset:3px}
  [role=alert]{color:#ffc2b7}
</style>
<main>
  <h1>Muse Web</h1>
  <p>${codeStep ? '如果邮箱有访问权限，你会收到验证码。' : '使用邮箱验证码登录。'}</p>
  ${error ? `<p role="alert" id="login-error">${error}</p>` : ''}
  ${codeStep ? `
  <form method="post" action="/auth/verify">
    <input type="hidden" name="email" value="${address}">
    <label for="code">邮箱验证码</label>
    <input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" maxlength="10" required${error ? ' aria-invalid="true" aria-describedby="login-error"' : ''}>
    <button type="submit">验证并登录</button>
  </form>
  <a href="/">返回并重新发送</a>` : `
  <form method="post" action="/auth/email">
    <label for="email">邮箱</label>
    <input id="email" name="email" type="email" autocomplete="email" autocapitalize="none" spellcheck="false" maxlength="254" value="${address}" required>
    <button type="submit">发送验证码</button>
  </form>`}
</main>
</html>`
  return new Response(head ? null : body, {
    status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

async function authFields(request: Request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded') || !request.body) return
  const reader = request.body.pipeThrough(new TextDecoderStream()).getReader()
  let body = ''
  for (;;) {
    const chunk = await reader.read()
    if (chunk.done) return new URLSearchParams(body)
    body += chunk.value
    if (body.length > 2048) {
      await reader.cancel()
      return
    }
  }
}

export async function handleEmailAuth(request: Request, url: URL, env: AuthEnv) {
  if (request.method !== 'POST') return Response.redirect(new URL('/', url), 303)
  if (request.headers.get('Origin') !== url.origin) return loginPage({ status: 403, error: '请从本站登录页重试。' })
  if (!env.MUSE_SESSION_SECRET || !ownerEmail(env)) return loginPage({ status: 503, error: '登录暂不可用。' })

  const form = await authFields(request)
  const email = form?.get('email')?.trim().toLowerCase() ?? ''
  const codeStep = url.pathname === '/auth/verify'
  const token = form?.get('code')?.trim() ?? ''
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)) {
    return loginPage({ status: 400, error: '请输入有效的邮箱地址。' })
  }
  if (email !== ownerEmail(env)) {
    return codeStep
      ? loginPage({ email, codeStep, status: 401, error: '验证码无效或已过期。' })
      : loginPage({ email, codeStep: true })
  }
  if (codeStep && !codePattern.test(token)) {
    return loginPage({ email, codeStep, status: 400, error: '请输入邮件中的数字验证码。' })
  }

  try {
    const result = await fetch(new URL(codeStep ? '/auth/v1/verify' : '/auth/v1/otp', env.SUPABASE_URL), {
      method: 'POST',
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(codeStep ? { email, token, type: 'email' } : { email, create_user: false }),
      signal: AbortSignal.timeout(10000),
    })
    if (result.status === 429) return loginPage({ email, codeStep, status: 429, error: '请求太频繁，请稍后重试。' })
    if (!result.ok) {
      return codeStep && result.status < 500
        ? loginPage({ email, codeStep, status: 401, error: '验证码无效或已过期。' })
        : loginPage({ email, codeStep, status: 503, error: '暂时无法发送或验证验证码，请稍后重试。' })
    }
    if (!codeStep) return loginPage({ email, codeStep: true })

    const verified = await result.json() as { access_token?: string; user?: { email?: string } }
    if (!verified.access_token || verified.user?.email?.toLowerCase() !== email) {
      return loginPage({ email, codeStep, status: 401, error: '验证码无效或已过期。' })
    }
    const expiry = Math.floor(Date.now() / 1000) + sessionSeconds
    const bytes = await crypto.subtle.sign('HMAC', await sessionKey(env.MUSE_SESSION_SECRET), encoder.encode(`${email}:${expiry}`))
    const signature = btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replace(/=$/, '')
    return new Response(null, {
      status: 303,
      headers: {
        Location: '/', 'Cache-Control': 'no-store',
        'Set-Cookie': `${cookieName}=${expiry}.${signature}; Max-Age=${sessionSeconds}; ${cookieOptions}`,
      },
    })
  } catch {
    return loginPage({ email, codeStep, status: 503, error: '登录服务暂不可用，请稍后重试。' })
  }
}
