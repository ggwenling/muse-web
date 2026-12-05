import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { Subscription } from '@muse/shared'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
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

const categoryBadgeClass: Record<string, string> = {
  AI: 'border-transparent bg-violet-100 text-violet-800 hover:bg-violet-100',
  视频: 'border-transparent bg-rose-100 text-rose-800 hover:bg-rose-100',
  音乐: 'border-transparent bg-fuchsia-100 text-fuchsia-800 hover:bg-fuchsia-100',
  云盘: 'border-transparent bg-sky-100 text-sky-800 hover:bg-sky-100',
  工具: 'border-transparent bg-teal-100 text-teal-800 hover:bg-teal-100',
  其他: 'border-transparent bg-amber-100 text-amber-800 hover:bg-amber-100',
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
        <Alert variant="destructive" className="mt-6">
          <AlertTitle>加载失败</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
          <Button type="button" onClick={() => void load()} className="mt-3 min-h-11">
            重试
          </Button>
        </Alert>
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
        <Button
          type="button"
          onClick={() => {
            setForm({ kind: 'create' })
            setNotice('')
          }}
          className="min-h-11 shrink-0 rounded-full text-base"
        >
          + 添加订阅
        </Button>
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
        <Card className="mt-6 p-8 text-center">
          <p className="text-lg font-medium text-slate-900">暂无订阅</p>
          <p className="mt-2 text-slate-500">点右上角「添加订阅」，把第一个订阅记下来。</p>
        </Card>
      ) : (
        <Card className="mt-6 overflow-hidden">
          <motion.ul
            initial="hidden"
            animate="show"
            variants={{ hidden: {}, show: { transition: { staggerChildren: 0.035 } } }}
          >
            {subscriptions.map((subscription, index) => {
              const overdue = subscription.status === 'active' && daysUntil(subscription.renewalDate) < 0
              const confirming = confirmDeleteId === subscription.id
              return (
                <motion.li
                  key={subscription.id}
                  variants={{
                    hidden: { opacity: 0, y: 8 },
                    show: { opacity: 1, y: 0, transition: { duration: 0.2, ease: [0.16, 1, 0.3, 1] } },
                  }}
                  className={index === subscriptions.length - 1 ? '' : 'border-b border-slate-200'}
                >
                  <div className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-base font-medium text-slate-900">{subscription.name}</span>
                        <Badge className={categoryBadgeClass[subscription.category]}>
                          {subscription.category}
                        </Badge>
                        {subscription.status === 'cancelled' ? <Badge variant="outline">已取消</Badge> : null}
                        {overdue ? <Badge variant="destructive">已过期</Badge> : null}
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
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setForm({ kind: 'edit', subscription })
                        setNotice('')
                      }}
                      className="min-h-11"
                    >
                      编辑
                    </Button>
                    {confirming ? (
                      <>
                        <Button
                          type="button"
                          variant="destructive"
                          onClick={() => void handleDelete(subscription.id, subscription.name)}
                          className="min-h-11"
                        >
                          确认删除
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-11"
                        >
                          取消
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setConfirmDeleteId(subscription.id)}
                        className="min-h-11 text-destructive"
                      >
                        删除
                      </Button>
                    )}
                  </div>
                </motion.li>
              )
            })}
          </motion.ul>
        </Card>
      )}
    </div>
  )
}
