import { HttpError } from '../apps/api/src/http-error.js'

export interface GmailOAuthEnv {
  MUSE_GMAIL_OAUTH_CLIENT_ID?: string
  MUSE_GMAIL_OAUTH_CLIENT_SECRET?: string
  MUSE_GMAIL_ENCRYPTION_KEY?: string
}

type GmailOAuthCallbackStep = 'state' | 'google_return' | 'token_exchange' | 'token_scope' | 'token_missing_refresh' | 'profile'
type GmailOAuthProviderReason = 'access_denied' | 'invalid_client' | 'invalid_grant' | 'redirect_uri_mismatch' |
  'unauthorized_client' | 'service_disabled' | 'scope_insufficient'

export class GmailOAuthCallbackError extends HttpError {
  constructor(
    status: number,
    message: string,
    readonly step: GmailOAuthCallbackStep,
    readonly providerStatus?: number,
    readonly providerReason?: GmailOAuthProviderReason,
  ) {
    super(status, message)
  }
}

const callbackPath = '/api/gmail/callback'
const readonlyScope = 'https://www.googleapis.com/auth/gmail.readonly'
const authorizationEndpoint = 'https://accounts.google.com/o/oauth2/v2/auth'
const tokenEndpoint = 'https://oauth2.googleapis.com/token'
const profileEndpoint = 'https://gmail.googleapis.com/gmail/v1/users/me/profile'
const revokeEndpoint = 'https://oauth2.googleapis.com/revoke'

const cookieName = '__Host-muse-gmail-oauth'
const cookieOptions = 'Path=/; HttpOnly; Secure; SameSite=Lax'
const stateSeconds = 10 * 60
export const clearGmailOAuthCookie = `${cookieName}=; Max-Age=0; ${cookieOptions}`

const refreshContext = 'muse-web.gmail.refresh-token.v1'
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const noncePattern = /^[A-Za-z0-9_-]{43}$/
const invalidState = 'Gmail connection expired or invalid. Start again.'
const permissionDenied = 'Gmail read-only permission was not granted'
const knownProviderReasons = new Map<string, GmailOAuthProviderReason>([
  ['access_denied', 'access_denied'],
  ['invalid_client', 'invalid_client'],
  ['invalid_grant', 'invalid_grant'],
  ['redirect_uri_mismatch', 'redirect_uri_mismatch'],
  ['unauthorized_client', 'unauthorized_client'],
  ['service_disabled', 'service_disabled'],
  ['SERVICE_DISABLED', 'service_disabled'],
  ['accessNotConfigured', 'service_disabled'],
  ['scope_insufficient', 'scope_insufficient'],
  ['ACCESS_TOKEN_SCOPE_INSUFFICIENT', 'scope_insufficient'],
  ['insufficientPermissions', 'scope_insufficient'],
])

export function isGmailConfigured(env: GmailOAuthEnv): env is Required<GmailOAuthEnv> {
  return Boolean(env.MUSE_GMAIL_OAUTH_CLIENT_ID?.trim() && env.MUSE_GMAIL_OAUTH_CLIENT_SECRET?.trim() &&
    /^[A-Fa-f0-9]{64}$/.test(env.MUSE_GMAIL_ENCRYPTION_KEY ?? ''))
}

async function configuration(env: GmailOAuthEnv) {
  if (!isGmailConfigured(env)) throw new HttpError(503, 'Gmail connection is unavailable')
  const hex = env.MUSE_GMAIL_ENCRYPTION_KEY
  const bytes = Uint8Array.from(hex.match(/../g)!, value => Number.parseInt(value, 16))
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt'])
  return { key, clientId: env.MUSE_GMAIL_OAUTH_CLIENT_ID.trim(), clientSecret: env.MUSE_GMAIL_OAUTH_CLIENT_SECRET.trim() }
}

function base64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function decodeBase64Url(value: string) {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0))
}

async function seal(value: string, key: CryptoKey, context: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(context) }, key, encoder.encode(value),
  )
  return `v1.${base64Url(iv)}.${base64Url(new Uint8Array(ciphertext))}`
}

async function unseal(value: string, key: CryptoKey, context: string) {
  const parts = /^v1\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]+)$/.exec(value)
  if (!parts) throw new Error('Invalid Gmail credential envelope')
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decodeBase64Url(parts[1]), additionalData: encoder.encode(context) }, key, decodeBase64Url(parts[2]),
  )
  return decoder.decode(plaintext)
}

function callbackUri(url: URL, sessionBinding: string) {
  if (url.protocol !== 'https:') throw new HttpError(400, 'Gmail connection requires HTTPS')
  if (!sessionBinding) throw new HttpError(401, 'Authentication required')
  return new URL(callbackPath, url.origin).href
}

function stateContext(redirectUri: string, sessionBinding: string) {
  return `muse-web.gmail.oauth-state.v1\n${redirectUri}\n${sessionBinding}`
}

function asObject(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, unknown>
}

function tokenValue(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !/[\s\x00-\x1f\x7f]/.test(value)
}

async function providerFetch(fetcher: typeof fetch, url: string, options: RequestInit = {}) {
  try {
    return await fetcher(new URL(url), { ...options, redirect: 'manual', signal: AbortSignal.timeout(10_000) })
  } catch {
    throw new HttpError(502, 'Google Gmail service is unavailable')
  }
}

async function responseObject(response: Response) {
  try {
    return asObject(await response.json())
  } catch {
    return undefined
  }
}

function knownReason(value: unknown) {
  return typeof value === 'string' ? knownProviderReasons.get(value) : undefined
}

function providerReason(payload: Record<string, unknown> | undefined) {
  const error = payload?.error
  if (typeof error === 'string') return knownReason(error)
  const details = asObject(error)
  for (const entries of [details?.details, details?.errors]) {
    if (!Array.isArray(entries)) continue
    for (const entry of entries) {
      const reason = knownReason(asObject(entry)?.reason)
      if (reason) return reason
    }
  }
}

async function callbackRequest(step: 'token_exchange' | 'profile', request: Promise<Response>) {
  try {
    return await request
  } catch {
    throw new GmailOAuthCallbackError(502, 'Google Gmail service is unavailable', step)
  }
}

function postForm(fetcher: typeof fetch, url: string, form: Record<string, string>) {
  return providerFetch(fetcher, url, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form),
  })
}

function hasReadonlyScope(payload: Record<string, unknown> | undefined) {
  const scope = payload?.scope
  return scope === undefined || (typeof scope === 'string' && scope.trim() === readonlyScope)
}

export async function startGmailOAuth(url: URL, sessionBinding: string, env: GmailOAuthEnv) {
  const redirectUri = callbackUri(url, sessionBinding)
  const { key, clientId } = await configuration(env)
  const state = base64Url(crypto.getRandomValues(new Uint8Array(32)))
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(verifier)))
  const sealedState = await seal(JSON.stringify({ state, verifier, expiresAt: Date.now() + stateSeconds * 1000 }),
    key, stateContext(redirectUri, sessionBinding))

  const location = new URL(authorizationEndpoint)
  location.search = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: readonlyScope,
    access_type: 'offline', prompt: 'consent', state, code_challenge: base64Url(challenge), code_challenge_method: 'S256',
  }).toString()
  return new Response(null, {
    status: 302,
    headers: {
      Location: location.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
      'Set-Cookie': `${cookieName}=${sealedState}; Max-Age=${stateSeconds}; ${cookieOptions}`,
    },
  })
}

export async function finishGmailOAuth(request: Request, url: URL, sessionBinding: string, env: GmailOAuthEnv, fetcher = fetch):
Promise<{ email: string; sealedRefreshToken: string }> {
  let redirectUri: string
  let auth: Awaited<ReturnType<typeof configuration>>
  try {
    redirectUri = callbackUri(url, sessionBinding)
    if (request.method !== 'GET' || url.pathname !== callbackPath) throw new HttpError(400, invalidState)
    auth = await configuration(env)
  } catch (error) {
    if (error instanceof HttpError) throw new GmailOAuthCallbackError(error.status, error.message, 'state')
    throw new GmailOAuthCallbackError(500, 'Gmail connection is unavailable', 'state')
  }
  const { key, clientId, clientSecret } = auth
  const states = url.searchParams.getAll('state')
  const cookies = request.headers.get('Cookie')?.split(';').map(cookie => cookie.trim())
    .filter(cookie => cookie.startsWith(`${cookieName}=`))
  if (states.length !== 1 || !noncePattern.test(states[0]) || cookies?.length !== 1) {
    throw new GmailOAuthCallbackError(400, invalidState, 'state')
  }

  let pending: Record<string, unknown> | undefined
  try {
    const plaintext = await unseal(cookies[0].slice(cookieName.length + 1), key, stateContext(redirectUri, sessionBinding))
    pending = asObject(JSON.parse(plaintext))
  } catch {
    throw new GmailOAuthCallbackError(400, invalidState, 'state')
  }
  if (pending?.state !== states[0] || typeof pending.expiresAt !== 'number' || pending.expiresAt <= Date.now() ||
    typeof pending.verifier !== 'string' || !noncePattern.test(pending.verifier)) {
    throw new GmailOAuthCallbackError(400, invalidState, 'state')
  }
  const codes = url.searchParams.getAll('code')
  if (url.searchParams.has('error') || codes.length !== 1 || !tokenValue(codes[0])) {
    throw new GmailOAuthCallbackError(400, 'Gmail authorization was not completed', 'google_return', undefined,
      knownReason(url.searchParams.get('error')))
  }

  const exchange = await callbackRequest('token_exchange', postForm(fetcher, tokenEndpoint, {
    grant_type: 'authorization_code', code: codes[0], redirect_uri: redirectUri, code_verifier: pending.verifier,
    client_id: clientId, client_secret: clientSecret,
  }))
  const tokens = await responseObject(exchange)
  if (!exchange.ok) {
    throw new GmailOAuthCallbackError(502, 'Google did not complete Gmail authorization', 'token_exchange',
      exchange.status, providerReason(tokens))
  }
  if (!hasReadonlyScope(tokens)) throw new GmailOAuthCallbackError(403, permissionDenied, 'token_scope', exchange.status)
  if (!tokenValue(tokens?.access_token)) {
    throw new GmailOAuthCallbackError(502, 'Google did not complete Gmail authorization', 'token_exchange', exchange.status)
  }
  if (!tokenValue(tokens.refresh_token)) {
    throw new GmailOAuthCallbackError(502, 'Google did not complete Gmail authorization', 'token_missing_refresh', exchange.status)
  }

  const profile = await callbackRequest('profile', providerFetch(fetcher, profileEndpoint, {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  }))
  const account = await responseObject(profile)
  if (!profile.ok) {
    throw new GmailOAuthCallbackError(502, 'Google did not return a Gmail account', 'profile', profile.status, providerReason(account))
  }
  const email = account?.emailAddress
  if (typeof email !== 'string' || !/^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+$/.test(email)) {
    throw new GmailOAuthCallbackError(502, 'Google did not return a Gmail account', 'profile', profile.status)
  }
  return { email, sealedRefreshToken: await seal(tokens.refresh_token, key, refreshContext) }
}

async function openRefreshToken(value: string, key: CryptoKey) {
  try {
    return await unseal(value, key, refreshContext)
  } catch {
    throw new HttpError(500, 'Gmail connection credentials are unavailable')
  }
}

export async function refreshGmailAccess(sealedRefreshToken: string, env: GmailOAuthEnv, fetcher = fetch): Promise<string> {
  const { key, clientId, clientSecret } = await configuration(env)
  const refreshToken = await openRefreshToken(sealedRefreshToken, key)
  const response = await postForm(fetcher, tokenEndpoint, {
    grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret,
  })
  const tokens = await responseObject(response)
  if (!response.ok) {
    if (tokens?.error === 'invalid_grant') throw new HttpError(401, 'Gmail connection expired. Connect again.')
    throw new HttpError(502, 'Google could not refresh Gmail access')
  }
  if (!hasReadonlyScope(tokens)) throw new HttpError(403, permissionDenied)
  if (!tokenValue(tokens?.access_token)) throw new HttpError(502, 'Google could not refresh Gmail access')
  return tokens.access_token
}

export async function revokeGmailAccess(sealedRefreshToken: string, env: GmailOAuthEnv, fetcher = fetch): Promise<void> {
  const { key } = await configuration(env)
  const token = await openRefreshToken(sealedRefreshToken, key)
  const response = await postForm(fetcher, revokeEndpoint, { token })
  if (response.ok) return
  const error = response.status === 400 ? (await responseObject(response))?.error : undefined
  if (error === 'invalid_token' || error === 'invalid_grant') return
  throw new HttpError(502, 'Google could not disconnect Gmail')
}
