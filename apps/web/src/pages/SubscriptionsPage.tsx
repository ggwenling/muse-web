import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { Subscription } from '@muse/shared'
import { Badge } from '@/components/arc/badge/badge'
import { motionTokens } from '@/components/arc/lib/motion-tokens'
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

const categoryTone: Record<string, 'teal' | 'sky' | 'orchid' | 'violet' | 'rose' | 'amber'> = {
  AI: 'violet',
  视频: 'rose',
  音乐: 'orchid',
  云盘: 'sky',
  工具: 'teal',
  其他: 'amber',
}

function sortSubscriptions(left: Subscription, right: Subscription): number {
  if (left.status !== right.status) return left.status === 'active' ? -1 : 1
  return left.renewalDate.localeCompare(right.renewalDate)
}

export function SubscriptionsPage() {
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([])
  const [total, setTotal] = useState<MonthlyTotal | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState<FormMode>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')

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
    setForm(null)
    setNotice(`已添加 ${created.name}`)
    void refreshTotal()
  }

  async function handleUpdate(values: SubscriptionInput) {
    if (form?.kind !== 'edit') return
    const updated = await updateSubscription(form.subscription.id, values)
    setSubscriptions(previous =>
      previous.map(item => (item.id === updated.id ? updated : item)).sort(sortSubscriptions),
    )
    setForm(null)
    setNotice(`已保存 ${updated.name}`)
    void refreshTotal()
  }

  async function refreshTotal() {
    try {
      setTotal(await getMonthlyTotal())
    } catch {
      // Keep the previous total; the list itself already updated.
    }
  }

  async function handleDelete(id: string, name: string) {
    await deleteSubscription(id)
    setSubscriptions(previous => previous.filter(item => item.id !== id))
    setConfirmDeleteId(null)
    setNotice(`已删除 ${name}`)
    void refreshTotal()
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 pb-28 pt-8" aria-busy="true">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">订阅</h1>
        <p className="mt-6 text-slate-500">加载中…</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="mx-auto max-w-3xl px-4 pb-28 pt-8">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">订阅</h1>
        <div role="alert" className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-5">
          <p className="text-slate-900">{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-3 min-h-11 rounded-lg bg-slate-900 px-4 py-2.5 text-base font-medium text-white"
          >
            重试
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl px-4 pb-28 pt-8">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">订阅</h1>
          {total ? (
            <p className="mt-2 text-base text-slate-600">
              每月合计 {formatMoney(total.totalCNY, 'CNY')}
              {total.rateDate ? '' : '（汇率暂不可用，金额可能不完整）'}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => {
            setForm({ kind: 'create' })
            setNotice('')
          }}
          className="min-h-11 shrink-0 rounded-full bg-slate-900 px-5 py-2.5 text-base font-medium text-white"
        >
          + 添加订阅
        </button>
      </div>

      {notice ? (
        <p role="status" className="mt-4 text-sm text-slate-600">
          {notice}
        </p>
      ) : null}

      <div className="mt-6">
        <AnimatePresence mode="wait">
          {form ? (
            <SubscriptionForm
              key={form.kind === 'edit' ? form.subscription.id : 'create'}
              initial={form.kind === 'edit' ? form.subscription : undefined}
              heading={form.kind === 'edit' ? `编辑 ${form.subscription.name}` : '添加订阅'}
              submitLabel={form.kind === 'edit' ? '保存修改' : '添加订阅'}
              onSubmit={form.kind === 'edit' ? handleUpdate : handleCreate}
              onCancel={() => setForm(null)}
            />
          ) : null}
        </AnimatePresence>
      </div>

      {subscriptions.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <p className="text-lg font-medium text-slate-900">暂无订阅</p>
          <p className="mt-2 text-slate-500">点右上角「添加订阅」，把第一个订阅记下来。</p>
        </div>
      ) : (
        <motion.ul
          initial="hidden"
          animate="show"
          variants={{ hidden: {}, show: { transition: { staggerChildren: motionTokens.stagger.item } } }}
          className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white"
        >
          {subscriptions.map((subscription, index) => {
            const overdue = subscription.status === 'active' && daysUntil(subscription.renewalDate) < 0
            const confirming = confirmDeleteId === subscription.id
            return (
              <motion.li
                key={subscription.id}
                variants={{
                  hidden: { opacity: 0, y: 8 },
                  show: { opacity: 1, y: 0, transition: { duration: motionTokens.duration.standard, ease: [...motionTokens.ease.enter] } },
                }}
                className={index === subscriptions.length - 1 ? '' : 'border-b border-slate-200'}
              >
                <div className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-base font-medium text-slate-900">{subscription.name}</span>
                      <Badge color={categoryTone[subscription.category]} pill>
                        {subscription.category}
                      </Badge>
                      {subscription.status === 'cancelled' ? <Badge tone="neutral">已取消</Badge> : null}
                      {overdue ? <Badge tone="danger">已过期</Badge> : null}
                    </div>
                    <p className="mt-1 truncate text-sm text-slate-500">
                      {subscription.source} · {formatDateShort(subscription.renewalDate)}续费
                      {subscription.status === 'active' ? ` · ${renewalLabel(subscription.renewalDate)}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 text-base font-semibold text-slate-900">
                    {formatMoney(subscription.price, subscription.currency)}
                    <span className="font-normal text-slate-500">/{subscription.cycle}</span>
                  </span>
                </div>
                <div className="flex gap-2 px-4 pb-3">
                  <button
                    type="button"
                    onClick={() => {
                      setForm({ kind: 'edit', subscription })
                      setNotice('')
                    }}
                    className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm text-slate-700"
                  >
                    编辑
                  </button>
                  {confirming ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleDelete(subscription.id, subscription.name)}
                        className="min-h-11 rounded-lg bg-red-600 px-4 text-sm font-medium text-white"
                      >
                        确认删除
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm text-slate-700"
                      >
                        取消
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(subscription.id)}
                      className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm text-red-700"
                    >
                      删除
                    </button>
                  )}
                </div>
              </motion.li>
            )
          })}
        </motion.ul>
      )}
    </div>
  )
}
