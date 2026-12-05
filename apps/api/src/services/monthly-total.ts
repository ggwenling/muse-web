import type { Subscription } from '@muse/shared'
import { normalizeCurrencyCode } from '../currencies.js'
import type { Store } from '../db.js'
import { isDateOnly, todayInHongKong } from '../dates.js'

export interface MonthlyTotal {
  totalCNY: number
  byCategory: Record<string, number>
  rateDate: string
}

type Quote = { date: string; cnyPerUnit: number }

const ratesUrl = 'https://api.frankfurter.dev/v2/rates?base=CNY'
const retryDelayMs = 60_000

function roundCents(value: number): number {
  return Math.round((value + value * Number.EPSILON) * 100) / 100
}

export function createMonthlyTotal(store: Pick<Store, 'listSubscriptions'>, now: () => Date, fetchRates: typeof fetch) {
  const quotes = new Map<string, Quote>()
  const refreshedCurrencies = new Set<string>()
  let attemptedDay = ''
  let retryAt = 0
  let pendingRefresh: Promise<void> | undefined

  async function refreshQuotes(): Promise<void> {
    try {
      const response = await fetchRates(ratesUrl, { signal: AbortSignal.timeout(1500) })
      if (!response.ok) return
      const rows: unknown = await response.json()
      if (!Array.isArray(rows)) return
      for (const row of rows as unknown[]) {
        if (!row || typeof row !== 'object') continue
        const { base, quote, rate, date } = row as Record<string, unknown>
        if (base !== 'CNY' || typeof quote !== 'string' || !isDateOnly(date)
          || typeof rate !== 'number' || rate <= 0 || !Number.isFinite(1 / rate) || !Number.isFinite(rate)) {
          continue
        }
        refreshedCurrencies.add(quote)
        const previous = quotes.get(quote)
        if (!previous || previous.date <= date) quotes.set(quote, { date, cnyPerUnit: 1 / rate })
      }
    } catch {
      // Keep the most recent usable quote for each currency when the service is unreachable.
    }
  }

  async function refreshForDay(day: string, currencies: string[]) {
    while (pendingRefresh) await pendingRefresh
    if (day < attemptedDay) return
    if (day === attemptedDay) {
      if (now().getTime() < retryAt || currencies.every(currency => refreshedCurrencies.has(currency))) return
    } else {
      refreshedCurrencies.clear()
      attemptedDay = day
    }
    pendingRefresh = refreshQuotes().finally(() => {
      retryAt = now().getTime() + retryDelayMs
      pendingRefresh = undefined
    })
    await pendingRefresh
  }

  return async (records?: Subscription[]): Promise<MonthlyTotal> => {
    const subscriptions = (records ?? await store.listSubscriptions())
      .filter(({ status }) => status === 'active')
      .map(record => ({ ...record, currency: normalizeCurrencyCode(record.currency) }))
    const day = todayInHongKong(now())
    const currencies = subscriptions.filter(({ currency, price }) => currency !== 'CNY' && price !== 0)
      .map(({ currency }) => currency)
    if (currencies.length) await refreshForDay(day, currencies)

    const byCategory: Record<string, number> = {}
    let haveMissingQuote = false
    let oldestQuoteDate: string | undefined
    let totalCNY = 0
    for (const { currency, cycle, category, price } of subscriptions) {
      const quote = currency === 'CNY' || price === 0 ? { date: day, cnyPerUnit: 1 } : quotes.get(currency)
      if (!quote) {
        haveMissingQuote = true
        continue
      }
      if (!oldestQuoteDate || quote.date < oldestQuoteDate) oldestQuoteDate = quote.date
      const amount = (cycle === '年' ? price / 12 : price) * quote.cnyPerUnit
      totalCNY += amount
      byCategory[category] = (byCategory[category] ?? 0) + amount
    }

    for (const category of Object.keys(byCategory)) byCategory[category] = roundCents(byCategory[category])
    return { totalCNY: roundCents(totalCNY), byCategory, rateDate: haveMissingQuote ? '' : oldestQuoteDate ?? day }
  }
}
