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

/** Format a YYYY-MM-DD date as M月D日, e.g. 12月18日. */
export function formatDateShort(date: string): string {
  const parts = date.split('-')
  if (parts.length < 3) return date
  return `${Number(parts[1])}月${Number(parts[2])}日`
}

/** Days from today (Asia/Hong_Kong, matching backend) until the given YYYY-MM-DD date. Negative when past. */
export function daysUntil(date: string): number {
  const todayStr = hkDateParts.format(new Date())
  const todayMs = Date.parse(`${todayStr}T00:00:00Z`)
  const targetMs = Date.parse(`${date}T00:00:00Z`)
  if (!Number.isFinite(todayMs) || !Number.isFinite(targetMs)) return 0
  return Math.round((targetMs - todayMs) / 86_400_000)
}

/** Human label for a renewal date: 今天 / 明天 / N天后 / 已过期N天. */
export function renewalLabel(date: string): string {
  const days = daysUntil(date)
  if (days === 0) return '今天续费'
  if (days === 1) return '明天续费'
  if (days > 1) return `${days}天后续费`
  return `已过期${-days}天`
}
