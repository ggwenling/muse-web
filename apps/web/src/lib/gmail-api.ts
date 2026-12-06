import type { GmailStatus, GmailSuggestion } from '@muse/shared'
import { request } from './api'

const base = '/api/gmail'

export function getGmailStatus(signal?: AbortSignal): Promise<GmailStatus> {
  return request(`${base}/status`, { signal })
}

export function scanGmail(useGemini: boolean, signal?: AbortSignal): Promise<GmailSuggestion[]> {
  return request(`${base}/scan`, { method: 'POST', body: JSON.stringify({ useGemini }), signal })
}

export function dismissGmailSuggestion(id: string): Promise<void> {
  return request(`${base}/dismiss`, { method: 'POST', body: JSON.stringify({ id }) })
}

export function disconnectGmail(): Promise<void> {
  return request(`${base}/disconnect`, { method: 'POST' })
}
