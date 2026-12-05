import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Subscription } from '@muse/shared'
import { ModulePage } from '@/components/ModulePage'
import { DeleteAction } from '@/components/DeleteAction'
import { LayersIcon } from '@/components/icons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SubscriptionForm } from '@/components/SubscriptionForm'
import {
  ApiError,
  createSubscription,
  deleteSubscription,
  getMonthlyTotal,
  listSubscriptions,
  updateSubscription,
  type MonthlyTotal,
  type SubscriptionInput,
} from '@/lib/api'
import { daysUntil, formatDateShort, formatMoney, renewalLabel } from '@/lib/format'

type FormMode = { kind: 'create' } | { kind: 'edit'; subscription: Subscription } | null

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

  const opener = useRef<HTMLButtonElement | null>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(false)
  const totalRequest = useRef(0)
  const [totalError, setTotalError] = useState(false)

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

  useLayoutEffect(() => {
    if (form || !restoreFocus.current) return
    restoreFocus.current = false
    const target = opener.current
    const trigger = target?.isConnected ? target : addButton.current
    trigger?.focus()
  }, [form])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [items, monthly] = await Promise.all([listSubscriptions(), getMonthlyTotal()])
      setSubscriptions([...items].sort(sortSubscriptions))
      setTotal(monthly)
    } catch (error) {
      setError(error instanceof ApiError ? error.message : '加载失败，请重试')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function handleCreate(values: SubscriptionInput) {
    const created = await createSubscription(values)
    setSubscriptions(previous => [...previous, created].sort(sortSubscriptions))
    closeForm()
    setNotice(`已添加 ${created.name}`)
    void refreshTotal()
  }

  async function handleUpdate(values: SubscriptionInput) {
    if (form?.kind !== 'edit') return
    const updated = await updateSubscription(form.subscription.id, values)
    setSubscriptions(previous =>
      previous.map(item => (item.id === updated.id ? updated : item)).sort(sortSubscriptions),
    )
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

  return (
    <ModulePage title="订阅" loading={loading} error={error} notice={notice} onRetry={() => void load()}
      summary={`共 ${subscriptions.length} 项订阅，${active} 项使用中`}
      action={<Button ref={addButton} type="button" className={form ? 'hidden' : 'min-h-11 shrink-0'}
        onClick={event => openForm({ kind: 'create' }, event.currentTarget)}>+ 添加订阅</Button>}>
      <div className={`module-layout ${form ? 'is-editing' : ''}`}>
        <div className="module-records">
          {form && (
            <SubscriptionForm key={form.kind === 'edit' ? form.subscription.id : 'create'}
              initial={form.kind === 'edit' ? form.subscription : undefined}
              heading={form.kind === 'edit' ? `编辑 ${form.subscription.name}` : '添加订阅'}
              submitLabel={form.kind === 'edit' ? '保存修改' : '添加订阅'}
              onSubmit={form.kind === 'edit' ? handleUpdate : handleCreate} onCancel={closeForm} />
          )}
          <section hidden={Boolean(form)} aria-labelledby="subscriptions-list-heading">
            <h2 id="subscriptions-list-heading" className="records-heading" tabIndex={-1}>订阅清单</h2>
            {subscriptions.length ? (
              <ul className="record-list">
                {subscriptions.map(item => (
                  <li key={item.id} className="module-row subscription-row">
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
                        onClick={event => openForm({ kind: 'edit', subscription: item }, event.currentTarget)}>编辑</Button>
                      <DeleteAction confirming={confirmDeleteId === item.id} onConfirming={value => setConfirmDeleteId(value ? item.id : null)}
                        onDelete={() => handleDelete(item.id, item.name)} />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="module-empty"><LayersIcon /><p>暂无订阅</p>
                <button type="button" onClick={event => openForm({ kind: 'create' }, event.currentTarget)}>添加第一笔订阅</button>
              </div>
            )}
          </section>
        </div>
        <aside className="module-tools entry-panel statement" aria-labelledby="statement-heading">
          <h2 id="statement-heading" className="panel-heading">月度账单</h2>
          {totalError ? (
            <div role="alert"><p>月度账单更新失败</p><Button className="mt-3 min-h-11" variant="outline" onClick={() => void refreshTotal()}>重新计算</Button></div>
          ) : total && (
            <>
              <p className="text-sm text-muted-foreground">{total.rateDate ? '每月合计' : '每月小计'} · 人民币</p>
              <p className="statement-amount">{formatMoney(total.totalCNY, 'CNY')}</p>
              <p className="statement-note">{total.rateDate ? '使用中的订阅按月折算，年付金额分摊到 12 个月。' : '汇率暂不可用，小计仅含可折算的金额。'}</p>
            </>
          )}
        </aside>
      </div>
    </ModulePage>
  )
}
