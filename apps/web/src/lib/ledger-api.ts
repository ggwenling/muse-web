import type { LedgerCategory, LedgerEntry, LedgerEntryInput, LedgerMonth } from '@muse/shared'
import { request } from './api'

const base = '/api/ledger'
const entries = `${base}/entries`
const categories = `${base}/categories`

export function getLedgerMonth(month: string, signal?: AbortSignal): Promise<LedgerMonth> {
  return request(`${base}/months/${encodeURIComponent(month)}`, { signal })
}

export function listLedgerCategories(signal?: AbortSignal): Promise<LedgerCategory[]> {
  return request(categories, { signal })
}

export function saveLedgerEntry(input: LedgerEntryInput, id?: string): Promise<LedgerEntry> {
  return request(id ? `${entries}/${encodeURIComponent(id)}` : entries, {
    method: id ? 'PUT' : 'POST',
    body: JSON.stringify(input),
  })
}

export function deleteLedgerEntry(id: string): Promise<void> {
  return request(`${entries}/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function saveLedgerCategory(name: string, category?: LedgerCategory): Promise<LedgerCategory> {
  return request(category ? `${categories}/${encodeURIComponent(category.id)}` : categories, {
    method: category ? 'PATCH' : 'POST',
    body: JSON.stringify(category ? { name, archived: category.archived } : { name }),
  })
}

export async function getLatestLedgerExpense(signal?: AbortSignal): Promise<LedgerEntry | null> {
  const { entry } = await request<{ entry: LedgerEntry | null }>(`${base}/latest-expense`, { signal })
  return entry
}
