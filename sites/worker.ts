import { HttpError } from '../apps/api/src/http-error.js'
import type { Store } from '../apps/api/src/db.js'
import type { ApiRouter } from '../apps/api/src/routes/api-router.js'
import { registerDashboardRoutes } from '../apps/api/src/routes/dashboard.js'
import { registerGoalsRoutes } from '../apps/api/src/routes/goals.js'
import { registerLedgerRoutes } from '../apps/api/src/routes/ledger.js'
import { registerRemindersRoutes } from '../apps/api/src/routes/reminders.js'
import { registerSubscriptionsRoutes } from '../apps/api/src/routes/subscriptions.js'
import { registerTodosRoutes } from '../apps/api/src/routes/todos.js'
import { createMonthlyTotal } from '../apps/api/src/services/monthly-total.js'
import { getSessionEmail, handleEmailAuth, loginPage, logout, readEmailSession } from './email-auth.js'
import { gmailPrivacyPage, handleGmail, type GmailEnv } from './gmail.js'
import { createSupabaseStore } from './supabase-store.js'

declare const MUSE_ASSETS: Record<string, { content: string; type: string }>

interface Env extends GmailEnv {
  MUSE_AGENT_READ_HASH?: string
  MUSE_AGENT_WRITE_HASH?: string
  MUSE_LEDGER_READ_HASHES?: string
}

type Handler = Parameters<ApiRouter['get']>[1]
type ApiResponse = Parameters<Handler>[1]
type Route = { method: string; parts: string[]; handler: Handler }
const maximumBodySize = 100 * 1024

function splitPath(path: string) {
  return path.replace(/\/$/, '').split('/')
}

async function readBody(request: Request): Promise<unknown> {
  const [type, ...options] = (request.headers.get('Content-Type') ?? '').toLowerCase().split(';')
  if (type !== 'application/json' || !request.body) return undefined
  const charset = options.find(option => option.trim().startsWith('charset='))?.split('=')[1]?.trim()
  const encoding = request.headers.get('Content-Encoding')
  if ((charset && charset !== 'utf-8') || (encoding && encoding.toLowerCase() !== 'identity')) {
    throw new HttpError(415, 'Unsupported JSON charset or content encoding')
  }
  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0
  let body = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > maximumBodySize) {
      await reader.cancel()
      throw new HttpError(413, 'Request body too large')
    }
    body += decoder.decode(value, { stream: true })
  }
  body += decoder.decode()
  if (!body) return {}
  try {
    if (!/^[\x20\t\n\r]*[\[{]/.test(body)) throw new Error('Expected object or array')
    return JSON.parse(body)
  } catch {
    throw new HttpError(400, 'Invalid JSON body')
  }
}

function createApi(store: Store) {
  const routes: Route[] = []
  function router(prefix: string): ApiRouter {
    const add = (method: string) => (path: string, handler: Handler) => {
      routes.push({ method, parts: splitPath(prefix + path), handler })
    }
    return { get: add('GET'), post: add('POST'), put: add('PUT'), patch: add('PATCH'), delete: add('DELETE') }
  }

  const now = () => new Date()
  const monthlyTotal = createMonthlyTotal(store, now, (...args) => fetch(...args))
  router('/api/health').get('/', (_request, response) => {
    return store.initialize().then(() => response.json({ status: 'ok' }))
  })
  registerSubscriptionsRoutes(router('/api/subscriptions'), store, monthlyTotal)
  registerTodosRoutes(router('/api/todos'), store)
  registerRemindersRoutes(router('/api/reminders'), store)
  registerDashboardRoutes(router('/api/dashboard'), store, monthlyTotal, now)
  registerLedgerRoutes(router('/api/ledger'), store, (...args) => fetch(...args))
  registerGoalsRoutes(router('/api/goals'), store)

  return async (request: Request, path: string) => {
    try {
      const parts = splitPath(path)
      const method = request.method === 'HEAD' ? 'GET' : request.method
      const body = await readBody(request)
      for (const route of routes) {
        if (route.method !== method || route.parts.length !== parts.length) continue
        if (!route.parts.every((part, index) => part.startsWith(':') ? !!parts[index] : part === parts[index].toLowerCase())) continue

        const params: Record<string, string> = {}
        for (const [index, part] of route.parts.entries()) {
          if (part.startsWith(':')) params[part.slice(1)] = decodeURIComponent(parts[index])
        }
        if (params.id?.includes('\0')) throw new HttpError(404, 'Record not found')

        let status = 200
        let response: Response | undefined
        const result: ApiResponse = {
          json(data) { response = Response.json(data, { status }) },
          status(code) {
            status = code
            return result
          },
          sendStatus(code) { response = new Response(null, { status: code }) },
          end() { response = new Response(null, { status }) },
        }
        await route.handler({ body, params }, result)
        if (!response) throw new Error('API handler did not return a response')
        if (request.method === 'HEAD') return new Response(null, response)
        return response
      }
      return Response.json({ error: 'API endpoint not found' }, { status: 404 })
    } catch (error) {
      if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status })
      if (error instanceof URIError) return Response.json({ error: 'Invalid URL parameter' }, { status: 400 })
      console.error('Request failed:', error)
      return Response.json({ error: 'Internal server error' }, { status: 500 })
    }
  }
}

let cachedApi: { key: string; handler: ReturnType<typeof createApi> } | undefined

function getApi(env: Env) {
  const key = `${env.SUPABASE_URL}\0${env.SUPABASE_PUBLISHABLE_KEY}\0${env.MUSE_DB_TOKEN}`
  if (cachedApi?.key !== key) {
    cachedApi = { key, handler: createApi(createSupabaseStore(env)) }
  }
  return cachedApi.handler
}

function ledgerReader(hash: string, configured: string | undefined) {
  if (!configured) return false
  try {
    const agents: unknown = JSON.parse(configured)
    return !!agents && typeof agents === 'object' && !Array.isArray(agents) &&
      Object.entries(agents).some(([name, digest]) => name.trim() && digest === hash)
  } catch {
    return false
  }
}

async function access(request: Request, env: Env) {
  if (await getSessionEmail(request, env)) return 'owner'
  const token = /^Bearer ([a-f0-9]{64})$/i.exec(request.headers.get('Authorization') ?? '')?.[1]
  if (!token) return
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))
  const hash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
  if (hash === env.MUSE_AGENT_WRITE_HASH) return 'write'
  if (hash === env.MUSE_AGENT_READ_HASH) return 'read'
  if (ledgerReader(hash, env.MUSE_LEDGER_READ_HASHES)) return 'ledger-read'
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname
    const read = request.method === 'GET' || request.method === 'HEAD'
    if (path === '/auth/email' || path === '/auth/verify') return handleEmailAuth(request, url, env)
    if (path === '/auth/session') return readEmailSession(request, env)
    if (path === '/auth/logout') return logout(request, url.origin)
    if (path === '/gmail-privacy' && read) return gmailPrivacyPage(request.method === 'HEAD')
    if (/^\/api(?:\/|$)/i.test(path)) {
      const role = await access(request, env)
      const ledger = /^\/api\/ledger(?:\/|$)/i.test(path)
      const goals = /^\/api\/goals(?:\/|$)/i.test(path)
      const gmail = /^\/api\/gmail(?:\/|$)/i.test(path)
      const allowed = role === 'owner' ? read || request.headers.get('Origin') === url.origin
        : ledger ? role === 'ledger-read' && read
        : !goals && !gmail && (role === 'write' || (role === 'read' && read))
      if (!allowed) {
        return Response.json({ error: role ? 'Forbidden' : 'Authentication required' }, {
          status: role ? 403 : 401, headers: { 'Cache-Control': 'no-store' },
        })
      }
      if (gmail) return handleGmail(request, url, env, readBody)
      const response = await getApi(env)(request, path)
      response.headers.set('Cache-Control', 'no-store')
      return response
    }

    const asset = Object.hasOwn(MUSE_ASSETS, path) ? MUSE_ASSETS[path] : undefined
    if (!asset || (request.method !== 'GET' && request.method !== 'HEAD')) {
      return new Response('Not found', { status: 404 })
    }
    const html = asset.type.startsWith('text/html')
    if (html && !await getSessionEmail(request, env)) {
      return loginPage({ head: request.method === 'HEAD' })
    }
    return new Response(request.method === 'HEAD' ? null : asset.content, {
      headers: {
        'Content-Type': asset.type,
        'Cache-Control': html ? 'no-store' : path.startsWith('/assets/') ? 'private, max-age=31536000, immutable' : 'no-cache',
      },
    })
  },
}
