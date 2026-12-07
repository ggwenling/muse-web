import type { GmailStatus } from '@muse/shared'
import { HttpError } from '../apps/api/src/http-error.js'
import { discoverGmailSubscriptions, isValidGeminiModel } from '../apps/api/src/services/gmail-discovery.js'
import { getSessionCookie, type AuthEnv } from './email-auth.js'
import {
  clearGmailOAuthCookie, finishGmailOAuth, GmailOAuthCallbackError, isGmailConfigured, refreshGmailAccess, revokeGmailAccess,
  startGmailOAuth, type GmailOAuthEnv,
} from './gmail-oauth.js'
import { createGmailStore } from './gmail-store.js'
import { createSupabaseStore } from './supabase-store.js'

export interface GmailEnv extends AuthEnv, GmailOAuthEnv {
  MUSE_GMAIL_VERTEX_API_KEY?: string
  MUSE_GMAIL_GEMINI_MODEL?: string
}

const privateHeaders = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }

const callbackFailure = {
  state: 'state_error', google_return: 'google_error', token_exchange: 'token_error',
  token_scope: 'scope_error', token_missing_refresh: 'refresh_error', profile: 'profile_error',
} as const satisfies Record<GmailOAuthCallbackError['step'], string>

type GmailRedirect = 'connected' | 'denied' | 'error' | 'client_error' | 'storage_error' |
  (typeof callbackFailure)[keyof typeof callbackFailure]

function subscriptionRedirect(result: GmailRedirect) {
  return new Response(null, {
    status: 303,
    headers: { ...privateHeaders, Location: `/?tab=subscriptions&gmail=${result}`, 'Set-Cookie': clearGmailOAuthCookie },
  })
}

function getGemini(env: GmailEnv) {
  const apiKey = env.MUSE_GMAIL_VERTEX_API_KEY?.trim()
  const model = env.MUSE_GMAIL_GEMINI_MODEL?.trim()
  return apiKey && model && isValidGeminiModel(model) ? { apiKey, model } : undefined
}

function subscriptionIdentity(name: string, cycle: string, currency: string) {
  return `${name.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')}\0${cycle}\0${currency}`
}

export async function handleGmail(
  request: Request, url: URL, env: GmailEnv, readBody: (request: Request) => Promise<unknown>,
) {
  const path = url.pathname.replace(/\/$/, '').toLowerCase()
  const method = request.method
  const configured = isGmailConfigured(env)
  const store = createGmailStore(env)
  const gemini = getGemini(env)
  let callbackStage: 'lookup' | 'oauth' | 'save' = 'lookup'
  try {
    if (path === '/api/gmail/status' && (method === 'GET' || method === 'HEAD')) {
      const connection = configured ? await store.get() : null
      const status: GmailStatus = { configured, connectedEmail: connection?.email ?? null, geminiAvailable: configured && !!gemini }
      return method === 'HEAD' ? new Response(null, { headers: privateHeaders }) : Response.json(status, { headers: privateHeaders })
    }
    if (path === '/api/gmail/connect' && method === 'POST') {
      if (!configured || await store.get()) return subscriptionRedirect('error')
      return await startGmailOAuth(url, getSessionCookie(request)!, env)
    }
    if (path === '/api/gmail/callback' && method === 'GET') {
      if (!configured || await store.get()) return subscriptionRedirect('error')
      callbackStage = 'oauth'
      const connection = await finishGmailOAuth(request, url, getSessionCookie(request)!, env)
      callbackStage = 'save'
      const saved = await store.connect(crypto.randomUUID(), connection.email, connection.sealedRefreshToken)
      if (saved !== true) {
        console.warn('Gmail OAuth callback failed', { step: 'save', reason: 'connection_not_inserted' })
        return subscriptionRedirect('storage_error')
      }
      return subscriptionRedirect('connected')
    }
    if (!['/api/gmail/scan', '/api/gmail/dismiss', '/api/gmail/disconnect'].includes(path) || method !== 'POST') {
      throw new HttpError(404, 'Gmail endpoint not found')
    }
    if (!configured) throw new HttpError(503, 'Gmail 尚未配置')
    const connection = await store.get()
    if (!connection && path === '/api/gmail/disconnect') return new Response(null, { status: 204, headers: privateHeaders })
    if (!connection) throw new HttpError(409, '请先连接 Gmail')

    if (path === '/api/gmail/disconnect') {
      await revokeGmailAccess(connection.sealedRefreshToken, env)
      await store.disconnect(connection.id)
      return new Response(null, { status: 204, headers: privateHeaders })
    }

    const body = await readBody(request)
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, '请求格式无效')
    if (path === '/api/gmail/dismiss') {
      const id = 'id' in body && body.id
      if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw new HttpError(400, '建议编号无效')
      if (!await store.dismiss(connection.id, id)) throw new HttpError(409, 'Gmail 连接已更改，请刷新后重试')
      return new Response(null, { status: 204, headers: privateHeaders })
    }

    const useGemini = 'useGemini' in body && body.useGemini === true
    if (useGemini && !gemini) throw new HttpError(409, 'Gemini 尚未配置，请使用规则扫描')
    const access = await refreshGmailAccess(connection.sealedRefreshToken, env)
    const [suggestions, subscriptions] = await Promise.all([
      discoverGmailSubscriptions(access, { gemini: useGemini ? gemini : undefined }),
      createSupabaseStore(env).listSubscriptions(),
    ])
    const dismissed = await store.dismissed(connection.id)
    if (!dismissed) throw new HttpError(409, 'Gmail 连接已更改，请刷新后重试')
    const seen = new Set(subscriptions.filter(item => item.status === 'active')
      .map(item => subscriptionIdentity(item.name, item.cycle, item.currency)))
    const ignored = new Set(dismissed)
    const discovered = suggestions.filter(item => {
      const identity = subscriptionIdentity(item.name, item.cycle, item.currency)
      if (seen.has(identity) || ignored.has(item.id)) return false
      seen.add(identity)
      return true
    })
    return Response.json(discovered, { headers: privateHeaders })
  } catch (error) {
    if (path === '/api/gmail/callback' && method === 'GET') {
      if (url.searchParams.get('error') === 'access_denied') return subscriptionRedirect('denied')
      if (error instanceof GmailOAuthCallbackError) {
        console.warn('Gmail OAuth callback failed', {
          step: error.step, status: error.providerStatus ?? error.status, reason: error.providerReason,
        })
        const clientRejected = error.providerReason === 'invalid_client' || error.providerReason === 'unauthorized_client'
        return subscriptionRedirect(clientRejected ? 'client_error' : callbackFailure[error.step])
      }
      console.warn('Gmail OAuth callback failed', { step: callbackStage })
      return subscriptionRedirect(callbackStage === 'oauth' ? 'error' : 'storage_error')
    }
    if (path === '/api/gmail/connect' && method === 'POST') return subscriptionRedirect('error')
    const status = error instanceof HttpError ? error.status : 502
    const message = error instanceof HttpError ? error.message : 'Gmail 服务暂不可用，请重试'
    return Response.json({ error: message }, { status, headers: privateHeaders })
  }
}

export function gmailPrivacyPage(head: boolean) {
  return new Response(head ? null : `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Gmail 数据使用 · Muse Web</title>
<style>body{max-width:38rem;margin:3rem auto;padding-inline:1rem;font:1rem/1.65 system-ui;color-scheme:light dark}h1{line-height:1.2}</style>
<main><h1>Gmail 数据使用</h1>
<p>连接 Gmail 后，Muse Web 只读扫描近期与续费、账单和订阅收据相关的邮件。扫描结果用于生成待确认的订阅建议。邮件正文和附件不会保存到 Muse Web。</p>
<p>规则扫描由 Muse Web 处理。如果你明确选择使用 Gemini，Muse Web 只会把提取出的金额、币种、周期和日期交给 Google Cloud 的 Gemini，用于核对这些字段。</p>
<p>你可以在订阅页断开 Gmail，撤销应用权限并移除本地保存的加密连接凭据和忽略记录。已确认添加的订阅可在订阅页删除。</p>
<p>Muse Web 使用从 Google Workspace 权限获得的信息时遵守 <a href="https://developers.google.com/workspace/workspace-api-user-data-developer-policy">Google Workspace 用户数据政策</a>，包括有限使用要求。</p>
<p><a href="/?tab=subscriptions">返回订阅</a></p></main></html>`, {
    headers: { ...privateHeaders, 'Content-Type': 'text/html; charset=utf-8' },
  })
}
