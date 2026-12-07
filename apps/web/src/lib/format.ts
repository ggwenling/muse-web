const currencySymbols: Record<string, string> = {
  CNY: '¥',
  USD: '$',
  JPY: '¥',
  HKD: 'HK$',
  EUR: '€',
  GBP: '£',
}

/** Format an amount with its currency symbol, e.g. ¥30, $9.99. */
export function formatMoney(amount: number, currency: string): string {
  const symbol = currencySymbols[currency.toUpperCase()] ?? `${currency.toUpperCase()} `
  return `${symbol}${amount.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

const ledgerAmount = new Intl.NumberFormat('zh-CN', { maximumSignificantDigits: 21 })

export function formatLedgerAmount(amount: number, currency: string): string {
  return `${currency} ${ledgerAmount.format(amount)}`
}

const hkDateParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Hong_Kong',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const DAY_MS = 86_400_000
const MIN_DATE_MS = Date.parse('0001-01-01T00:00:00Z')
const MAX_DATE_MS = Date.parse('9999-12-31T00:00:00Z')

/** Current YYYY-MM-DD calendar date in Asia/Hong_Kong (matching backend). */
export function todayInHongKong(now: Date = new Date()): string {
  const parts = hkDateParts.formatToParts(now)
  const year = parts.find(part => part.type === 'year')?.value
  const month = parts.find(part => part.type === 'month')?.value
  const day = parts.find(part => part.type === 'day')?.value
  if (year && month && day) return `${year.padStart(4, '0')}-${month}-${day}`
  return hkDateParts.format(now)
}

/** Shift a YYYY-MM-DD calendar date by a whole number of UTC days; returns '' if invalid or out of 0001-01-01..9999-12-31. */
export function shiftDateDays(date: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(days)) return ''
  const baseMs = Date.parse(`${date}T00:00:00Z`)
  if (!Number.isFinite(baseMs) || baseMs < MIN_DATE_MS || baseMs > MAX_DATE_MS) return ''
  if (new Date(baseMs).toISOString().slice(0, 10) !== date) return ''
  const shiftedMs = baseMs + days * DAY_MS
  if (!Number.isFinite(shiftedMs) || shiftedMs < MIN_DATE_MS || shiftedMs > MAX_DATE_MS) return ''
  return new Date(shiftedMs).toISOString().slice(0, 10)
}

/** Format a YYYY-MM-DD date as M月D日, e.g. 12月18日. */
export function formatDateShort(date: string): string {
  const parts = date.split('-')
  if (parts.length < 3) return date
  return `${Number(parts[1])}月${Number(parts[2])}日`
}

/** Days from today (Asia/Hong_Kong, matching backend) until the given YYYY-MM-DD date. Negative when past. */
export function daysUntil(date: string): number {
  const todayStr = todayInHongKong()
  const todayMs = Date.parse(`${todayStr}T00:00:00Z`)
  const targetMs = Date.parse(`${date}T00:00:00Z`)
  if (!Number.isFinite(todayMs) || !Number.isFinite(targetMs)) return 0
  return Math.round((targetMs - todayMs) / DAY_MS)
}

/** Human label for a renewal date: 今天 / 明天 / N天后 / 已过期N天. */
export function renewalLabel(date: string): string {
  const days = daysUntil(date)
  if (days === 0) return '今天续费'
  if (days === 1) return '明天续费'
  if (days > 1) return `${days}天后续费`
  return `已过期${-days}天`
}
