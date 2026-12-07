import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { GmailSuggestion, Subscription } from '@muse/shared'
import { ModuleEmpty, ModulePage } from '@/components/ModulePage'
import { DeleteAction } from '@/components/DeleteAction'
import { GmailDiscovery } from '@/components/GmailDiscovery'
import { LayersIcon, PlusIcon } from '@/components/icons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SubscriptionForm } from '@/components/SubscriptionForm'
import {
  ApiError,
  createSubscription,
  deleteSubscription,
  getMonthlyTotal,
  isAbortError,
  listSubscriptions,
  updateSubscription,
  type MonthlyTotal,
  type SubscriptionInput,
} from '@/lib/api'
import { daysUntil, formatDateShort, formatMoney, renewalLabel } from '@/lib/format'
import { dismissGmailSuggestion } from '@/lib/gmail-api'
import {
  EASE_EXIT,
  EASE_OUT_EXPO,
  itemStaggerDelay,
  RollingDigits,
  SPRING_LAYOUT,
  useCarbonSheen,
  useSafeReducedMotion,
} from '@/lib/motion'

type FormMode = { kind: 'create'; suggestion?: GmailSuggestion } | { kind: 'edit'; subscription: Subscription } | null

function sortSubscriptions(left: Subscription, right: Subscription): number {
  if (left.status !== right.status) return left.status === 'active' ? -1 : 1
  return left.renewalDate.localeCompare(right.renewalDate)
}

export function SubscriptionsPage({ initialCreate = false }: { initialCreate?: boolean }) {
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([])
  const [total, setTotal] = useState<MonthlyTotal | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState<FormMode>(initialCreate ? { kind: 'create' } : null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [acceptedSuggestions, setAcceptedSuggestions] = useState<string[]>([])
  const [justChangedId, setJustChangedId] = useState<string | null>(null)

  const opener = useRef<HTMLButtonElement | null>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(false)
  const totalRequest = useRef(0)
  const loadRequest = useRef(0)
  const controllerRef = useRef<AbortController | null>(null)
  const [totalError, setTotalError] = useState(false)
  const reduced = useSafeReducedMotion()
  const { ref: statementRef, sheenProps: statementSheen } = useCarbonSheen<HTMLElement>()

  function openForm(mode: NonNullable<FormMode>, from: HTMLButtonElement) {
    opener.current = from
    setConfirmDeleteId(null)
    setNotice('')
    setForm(mode)
  }

  function closeForm() {
    restoreFocus.current = true
    setForm(null)
  }

  useEffect(() => {
    if (!justChangedId) return
    const timer = window.setTimeout(() => setJustChangedId(null), 950)
    return () => window.clearTimeout(timer)
  }, [justChangedId])

  useLayoutEffect(() => {
    if (form || !restoreFocus.current) return
    restoreFocus.current = false
    const target = opener.current
    const trigger = target?.isConnected ? target : addButton.current
    trigger?.focus()
  }, [form])

  const load = useCallback(async () => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    const currentRequest = ++loadRequest.current
    setLoading(true)
    setError('')
    try {
      const [items, monthly] = await Promise.all([
        listSubscriptions(controller.signal),
        getMonthlyTotal(controller.signal),
      ])
      if (currentRequest !== loadRequest.current || controller.signal.aborted) return
      setSubscriptions(items.toSorted(sortSubscriptions))
      setTotal(monthly)
    } catch (error) {
      if (currentRequest !== loadRequest.current || isAbortError(error)) return
      setError(error instanceof ApiError ? error.message : '加载失败，请重试')
    } finally {
      if (currentRequest === loadRequest.current && !controller.signal.aborted) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    void load()
    return () => {
      controllerRef.current?.abort()
    }
  }, [load])

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (loading || error || form || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.isComposing || document.querySelector('dialog[open]')) return
      if (event.key !== 'n' && event.key !== 'N') return
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return
      event.preventDefault()
      opener.current = addButton.current
      setConfirmDeleteId(null)
      setNotice('')
      setForm({ kind: 'create' })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [loading, error, form])

  async function handleCreate(values: SubscriptionInput) {
    const created = await createSubscription(values)
    const message = `已添加 ${created.name}`
    setSubscriptions(previous => [...previous, created].toSorted(sortSubscriptions))
    setJustChangedId(created.id)
    closeForm()
    setNotice(message)
    if (form?.kind === 'create' && form.suggestion) {
      const { id } = form.suggestion
      setAcceptedSuggestions(ids => [...ids, id])
      void dismissGmailSuggestion(id).catch(() => {
        setNotice(current => current === message ? `${message}。Gmail 建议暂未标记为已处理` : current)
      })
    }
    void refreshTotal()
  }

  async function handleUpdate(values: SubscriptionInput) {
    if (form?.kind !== 'edit') return
    const updated = await updateSubscription(form.subscription.id, values)
    setSubscriptions(previous =>
      previous.map(item => (item.id === updated.id ? updated : item)).toSorted(sortSubscriptions),
    )
    setJustChangedId(updated.id)
    closeForm()
    setNotice(`已保存 ${updated.name}`)
    void refreshTotal()
  }

  async function refreshTotal() {
    const request = ++totalRequest.current
    try {
      const monthly = await getMonthlyTotal()
      if (request === totalRequest.current) {
        setTotal(monthly)
        setTotalError(false)
      }
    } catch {
      if (request === totalRequest.current) setTotalError(true)
    }
  }

  async function handleDelete(id: string, name: string) {
    await deleteSubscription(id)
    setSubscriptions(previous => previous.filter(item => item.id !== id))
    setConfirmDeleteId(current => current === id ? null : current)
    setNotice(`已删除 ${name}`)
    void refreshTotal()
  }

  const active = subscriptions.filter(item => item.status === 'active').length
  const amount = total ? formatMoney(total.totalCNY, 'CNY') : ''
  const decimalPoint = amount.lastIndexOf('.')
  const suggestion = form?.kind === 'create' ? form.suggestion : undefined

  return (
    <ModulePage kind="subscriptions" title="订阅" loading={loading} error={error} notice={notice} onNoticeDismiss={() => setNotice('')} onRetry={() => void load()}
      summary={`共 ${subscriptions.length} 项订阅，${active} 项使用中`}
      action={<Button ref={addButton} type="button" hidden={Boolean(form)} className={form ? 'hidden' : 'module-add'}
        onClick={event => openForm({ kind: 'create' }, event.currentTarget)}><PlusIcon />添加订阅</Button>}>
      <div className={`module-layout ${form ? 'is-editing' : ''}`}>
        <div className="module-records">
          {form && (
            <SubscriptionForm key={form.kind === 'edit' ? form.subscription.id : suggestion?.id ?? 'create'}
              initial={form.kind === 'edit' ? form.subscription : suggestion && { ...suggestion, status: 'active', source: 'Gmail' }}
              heading={form.kind === 'edit' ? `编辑 ${form.subscription.name}` : suggestion ? '核对 Gmail 建议' : '添加订阅'}
              submitLabel={form.kind === 'edit' ? '保存修改' : suggestion ? '确认添加' : '添加订阅'}
              onSubmit={form.kind === 'edit' ? handleUpdate : handleCreate} onCancel={closeForm} />
          )}
          <section hidden={Boolean(form)} aria-labelledby="subscriptions-list-heading">
            <h2 id="subscriptions-list-heading" className="records-heading" tabIndex={-1}>订阅清单</h2>
            {subscriptions.length ? (
              <ul className="record-list">
                <AnimatePresence initial={false}>
                  {subscriptions.map((item, index) => {
                    const justChanged = justChangedId === item.id
                    return (
                      <motion.li
                        key={item.id}
                        layout={reduced ? false : 'position'}
                        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reduced ? { opacity: 0, transition: { duration: 0.12 } } : { opacity: 0, x: -12, transition: { duration: 0.17, ease: EASE_EXIT } }}
                        transition={{
                          opacity: { duration: 0.22, ease: EASE_OUT_EXPO, delay: justChanged ? 0 : itemStaggerDelay(index) },
                          y: { duration: 0.26, ease: EASE_OUT_EXPO, delay: justChanged ? 0 : itemStaggerDelay(index) },
                          layout: SPRING_LAYOUT,
                        }}
                        className={`module-row subscription-row ${justChanged ? 'is-just-created' : ''} ${confirmDeleteId === item.id ? 'is-confirming-delete' : ''}`}
                      >
                        <div className="record-body">
                          <p className="record-title">{item.name}</p>
                          <div className="record-meta"><Badge variant="outline">{item.category}</Badge><span>{item.source}</span></div>
                        </div>
                        <div className="sub-price">
                          <strong>{formatMoney(item.price, item.currency)}</strong><span> / {item.cycle}</span>
                        </div>
                        <div className="sub-renewal">
                          <time dateTime={item.renewalDate}>{formatDateShort(item.renewalDate)}</time>
                          {item.status === 'cancelled' ? <span>已取消</span> : (
                            <span className={daysUntil(item.renewalDate) < 0 ? 'text-destructive' : ''}>{renewalLabel(item.renewalDate)}</span>
                          )}
                        </div>
                        <div className="record-actions">
                          <Button variant="ghost" type="button" className="row-action"
                            aria-label={`编辑订阅「${item.name}」`}
                            onClick={event => openForm({ kind: 'edit', subscription: item }, event.currentTarget)}>编辑</Button>
                          <DeleteAction label={`删除订阅「${item.name}」`} confirming={confirmDeleteId === item.id} onConfirming={value => setConfirmDeleteId(value ? item.id : null)}
                            onDelete={() => handleDelete(item.id, item.name)} />
                        </div>
                      </motion.li>
                    )
                  })}
                </AnimatePresence>
              </ul>
            ) : (
              <ModuleEmpty icon={<LayersIcon />} title="暂无订阅" action="添加第一笔订阅"
                onAction={event => openForm({ kind: 'create' }, event.currentTarget)} />
            )}
          </section>
          <GmailDiscovery hidden={Boolean(form)} accepted={acceptedSuggestions}
            onReview={(item, button) => openForm({ kind: 'create', suggestion: item }, button)} />
        </div>
        <aside
          ref={statementRef}
          {...statementSheen}
          className="module-tools entry-panel statement carbon-surface"
          aria-labelledby="statement-heading"
        >
          <h2 id="statement-heading" className="panel-heading">月度账单</h2>
          {totalError ? (
            <div role="alert"><p>月度账单更新失败</p><Button className="mt-3 min-h-11" variant="outline" onClick={() => void refreshTotal()}>重新计算</Button></div>
          ) : total && (
            <>
              <p className="statement-caption">{total.rateDate ? '每月合计' : '每月小计'} · 人民币</p>
              <p className="statement-amount">
                <span className="sr-only">{amount}</span>
                <span aria-hidden="true" className="statement-currency">{amount[0]}</span>
                <span aria-hidden="true">
                  <RollingDigits value={amount.slice(1, decimalPoint + 1)} />
                  <span className="statement-cents">
                    <RollingDigits value={amount.slice(decimalPoint + 1)} />
                  </span>
                </span>
              </p>
              <p className="statement-note">{total.rateDate ? '使用中的订阅按月折算，年付金额分摊到 12 个月。' : '汇率暂不可用，小计仅含可折算的金额。'}</p>
            </>
          )}
        </aside>
      </div>
    </ModulePage>
  )
}
