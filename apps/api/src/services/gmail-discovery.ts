import type { GmailSuggestion } from '@muse/shared'
import { isSupportedCurrency, normalizeCurrencyCode } from '../currencies.js'
import { isDateOnly } from '../dates.js'
import { HttpError } from '../http-error.js'

type Money = Pick<GmailSuggestion, 'price' | 'currency'>
type Cycle = GmailSuggestion['cycle']
type Gemini = { apiKey: string; model: string }
type GmailPart = {
  mimeType?: string
  filename?: string
  body?: { data?: string }
  parts?: GmailPart[]
  headers?: Array<{ name?: string; value?: string }>
}
type Evidence = {
  name: string
  prices: Money[]
  cycles: Cycle[]
  renewalDates: string[]
}

const gmailMessages = 'https://gmail.googleapis.com/gmail/v1/users/me/messages'
const messageLimit = 15
const messageFields = 'snippet,payload(mimeType,filename,headers(name,value),body(data),parts(mimeType,filename,body(data),parts(mimeType,filename,body(data))))'
const search = 'newer_than:90d {subject:subscription subject:renewal subject:receipt subject:invoice subject:recurring subject:订阅 subject:續訂 subject:续费 subject:續費 subject:請求書}'
const subscriptionCue = /\b(?:subscriptions?|renewal|recurring|renews|membership)\b|订阅|訂閱|续费|續費|续订|續訂|サブスクリプション/i
const rejectedNotice = /\b(?:payment failed|failed payment|payment declined|subscription (?:was |has been )?cancel(?:l)?ed|refund (?:issued|processed)|one[- ]time purchase|renewal failed)\b|已取消(?:订阅|訂閱)|(?:订阅|訂閱)已取消|付款失败|付款失敗|已退款|支払いに失敗/
const nameLabels = /(?:\b(?:service|product|subscription(?: name)?|plan(?: name)?)|(?:订阅|訂閱|服务|服務|产品|產品|方案)(?:名称|名稱)?|プラン)\s*[:：]\s*/i
const priceLabels = /(?:\b(?:next (?:renewal |billing |charge |payment )?(?:amount|price)|renewal (?:price|amount|total)|subscription (?:price|amount|total)|recurring (?:price|amount)|plan price)|(?:订阅|訂閱|续费|續費)(?:金额|金額|价格|價格)|更新料金)\s*[:：]\s*/i
const paidLabels = /(?:\b(?:amount (?:paid|charged)|total (?:paid|charged))|(?:实付|實付|已支付)(?:金额|金額)?|お支払い金額)\s*[:：]\s*/i
const renewalLabels = /(?:\b(?:next (?:renewal|billing|charge|payment)(?: date)?|renews?\s+on)\b|(?:下次|下一次)(?:续费|續費|续订|續訂|扣款|账单|帳單)(?:日期|时间|時間)?|次回(?:更新|請求)日)\s*[:：]?\s*(?:on\s+)?/i
const cycleLabels = /(?:\b(?:billing cycle|billing period|plan interval)|(?:账单|帳單|扣款|订阅|訂閱|续费|續費)周期|請求間隔)\s*[:：]\s*/i
const fieldBoundary = new RegExp(`[|;]|\\s+(?=${[nameLabels, priceLabels, paidLabels, renewalLabels, cycleLabels].map(label => label.source).join('|')})`, 'i')
const priceNumber = '[0-9]+(?:[.,][0-9]+)*'
const currencyToken = 'US\\$|HK\\$|NT\\$|A\\$|C\\$|SG\\$|JP[¥￥]|CN[¥￥]|人民币|人民幣|円|€|£|[A-Z]{3}'
const currencySymbol: Record<string, string> = { 'US$': 'USD', 'HK$': 'HKD', 'NT$': 'TWD', 'A$': 'AUD', 'C$': 'CAD', 'SG$': 'SGD',
  'JP¥': 'JPY', 'JP￥': 'JPY', 'CN¥': 'CNY', 'CN￥': 'CNY', 人民币: 'CNY', 人民幣: 'CNY', 円: 'JPY', '€': 'EUR', '£': 'GBP' }
const months = 'january february march april may june july august september october november december'.split(' ')
const entities: Record<string, string> = {
  amp: '&', apos: "'", quot: '"', nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', euro: '€', pound: '£', yen: '¥', lt: '<', gt: '>',
}

function values(text: string, label: RegExp): string[] {
  const lines = text.split('\n').map(line => line.trim()).filter(Boolean)
  return lines.flatMap((line, index) => {
    const match = label.exec(line)
    if (!match) return []
    const remainder = line.slice(match.index + match[0].length).trim() || lines[index + 1] || ''
    return [remainder.split(fieldBoundary)[0].trim()]
  })
}

function amount(text: string): number | undefined {
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(text)) text = text.replaceAll(',', '')
  else if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(text)) text = text.replaceAll('.', '').replace(',', '.')
  else if (/^\d+,\d{1,2}$/.test(text)) text = text.replace(',', '.')
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return
  const parsed = Number(text)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

function pricesIn(lines: string[]): Money[] {
  const expression = new RegExp(`(?<![A-Za-z])(${currencyToken})\\s*(?:[$¥￥]\\s*)?(${priceNumber})|(${priceNumber})\\s*(${currencyToken})(?![A-Za-z])`, 'g')
  const distinct = new Map<string, Money>()
  for (const line of lines) {
    for (const [, before, after, trailingAmount, trailingCurrency] of line.matchAll(expression)) {
      const rawCurrency = (before ?? trailingCurrency).toUpperCase()
      const currency = currencySymbol[rawCurrency] ?? normalizeCurrencyCode(rawCurrency)
      const price = amount(after ?? trailingAmount)
      if (price && isSupportedCurrency(currency)) distinct.set(`${currency}:${price}`, { price, currency })
    }
  }
  return [...distinct.values()]
}

function toDate(year: string, month: string | number, day: string): string | undefined {
  const date = `${year}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`
  return isDateOnly(date) ? date : undefined
}

function monthNumber(text: string): number {
  const value = text.toLowerCase()
  return value === 'sept' ? 9 : months.findIndex(month => month === value || month.slice(0, 3) === value) + 1
}

function renewalDate(text: string): string | undefined {
  const numeric = /^(\d{4})(?:[-/.]|年\s*)(\d{1,2})(?:[-/.]|月\s*)(\d{1,2})(?:日|\b)/.exec(text)
  if (numeric) return toDate(numeric[1], numeric[2], numeric[3])
  const monthFirst = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?[ ,]+(\d{4})\b/i.exec(text)
  if (monthFirst) return toDate(monthFirst[3], monthNumber(monthFirst[1]), monthFirst[2])
  const dayFirst = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?[ ,]+(\d{4})\b/i.exec(text)
  if (dayFirst) return toDate(dayFirst[3], monthNumber(dayFirst[2]), dayFirst[1])
}

function cyclesIn(text: string): Cycle[] {
  const cycles: Cycle[] = []
  if (/\b(?:monthly|per month|every month)\b|每月|月付|月額/i.test(text)) cycles.push('月')
  if (/\b(?:annual(?:ly)?|yearly|per year|every year)\b|每年|年付|年額/i.test(text)) cycles.push('年')
  return cycles
}

function categoryFor(name: string): GmailSuggestion['category'] {
  if (/chatgpt|openai|claude|gemini|midjourney|perplexity/i.test(name)) return 'AI'
  if (/spotify|apple music|youtube music|网易云音乐|qq音乐/i.test(name)) return '音乐'
  if (/netflix|disney|youtube premium|哔哩哔哩|爱奇艺/i.test(name)) return '视频'
  if (/icloud|dropbox|onedrive|google one|百度网盘/i.test(name)) return '云盘'
  return '其他'
}

function readEvidence(subject: string, text: string): Evidence | undefined {
  const combined = subject + '\n' + text
  if (!subscriptionCue.test(combined) || rejectedNotice.test(combined.toLowerCase())) return
  const name = values(text, nameLabels)[0]
    || /^(?:your )?(.+?)\s+(?:subscription (?:receipt|renewal|invoice)|订阅续费|訂閱續費)/i.exec(subject)?.[1]?.trim()
  if (!name || name.length > 90 || !/\p{L}/u.test(name) || !/^[\p{L}\p{N} .&()+\-_'’]+$/u.test(name)) return
  const labelledCycles = values(text, cycleLabels)
  const cycles = cyclesIn(labelledCycles.length ? labelledCycles.join('\n') : combined)
  const dates = values(combined, renewalLabels).map(renewalDate).filter((date): date is string => !!date)
  const recurringPrices = values(text, priceLabels)
  const prices = pricesIn(recurringPrices.length ? recurringPrices : values(text, paidLabels))
  const renewalDates = [...new Set(dates)]
  if (!cycles.length || !prices.length || !renewalDates.length) return
  return { name, prices, cycles, renewalDates }
}

function textFromHtml(html: string): string {
  return html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<(script|style|head|title|template|noscript)\b(?:[^<>"']|"[^"]*"|'[^']*')*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '\n')
    .replace(/\s+/g, ' ')
    .replace(/<\/t[dh]> *<t[dh]\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi, '\t')
    .replace(/<\/?(?:br|p|div|tr|li|section|h[1-6])\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi, '\n')
    .replace(/<\/?[a-z](?:[^<>"']|"[^"]*"|'[^']*')*>|<!doctype[^>]*>/gi, '')
    .replace(/<\/?[a-z][\s\S]*$/i, '')
    .replace(/[ \n]+/g, whitespace => whitespace.includes('\n') ? '\n' : ' ')
    .replace(/[ \n]?(?:[:：][ \n]?)?\t[ \n]?/g, ': ')
    .replace(/&([a-z]+|#(?:x[\da-f]{1,6}|\d{1,7}));/gi, (match, entity: string) => {
      const key = entity.toLowerCase()
      if (!key.startsWith('#')) return Object.hasOwn(entities, key) ? entities[key] : match
      const codePoint = key.startsWith('#x') ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1))
      return codePoint >= 32 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint).replace(/\s/g, ' ') : match
    })
}

function inlineText(part: GmailPart | undefined, mimeType: 'text/plain' | 'text/html'): string {
  if (!part || part.filename) return ''
  if (part.mimeType === mimeType && typeof part.body?.data === 'string') {
    const data = part.body.data.slice(0, mimeType === 'text/html' ? 65_536 : 16_384)
    if (!/^[\w-]+={0,2}$/.test(data)) return ''
    try {
      const base64 = data.replaceAll('-', '+').replaceAll('_', '/')
      const text = new TextDecoder().decode(Uint8Array.from(atob(base64), char => char.charCodeAt(0)))
      return (mimeType === 'text/html' ? textFromHtml(text) : text).slice(0, 8000).trim()
    } catch {
      return ''
    }
  }
  if (!part.mimeType?.startsWith('multipart/')) return ''
  for (const child of part.parts ?? []) {
    const text = inlineText(child, mimeType)
    if (text) return text
  }
  return ''
}

async function boundedJson<T>(response: Response): Promise<T | undefined> {
  if (!response.body) return
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let length = 0
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return JSON.parse(text + decoder.decode()) as T
    length += value.length
    if (length > 128 * 1024) {
      await reader.cancel()
      return
    }
    text += decoder.decode(value, { stream: true })
  }
}

async function gmailJson<T>(url: URL, accessToken: string, fetcher: typeof fetch, signal: AbortSignal, optional = false) {
  try {
    const response = await fetcher(url, { headers: { Authorization: `Bearer ${accessToken}` }, signal })
    if (response.status === 403) {
      const error = await boundedJson<{ error?: { errors?: Array<{ reason?: string }> } }>(response).catch(() => undefined)
      const reasons = error?.error?.errors
      if (Array.isArray(reasons) && reasons.some(issue =>
        issue?.reason === 'dailyLimitExceeded' || issue?.reason === 'rateLimitExceeded' || issue?.reason === 'userRateLimitExceeded',
      )) throw new HttpError(429, 'Gmail rate limit exceeded')
    }
    if (response.status === 401 || response.status === 403) throw new HttpError(401, 'Reconnect Gmail to continue')
    if (response.status === 429) throw new HttpError(429, 'Gmail rate limit exceeded')
    if (optional && response.status === 404) return
    if (response.ok) {
      const value = await boundedJson<T>(response)
      if (value || optional) return value
    }
  } catch (error) {
    if (error instanceof HttpError) throw error
  }
  throw new HttpError(502, 'Gmail scan is temporarily unavailable')
}

export function isValidGeminiModel(model: string): boolean {
  return model.length <= 78 && /^gemini-[a-z0-9-]+(?:\.[a-z0-9-]+)*$/.test(model)
}

async function modelFields(evidence: Evidence, gemini: Gemini, fetcher: typeof fetch) {
  if (!isValidGeminiModel(gemini.model)) return
  const { prices, cycles, renewalDates } = evidence
  try {
    const response = await fetcher(`https://aiplatform.googleapis.com/v1/publishers/google/models/${gemini.model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': gemini.apiKey },
      body: JSON.stringify({
        // Pass typed evidence only. Merchant, email, URLs, IDs and all raw lines stay on the application server.
        contents: [{ role: 'user', parts: [{ text: `Choose the subscription renewal fields supported by these facts. Return matched=false if there is any uncertainty. ${JSON.stringify({ prices, cycles, renewalDates })}` }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              matched: { type: 'BOOLEAN' }, price: { type: 'NUMBER' }, currency: { type: 'STRING' },
              cycle: { type: 'STRING', enum: ['月', '年'] }, renewalDate: { type: 'STRING' },
            },
            required: ['matched', 'price', 'currency', 'cycle', 'renewalDate'],
          },
          maxOutputTokens: 256,
        },
      }),
      signal: AbortSignal.timeout(2500),
    })
    if (!response.ok) return
    const result = await boundedJson<{ candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }>(response)
    const text = result?.candidates?.[0]?.content?.parts?.[0]?.text
    if (!text) return
    const { matched, price, currency, cycle, renewalDate } = JSON.parse(text)
    if (matched === true && prices.some(money => money.price === price && money.currency === currency)
      && cycles.includes(cycle) && renewalDates.includes(renewalDate)) {
      return { price, currency, cycle, renewalDate, confidence: 'gemini' as const }
    }
  } catch {
    // Optional model failure leaves deterministic rules available.
  }
}

async function suggestionId(name: string, cycle: Cycle, currency: string): Promise<string> {
  const merchant = name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  const bytes = new TextEncoder().encode(`${merchant}:${cycle}:${currency}`)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function discoverGmailSubscriptions(
  accessToken: string, options: { fetcher?: typeof fetch; gemini?: Gemini },
): Promise<GmailSuggestion[]> {
  const fetcher = options.fetcher ?? fetch
  const signal = AbortSignal.timeout(10_000)
  const url = new URL(gmailMessages)
  url.search = new URLSearchParams({ q: search, maxResults: String(messageLimit), fields: 'messages(id)' }).toString()
  const result = await gmailJson<{ messages?: Array<{ id?: string }> }>(url, accessToken, fetcher, signal)
  const ids = [...new Set(result?.messages?.map(message => message.id).filter(id => !!id && /^[\w-]{1,64}$/.test(id)) ?? [])]
    .slice(0, messageLimit)
  const evidence = await Promise.all(ids.map(async id => {
    const message = new URL(`${gmailMessages}/${id}`)
    message.search = new URLSearchParams({ format: 'full', fields: messageFields }).toString()
    const data = await gmailJson<{ payload?: GmailPart; snippet?: string }>(message, accessToken, fetcher, signal, true)
    if (!data) return
    const subject = data.payload?.headers?.find(header => header.name?.toLowerCase() === 'subject')?.value?.slice(0, 200) ?? ''
    const text = inlineText(data.payload, 'text/plain') || inlineText(data.payload, 'text/html') || data.snippet?.slice(0, 500) || ''
    return readEvidence(subject, text)
  }))
  const suggestions = new Map<string, GmailSuggestion>()
  let modelCalls = 0
  for (const item of evidence) {
    if (!item) continue
    const { name, prices, cycles, renewalDates } = item
    const rule = prices.length === 1 && cycles.length === 1 && renewalDates.length === 1
      ? { ...prices[0], cycle: cycles[0], renewalDate: renewalDates[0], confidence: 'rule' as const }
      : undefined
    const fields = options.gemini && modelCalls++ < 3
      ? await modelFields(item, options.gemini, fetcher) ?? rule
      : rule
    if (!fields) continue
    const id = await suggestionId(name, fields.cycle, fields.currency)
    if (!suggestions.has(id)) suggestions.set(id, { id, name, ...fields, category: categoryFor(name) })
  }
  return [...suggestions.values()]
}
