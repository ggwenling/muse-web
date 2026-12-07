import type { LedgerCategory, LedgerEntry, LedgerEntryInput, LedgerMonth } from '@muse/shared'
import { isSupportedCurrency, normalizeCurrencyCode } from '../currencies.js'
import { isDateOnly } from '../dates.js'
import type { Store } from '../db.js'
import { HttpError } from '../http-error.js'
import type { ApiRouter } from './api-router.js'

type Quote = Pick<LedgerEntry, 'cnyRate' | 'rateDate'>

const idPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i

function readFields(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'Expected an object')
  }
  return body as Record<string, unknown>
}

function ledgerId(value: string): string {
  if (!idPattern.test(value)) throw new HttpError(404, 'Ledger record not found')
  return value.toLowerCase()
}

function readCategoryName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0')) {
    throw new HttpError(400, 'Category name must be nonempty text')
  }
  return value.trim()
}

function readEntry(body: unknown): LedgerEntryInput {
  const { type, amount, currency, categoryId, date, note = '' } = readFields(body)
  if (type !== 'income' && type !== 'expense') throw new HttpError(400, 'Type must be income or expense')
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    throw new HttpError(400, 'Amount must be a positive number')
  }
  const code = typeof currency === 'string' ? normalizeCurrencyCode(currency) : ''
  if (!isSupportedCurrency(code)) throw new HttpError(400, 'Unsupported currency code')
  if (typeof categoryId !== 'string' || !idPattern.test(categoryId)) throw new HttpError(400, 'Choose a category')
  if (!isDateOnly(date)) throw new HttpError(400, 'Date must be YYYY-MM-DD')
  if (typeof note !== 'string' || note.includes('\0')) throw new HttpError(400, 'Note must be text')
  return { type, amount, currency: code, categoryId: categoryId.toLowerCase(), date, note: note.trim() }
}

async function fetchQuote(currency: string, date: string, fetchRates: typeof fetch): Promise<Quote> {
  if (currency === 'CNY') return { cnyRate: 1, rateDate: date }
  try {
    const response = await fetchRates(`https://api.frankfurter.dev/v2/rate/${currency}/CNY?date=${date}`, {
      signal: AbortSignal.timeout(1500),
    })
    if (response.ok) {
      const quote: unknown = await response.json()
      if (quote && typeof quote === 'object') {
        const { base, quote: target, date: rateDate, rate } = quote as Record<string, unknown>
        if (base === currency && target === 'CNY' && isDateOnly(rateDate) && rateDate <= date
          && typeof rate === 'number' && Number.isFinite(rate) && rate > 0) {
          return { cnyRate: rate, rateDate }
        }
      }
    }
  } catch {
    // Keep the original transaction when the quote service is unreachable.
  }
  return { cnyRate: null, rateDate: null }
}

function amountInCents(amount: number): number {
  return Math.round((amount + amount * Number.EPSILON) * 100)
}

function summarizeMonth(entries: LedgerEntry[]): LedgerMonth {
  let incomeCents = 0
  let expenseCents = 0
  const missingCurrencies = new Set<string>()
  for (const entry of entries) {
    if (entry.cnyRate === null) {
      missingCurrencies.add(entry.currency)
      continue
    }
    const cents = amountInCents(entry.amount * entry.cnyRate)
    if (entry.type === 'income') incomeCents += cents
    else expenseCents += cents
  }
  return { entries, incomeCny: incomeCents / 100, expenseCny: expenseCents / 100, missingCurrencies: [...missingCurrencies].sort() }
}

export function registerLedgerRoutes(router: ApiRouter, store: Store, fetchRates: typeof fetch = fetch) {
  async function prepareEntry(body: unknown, previous?: LedgerEntry): Promise<LedgerEntry> {
    const input = readEntry(body)
    const category = await store.getLedgerCategory(input.categoryId)
    if (!category) throw new HttpError(400, 'Category not found')
    if (category.archived && input.categoryId !== previous?.categoryId) {
      throw new HttpError(400, 'Choose an active category')
    }
    const quote = previous && previous.cnyRate !== null
      && previous.currency === input.currency && previous.date === input.date
      ? { cnyRate: previous.cnyRate, rateDate: previous.rateDate }
      : await fetchQuote(input.currency, input.date, fetchRates)
    if (quote.cnyRate !== null && !Number.isSafeInteger(amountInCents(input.amount * quote.cnyRate))) {
      throw new HttpError(400, 'Converted amount exceeds ledger precision')
    }
    return {
      ...input,
      ...quote,
      id: previous?.id ?? crypto.randomUUID(),
      createdAt: previous?.createdAt ?? new Date().toISOString(),
    }
  }

  router.get('/months/:month', async (request, response) => {
    const { month } = request.params
    if (!isDateOnly(`${month}-01`)) throw new HttpError(400, 'Month must be YYYY-MM')
    response.json(summarizeMonth(await store.listLedgerEntries(month)))
  })

  router.post('/entries', async (request, response) => {
    response.status(201).json(await store.createLedgerEntry(await prepareEntry(request.body)))
  })

  router.put('/entries/:id', async (request, response) => {
    const id = ledgerId(request.params.id)
    const previous = await store.getLedgerEntry(id)
    if (!previous) throw new HttpError(404, 'Ledger entry not found')
    const updated = await store.updateLedgerEntry(id, await prepareEntry(request.body, previous))
    if (!updated) throw new HttpError(404, 'Ledger entry not found')
    response.json(updated)
  })

  router.delete('/entries/:id', async (request, response) => {
    if (!await store.deleteLedgerEntry(ledgerId(request.params.id))) throw new HttpError(404, 'Ledger entry not found')
    response.status(204).end()
  })

  router.get('/categories', async (_request, response) => {
    response.json(await store.listLedgerCategories())
  })

  router.post('/categories', async (request, response) => {
    const name = readCategoryName(readFields(request.body).name)
    const category = { id: crypto.randomUUID(), name, archived: false }
    response.status(201).json(await store.createLedgerCategory(category))
  })

  router.patch('/categories/:id', async (request, response) => {
    const { name, archived } = readFields(request.body)
    const changes: Partial<Pick<LedgerCategory, 'name' | 'archived'>> = {}
    if (name !== undefined) changes.name = readCategoryName(name)
    if (archived !== undefined) {
      if (typeof archived !== 'boolean') throw new HttpError(400, 'Archived must be a boolean')
      changes.archived = archived
    }
    if (!Object.keys(changes).length) throw new HttpError(400, 'Provide a category name or archived status')
    const category = await store.updateLedgerCategory(ledgerId(request.params.id), changes)
    if (!category) throw new HttpError(404, 'Ledger category not found')
    response.json(category)
  })

  router.get('/latest-expense', async (_request, response) => {
    response.json({ entry: await store.getLatestLedgerExpense() ?? null })
  })
}
