import type { SupabaseEnv } from './supabase-store.js'

interface GmailConnection {
  id: string
  email: string
  sealedRefreshToken: string
}

export function createGmailStore(env: SupabaseEnv) {
  async function rpc<T>(operation: 'get' | 'connect' | 'dismissed' | 'dismiss' | 'disconnect', data: object | null = null): Promise<T> {
    const response = await fetch(new URL('/rest/v1/rpc/muse_web_gmail', env.SUPABASE_URL), {
      method: 'POST',
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_token: env.MUSE_DB_TOKEN, p_operation: operation, p_data: data }),
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) throw new Error('Gmail storage request failed')
    return await response.json() as T
  }

  return {
    get: () => rpc<GmailConnection | null>('get'),
    connect: (connectionId: string, email: string, sealedRefreshToken: string) =>
      rpc<boolean>('connect', { connectionId, email, sealedRefreshToken }),
    dismissed: (connectionId: string) => rpc<string[] | null>('dismissed', { connectionId }),
    dismiss: (connectionId: string, suggestionId: string) => rpc<boolean>('dismiss', { connectionId, suggestionId }),
    disconnect: (connectionId: string) => rpc<boolean>('disconnect', { connectionId }),
  }
}
