const hongKongCalendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Hong_Kong',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

export function todayInHongKong(now: Date): string {
  const parts = Object.fromEntries(hongKongCalendar.formatToParts(now).map(({ type, value }) => [type, value]))
  return `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`
}

export function isDateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) {
    return false
  }
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function addDays(date: string, days: number): string {
  const calendar = new Date(`${date}T00:00:00.000Z`)
  calendar.setUTCDate(calendar.getUTCDate() + days)
  const result = calendar.toISOString().split('T')[0]
  if (!isDateOnly(result)) throw new RangeError('Calendar date is out of range')
  return result
}
