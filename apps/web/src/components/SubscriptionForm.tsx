import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { LayoutGroup, motion } from 'motion/react'
import type { SubscriptionCategory } from '@muse/shared'
import { Button } from '@/components/ui/button'
import { DateInput } from '@/components/DateInput'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { SubscriptionInput } from '@/lib/api'
import { EASE_OUT_EXPO, SPRING_PILL, useSafeReducedMotion } from '@/lib/motion'

const categories: SubscriptionCategory[] = ['AI', '视频', '音乐', '云盘', '工具', '其他']
const currencies = ['CNY', 'USD', 'JPY', 'HKD', 'EUR', 'GBP']

export interface SubscriptionFormValues extends SubscriptionInput {}

interface SubscriptionFormProps {
  initial?: SubscriptionInput
  heading: string
  submitLabel: string
  onSubmit: (values: SubscriptionInput) => Promise<void>
  onCancel: () => void
}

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
  const [errorPulse, setErrorPulse] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const reduced = useSafeReducedMotion()
  const currencyOptions = initial && !currencies.includes(initial.currency) ? [...currencies, initial.currency] : currencies

  const formRef = useRef<HTMLFormElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)

  const dirty =
    name !== (initial?.name ?? '') ||
    price !== (initial ? String(initial.price) : '') ||
    currency !== (initial?.currency ?? 'CNY') ||
    cycle !== (initial?.cycle ?? '月') ||
    renewalDate !== (initial?.renewalDate ?? '') ||
    category !== (initial?.category ?? '其他') ||
    source !== (initial?.source ?? '') ||
    status !== (initial?.status ?? 'active')

  function clearFieldError(field: string) {
    if (!errors[field]) return
    setErrors(prev => {
      const next = { ...prev }
      delete next[field]
      return next
    })
  }

  useLayoutEffect(() => {
    const target = window.matchMedia?.('(pointer: coarse)').matches ? headingRef.current : nameRef.current
    target?.focus()
  }, [])

  useEffect(() => {
    if (!dirty || submitting) return
    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty, submitting])

  useEffect(() => {
    if (errorPulse > 0) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
    }
  }, [errorPulse])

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
    if (Object.keys(next).length > 0) setErrorPulse(n => n + 1)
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
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10, filter: 'blur(3px)' }}
      animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
      onKeyDown={(event: KeyboardEvent<HTMLElement>) => {
        if (
          event.key !== 'Escape' ||
          submitting ||
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          event.keyCode === 229
        ) {
          return
        }
        event.preventDefault()
        onCancel()
      }}
    >
      <Card className="sub-editor">
        <h2 className="panel-heading" ref={headingRef} tabIndex={-1}>{heading}</h2>
        <form ref={formRef} onSubmit={handleSubmit} noValidate>
          <div className="subscription-fields">
            <div>
              <Label htmlFor="sub-name" className="mb-1.5 block">
                名称
              </Label>
              <Input
                id="sub-name"
                name="subscriptionName"
                autoComplete="off"
                ref={nameRef}
                value={name}
                onChange={event => {
                  setName(event.target.value)
                  clearFieldError('name')
                }}
                placeholder="例如 ChatGPT Plus…"
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? 'sub-name-error' : undefined}
                className="min-h-11 text-base"
              />
              {errors.name ? (
                <p key={`name-${errorPulse}`} id="sub-name-error" className="field-error-shake mt-1.5 text-sm text-destructive">
                  {errors.name}
                </p>
              ) : null}
            </div>
            <div>
              <Label htmlFor="sub-category" className="mb-1.5 block">
                分类
              </Label>
              <Select value={category} onValueChange={(value: string) => setCategory(value as SubscriptionCategory)}>
                <SelectTrigger id="sub-category" className="min-h-11 text-base">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="subscription-options">
                  {categories.map(value => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="sub-price" className="mb-1.5 block">
                金额
              </Label>
              <Input
                id="sub-price"
                name="subscriptionPrice"
                autoComplete="off"
                inputMode="decimal"
                value={price}
                onChange={event => {
                  setPrice(event.target.value)
                  clearFieldError('price')
                }}
                placeholder="例如 30…"
                aria-invalid={Boolean(errors.price)}
                aria-describedby={errors.price ? 'sub-price-error' : undefined}
                className="min-h-11 text-base"
              />
              {errors.price ? (
                <p key={`price-${errorPulse}`} id="sub-price-error" className="field-error-shake mt-1.5 text-sm text-destructive">
                  {errors.price}
                </p>
              ) : null}
            </div>
            <div>
              <Label htmlFor="sub-currency" className="mb-1.5 block">
                币种
              </Label>
              <Select value={currency} onValueChange={setCurrency}>
                <SelectTrigger id="sub-currency" className="min-h-11 text-base">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="subscription-options">
                  {currencyOptions.map(code => (
                    <SelectItem key={code} value={code}>
                      {code}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <span className="mb-1.5 block text-sm font-medium text-secondary-foreground" id="sub-cycle-label">
                周期
              </span>
              <LayoutGroup id="sub-cycle">
                <div role="group" aria-labelledby="sub-cycle-label" className="choice-group">
                  {(['月', '年'] as const).map(value => {
                    const selected = cycle === value
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setCycle(value)}
                        className="min-h-11 min-w-0 flex-1 px-1.5"
                      >
                        {selected && (
                          <motion.span
                            layoutId="sub-cycle-thumb"
                            className="choice-thumb"
                            aria-hidden="true"
                            transition={SPRING_PILL}
                          />
                        )}
                        <span className="choice-label">按{value}付费</span>
                      </button>
                    )
                  })}
                </div>
              </LayoutGroup>
            </div>
            <div>
              <Label htmlFor="sub-renewal" className="mb-1.5 block">
                续费日期
              </Label>
              <DateInput
                id="sub-renewal"
                name="subscriptionRenewalDate"
                value={renewalDate}
                onChange={event => {
                  setRenewalDate(event.target.value)
                  clearFieldError('renewalDate')
                }}
                aria-invalid={Boolean(errors.renewalDate)}
                aria-describedby={errors.renewalDate ? 'sub-renewal-error' : undefined}
              />
              {errors.renewalDate ? (
                <p key={`renewal-${errorPulse}`} id="sub-renewal-error" className="field-error-shake mt-1.5 text-sm text-destructive">
                  {errors.renewalDate}
                </p>
              ) : null}
            </div>
            <div>
              <Label htmlFor="sub-source" className="mb-1.5 block">
                来源
              </Label>
              <Input
                id="sub-source"
                name="subscriptionSource"
                autoComplete="off"
                value={source}
                onChange={event => {
                  setSource(event.target.value)
                  clearFieldError('source')
                }}
                placeholder="例如 Google Play、官网…"
                aria-invalid={Boolean(errors.source)}
                aria-describedby={errors.source ? 'sub-source-error' : undefined}
                className="min-h-11 text-base"
              />
              {errors.source ? (
                <p key={`source-${errorPulse}`} id="sub-source-error" className="field-error-shake mt-1.5 text-sm text-destructive">
                  {errors.source}
                </p>
              ) : null}
            </div>
            <div>
              <Label htmlFor="sub-status" className="mb-1.5 block">
                状态
              </Label>
              <Select value={status} onValueChange={(value: string) => setStatus(value as 'active' | 'cancelled')}>
                <SelectTrigger id="sub-status" className="min-h-11 text-base">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="subscription-options">
                  <SelectItem value="active">使用中</SelectItem>
                  <SelectItem value="cancelled">已取消</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          {submitError ? (
            <p role="alert" className="field-error-shake mt-4 text-sm text-destructive">
              {submitError}
            </p>
          ) : null}
          <div className="mt-5 flex gap-2">
            <Button type="submit" disabled={submitting} className="min-h-11 min-w-0 flex-1 text-base">
              {submitting ? '保存中…' : submitLabel}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={onCancel}
              disabled={submitting}
              className="min-h-11 text-base"
            >
              取消
            </Button>
          </div>
        </form>
      </Card>
    </motion.section>
  )
}
