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

/** Format a YYYY-MM-DD date as M月D日, e.g. 12月18日. */
export function formatDateShort(date: string): string {
  const [, month, day] = date.split('-')
  return `${Number(month)}月${Number(day)}日`
}

/** Days from today (local) until the given YYYY-MM-DD date. Negative when past. */
export function daysUntil(date: string): number {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const [y, m, d] = date.split('-').map(Number)
  const target = new Date(y, m - 1, d)
  return Math.round((target.getTime() - today.getTime()) / 86_400_000)
}

/** Human label for a renewal date: 今天 / 明天 / N天后 / 已过期N天. */
export function renewalLabel(date: string): string {
  const days = daysUntil(date)
  if (days === 0) return '今天续费'
  if (days === 1) return '明天续费'
  if (days > 1) return `${days}天后续费`
  return `已过期${-days}天`
}
