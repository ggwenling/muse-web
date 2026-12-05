import { useState, type FormEvent } from 'react'
import { motion } from 'motion/react'
import type { Subscription, SubscriptionCategory } from '@muse/shared'
import { motionTokens } from '@/components/arc/lib/motion-tokens'
import type { SubscriptionInput } from '@/lib/api'

const categories: SubscriptionCategory[] = ['AI', '视频', '音乐', '云盘', '工具', '其他']
const currencies = ['CNY', 'USD', 'JPY', 'HKD', 'EUR', 'GBP']

export interface SubscriptionFormValues extends SubscriptionInput {}

interface SubscriptionFormProps {
  initial?: Subscription
  heading: string
  submitLabel: string
  onSubmit: (values: SubscriptionInput) => Promise<void>
  onCancel: () => void
}

const inputClass =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none'
const labelClass = 'mb-1.5 block text-sm font-medium text-slate-700'

export function SubscriptionForm({ initial, heading, submitLabel, onSubmit, onCancel }: SubscriptionFormProps) {
  const [name, setName] = useState(initial?.name ?? '')
  const [price, setPrice] = useState(initial ? String(initial.price) : '')
  const [currency, setCurrency] = useState(initial?.currency ?? 'CNY')
  const [cycle, setCycle] = useState<'月' | '年'>(initial?.cycle ?? '月')
  const [renewalDate, setRenewalDate] = useState(initial?.renewalDate ?? '')
  const [category, setCategory] = useState<SubscriptionCategory>(initial?.category ?? '其他')
  const [source, setSource] = useState(initial?.source ?? '')
  const [status, setStatus] = useState<'active' | 'cancelled'>(initial?.status ?? 'active')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')

  function validate(): boolean {
    const next: Record<string, string> = {}
    if (!name.trim()) next.name = '请填写订阅名称'
    const amount = Number(price)
    if (price.trim() === '' || !Number.isFinite(amount) || amount < 0) {
      next.price = '请填写不小于 0 的金额'
    }
    if (!currency.trim()) next.currency = '请选择币种'
    if (!/^\d{4}-\d{2}-\d{2}$/.test(renewalDate)) next.renewalDate = '请选择续费日期'
    if (!source.trim()) next.source = '请填写来源，例如 Google Play'
    setErrors(next)
    return Object.keys(next).length === 0
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSubmitError('')
    if (!validate()) return
    setSubmitting(true)
    try {
      await onSubmit({
        name: name.trim(),
        price: Number(price),
        currency: currency.trim().toUpperCase(),
        cycle,
        renewalDate,
        category,
        source: source.trim(),
        status,
      })
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : '保存失败，请重试')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <motion.section
      aria-label={heading}
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: motionTokens.duration.standard, ease: [...motionTokens.ease.enter] }}
      className="rounded-2xl border border-slate-200 bg-white p-5"
    >
      <h2 className="mb-4 text-lg font-semibold text-slate-900">{heading}</h2>
      <form onSubmit={handleSubmit} noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="sub-name" className={labelClass}>
              名称
            </label>
            <input
              id="sub-name"
              value={name}
              onChange={event => setName(event.target.value)}
              placeholder="例如 ChatGPT Plus"
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? 'sub-name-error' : undefined}
              className={inputClass}
            />
            {errors.name ? (
              <p id="sub-name-error" className="mt-1.5 text-sm text-red-700">
                {errors.name}
              </p>
            ) : null}
          </div>
          <div>
            <label htmlFor="sub-price" className={labelClass}>
              金额
            </label>
            <input
              id="sub-price"
              inputMode="decimal"
              value={price}
              onChange={event => setPrice(event.target.value)}
              placeholder="例如 30"
              aria-invalid={Boolean(errors.price)}
              aria-describedby={errors.price ? 'sub-price-error' : undefined}
              className={inputClass}
            />
            {errors.price ? (
              <p id="sub-price-error" className="mt-1.5 text-sm text-red-700">
                {errors.price}
              </p>
            ) : null}
          </div>
          <div>
            <label htmlFor="sub-currency" className={labelClass}>
              币种
            </label>
            <select
              id="sub-currency"
              value={currency}
              onChange={event => setCurrency(event.target.value)}
              className={inputClass}
            >
              {currencies.map(code => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>
          <div>
            <span className={labelClass} id="sub-cycle-label">
              周期
            </span>
            <div
              role="group"
              aria-labelledby="sub-cycle-label"
              className="flex gap-2"
            >
              {(['月', '年'] as const).map(value => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={cycle === value}
                  onClick={() => setCycle(value)}
                  className={`min-h-11 flex-1 rounded-lg border px-3 py-2.5 text-base ${
                    cycle === value
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  按{value}付费
                </button>
              ))}
            </div>
          </div>
          <div>
            <label htmlFor="sub-renewal" className={labelClass}>
              续费日期
            </label>
            <input
              id="sub-renewal"
              type="date"
              value={renewalDate}
              onChange={event => setRenewalDate(event.target.value)}
              aria-invalid={Boolean(errors.renewalDate)}
              aria-describedby={errors.renewalDate ? 'sub-renewal-error' : undefined}
              className={inputClass}
            />
            {errors.renewalDate ? (
              <p id="sub-renewal-error" className="mt-1.5 text-sm text-red-700">
                {errors.renewalDate}
              </p>
            ) : null}
          </div>
          <div>
            <label htmlFor="sub-category" className={labelClass}>
              分类
            </label>
            <select
              id="sub-category"
              value={category}
              onChange={event => setCategory(event.target.value as SubscriptionCategory)}
              className={inputClass}
            >
              {categories.map(value => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="sub-source" className={labelClass}>
              来源
            </label>
            <input
              id="sub-source"
              value={source}
              onChange={event => setSource(event.target.value)}
              placeholder="例如 Google Play、官网"
              aria-invalid={Boolean(errors.source)}
              aria-describedby={errors.source ? 'sub-source-error' : undefined}
              className={inputClass}
            />
            {errors.source ? (
              <p id="sub-source-error" className="mt-1.5 text-sm text-red-700">
                {errors.source}
              </p>
            ) : null}
          </div>
          <div>
            <label htmlFor="sub-status" className={labelClass}>
              状态
            </label>
            <select
              id="sub-status"
              value={status}
              onChange={event => setStatus(event.target.value as 'active' | 'cancelled')}
              className={inputClass}
            >
              <option value="active">使用中</option>
              <option value="cancelled">已取消</option>
            </select>
          </div>
        </div>
        {submitError ? (
          <p role="alert" className="mt-4 text-sm text-red-700">
            {submitError}
          </p>
        ) : null}
        <div className="mt-5 flex gap-2">
          <button
            type="submit"
            disabled={submitting}
            className="min-h-11 flex-1 rounded-lg bg-slate-900 px-4 py-2.5 text-base font-medium text-white disabled:opacity-50"
          >
            {submitting ? '保存中…' : submitLabel}
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-base text-slate-700 disabled:opacity-50"
          >
            取消
          </button>
        </div>
      </form>
    </motion.section>
  )
}
