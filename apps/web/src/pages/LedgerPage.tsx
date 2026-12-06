import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { LedgerCategory, LedgerEntry, LedgerEntryInput, LedgerMonth } from '@muse/shared'
import { ComposeDialog } from '@/components/ComposeDialog'
import { DeleteAction } from '@/components/DeleteAction'
import { ModulePage } from '@/components/ModulePage'
import { PlusIcon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ApiError } from '@/lib/api'
import { formatDateShort, formatLedgerAmount, formatMoney } from '@/lib/format'
import { deleteLedgerEntry, getLedgerMonth, listLedgerCategories, saveLedgerCategory, saveLedgerEntry } from '@/lib/ledger-api'
import '@/ledger.css'

type EditTarget = { kind: 'entry'; entry?: LedgerEntry } | { kind: 'category'; category?: LedgerCategory }
type MonthResult = { month: string; version: number } & ({ data: LedgerMonth } | { error: string })

const hongKongDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit', day: '2-digit',
})

function todayInHongKong(): string {
  const parts = Object.fromEntries(hongKongDay.formatToParts(new Date()).map(({ type, value }) => [type, value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

function readText(form: FormData, key: string): string {
  return String(form.get(key) ?? '').trim()
}

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof ApiError ? cause.message : fallback
}

function LedgerEntryFields({ entry, categories, date }: { entry?: LedgerEntry; categories: LedgerCategory[]; date: string }) {
  return (
    <>
      <div className="entry-field">
        <Label htmlFor="ledger-type">类型</Label>
        <select id="ledger-type" name="type" className="entry-input" defaultValue={entry?.type ?? 'expense'}>
          <option value="expense">支出</option>
          <option value="income">收入</option>
        </select>
      </div>
      <div className="entry-field">
        <Label htmlFor="ledger-amount">金额</Label>
        <Input id="ledger-amount" name="amount" type="number" step="any" min="0" inputMode="decimal" required
          className="entry-input" defaultValue={entry?.amount} />
      </div>
      <div className="entry-field">
        <Label htmlFor="ledger-currency">币种</Label>
        <Input id="ledger-currency" name="currency" list="ledger-currencies" autoComplete="off" autoCapitalize="characters"
          maxLength={3} pattern="[A-Za-z]{3}" required className="entry-input" defaultValue={entry?.currency ?? 'CNY'} />
        <datalist id="ledger-currencies">
          {['CNY', 'USD', 'HKD', 'JPY', 'EUR', 'GBP', 'SGD'].map(currency => <option key={currency} value={currency} />)}
        </datalist>
      </div>
      <div className="entry-field">
        <Label htmlFor="ledger-category">分类</Label>
        <select id="ledger-category" name="categoryId" className="entry-input" defaultValue={entry?.categoryId ?? ''} required>
          <option value="" disabled>选择分类</option>
          {categories.filter(category => !category.archived || category.id === entry?.categoryId).map(category => (
            <option key={category.id} value={category.id}>{category.name}{category.archived ? '（已归档）' : ''}</option>
          ))}
        </select>
      </div>
      <div className="entry-field">
        <Label htmlFor="ledger-date">日期</Label>
        <Input id="ledger-date" name="date" type="date" min="0001-01-01" max="9999-12-31"
          required className="entry-input" defaultValue={entry?.date ?? date} />
      </div>
      <div className="entry-field">
        <Label htmlFor="ledger-note">备注</Label>
        <textarea id="ledger-note" name="note" className="entry-input" rows={2} defaultValue={entry?.note} />
      </div>
    </>
  )
}

function LedgerCategoryFields({ category }: { category?: LedgerCategory }) {
  return (
    <>
      <div className="entry-field">
        <Label htmlFor="ledger-category-name">分类名称</Label>
        <Input id="ledger-category-name" name="name" defaultValue={category?.name} required className="entry-input" />
      </div>
      {category && (
        <div className="entry-field ledger-archive">
          <input id="ledger-archive" name="archived" type="checkbox" defaultChecked={category.archived} />
          <Label htmlFor="ledger-archive">归档分类</Label>
        </div>
      )}
    </>
  )
}

export default function LedgerPage() {
  const today = todayInHongKong()
  const [month, setMonth] = useState(() => today.slice(0, 7))
  const [monthVersion, setMonthVersion] = useState(0)
  const [monthResult, setMonthResult] = useState<MonthResult | null>(null)
  const [categories, setCategories] = useState<LedgerCategory[] | null>(null)
  const [categoryError, setCategoryError] = useState('')
  const [categoryRequest, setCategoryRequest] = useState(0)
  const [editor, setEditor] = useState<{ target: EditTarget; key: number; open: boolean } | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const add = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    void listLedgerCategories(controller.signal).then(items => {
      if (!controller.signal.aborted) setCategories(items)
    }).catch(cause => {
      if (!controller.signal.aborted) setCategoryError(errorMessage(cause, '分类加载失败，请重试'))
    })
    return () => controller.abort()
  }, [categoryRequest])

  useEffect(() => {
    const controller = new AbortController()
    void getLedgerMonth(month, controller.signal).then(data => {
      if (!controller.signal.aborted) setMonthResult({ month, version: monthVersion, data })
    }).catch(cause => {
      if (!controller.signal.aborted) {
        setMonthResult({ month, version: monthVersion, error: errorMessage(cause, '账目加载失败，请重试') })
      }
    })
    return () => controller.abort()
  }, [month, monthVersion])

  const result = monthResult?.month === month && monthResult.version === monthVersion ? monthResult : null
  const data = result && 'data' in result ? result.data : null
  const canRecord = Boolean(categories?.some(category => !category.archived))
  const categoryById = new Map(categories?.map(category => [category.id, category]))
  const target = editor?.target
  const editing = Boolean(target && (target.kind === 'entry' ? target.entry : target.category))

  function openEditor(event: MouseEvent<HTMLButtonElement>, target: EditTarget) {
    event.currentTarget.focus({ preventScroll: true })
    setFormError('')
    setEditor(current => ({ target, key: (current?.key ?? 0) + 1, open: true }))
  }

  function dismissEditor() {
    setEditor(current => current && { ...current, open: false })
  }

  function selectMonth(value: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value) || value.startsWith('0000')) return
    setConfirmDeleteId(null)
    setMonth(value)
  }

  function shiftMonth(direction: -1 | 1) {
    const date = new Date(`${month}-15T00:00:00Z`)
    date.setUTCMonth(date.getUTCMonth() + direction)
    selectMonth(date.toISOString().slice(0, 7))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!target || submitting) return
    const form = new FormData(event.currentTarget)
    setFormError('')
    setSubmitting(true)
    try {
      if (target.kind === 'entry') {
        const input: LedgerEntryInput = {
          type: readText(form, 'type') === 'income' ? 'income' : 'expense',
          amount: Number(readText(form, 'amount')),
          currency: readText(form, 'currency').toUpperCase(),
          categoryId: readText(form, 'categoryId'),
          date: readText(form, 'date'),
          note: readText(form, 'note'),
        }
        if (!Number.isFinite(input.amount) || input.amount <= 0) {
          setFormError('请输入大于 0 的金额')
          return
        }
        const entry = await saveLedgerEntry(input, target.entry?.id)
        selectMonth(entry.date.slice(0, 7))
        setMonthVersion(version => version + 1)
        setNotice(target.entry ? '已更新账目' : '已添加账目')
      } else {
        const name = readText(form, 'name')
        if (!name) {
          setFormError('请填写分类名称')
          return
        }
        const previous = target.category && { ...target.category, archived: form.has('archived') }
        const category = await saveLedgerCategory(name, previous)
        setCategories(items => items?.some(item => item.id === category.id)
          ? items.map(item => item.id === category.id ? category : item)
          : [...(items ?? []), category])
        setNotice(previous ? '已更新分类' : '已添加分类')
      }
      dismissEditor()
    } catch (cause) {
      setFormError(errorMessage(cause, '保存失败，请重试'))
    } finally {
      setSubmitting(false)
    }
  }

  async function removeEntry(id: string) {
    await deleteLedgerEntry(id)
    setConfirmDeleteId(current => current === id ? null : current)
    setNotice('已删除账目')
    setMonthVersion(version => version + 1)
  }

  return (
    <ModulePage kind="ledger" title="记账" loading={!categories && !categoryError} error={categoryError} notice={notice}
      onNoticeDismiss={() => setNotice('')}
      onRetry={() => { setCategoryError(''); setCategoryRequest(request => request + 1) }}
      action={
        <Button ref={add} type="button" aria-haspopup="dialog" className="module-add"
          onClick={event => openEditor(event, canRecord ? { kind: 'entry' } : { kind: 'category' })}>
          <PlusIcon />{canRecord ? '记一笔' : '新建分类'}
        </Button>
      }>
      <div className="ledger-layout">
        <section aria-labelledby="ledger-records-heading">
          <div className="ledger-records-heading">
            <h2 id="ledger-records-heading" className="records-heading" tabIndex={-1}>账目</h2>
            <div className="ledger-month">
              <Button type="button" variant="ghost" size="icon" className="row-action"
                disabled={month === '0001-01'} onClick={() => shiftMonth(-1)} aria-label="上个月"><ChevronLeft aria-hidden="true" /></Button>
              <Input type="month" aria-label="月份" min="0001-01" max="9999-12" value={month}
                onChange={event => selectMonth(event.target.value)} />
              <Button type="button" variant="ghost" size="icon" className="row-action"
                disabled={month === '9999-12'} onClick={() => shiftMonth(1)} aria-label="下个月"><ChevronRight aria-hidden="true" /></Button>
            </div>
          </div>
          {!result && <p role="status" className="ledger-message">加载账目中…</p>}
          {result && 'error' in result && (
            <div className="ledger-message">
              <p role="alert" className="text-destructive">{result.error}</p>
              <Button type="button" variant="outline" className="row-action"
                onClick={() => setMonthVersion(version => version + 1)}>重试账目</Button>
            </div>
          )}
          {data && (
            <>
              <dl className="entry-panel ledger-totals" aria-label="月度人民币汇总">
                <div><dt>{data.missingCurrencies.length ? '已折算收入' : '月收入'}</dt><dd>{formatMoney(data.incomeCny, 'CNY')}</dd></div>
                <div><dt>{data.missingCurrencies.length ? '已折算支出' : '月支出'}</dt><dd>{formatMoney(data.expenseCny, 'CNY')}</dd></div>
                {data.missingCurrencies.length > 0 && (
                  <div className="ledger-totals-note">
                    <dt>汇率待补</dt><dd>{data.missingCurrencies.join('、')}</dd>
                  </div>
                )}
              </dl>
              {data.entries.length ? (
                <ul className="record-list">
                  {data.entries.map(entry => {
                    const category = categoryById.get(entry.categoryId)
                    const title = category?.name ?? '未命名分类'
                    const entryLabel = entry.note || `${title} ${entry.date}`
                    return (
                      <li key={entry.id} className="module-row ledger-row">
                        <div className="record-body">
                          <div className="record-title">{title}</div>
                          <div className="record-meta">
                            <time dateTime={entry.date}>{formatDateShort(entry.date)}</time>
                            <span>{entry.type === 'income' ? '收入' : '支出'}</span>
                          </div>
                          {entry.note && <p className="ledger-note">{entry.note}</p>}
                        </div>
                        <strong className="ledger-amount">
                          {entry.type === 'income' ? '+' : '−'}{formatLedgerAmount(entry.amount, entry.currency)}
                        </strong>
                        <div className="record-actions">
                          <Button type="button" variant="ghost" className="row-action" aria-haspopup="dialog"
                            aria-label={`编辑账目「${entryLabel}」`}
                            onClick={event => openEditor(event, { kind: 'entry', entry })}>编辑</Button>
                          <DeleteAction label={`删除账目「${entryLabel}」`} confirming={confirmDeleteId === entry.id}
                            onConfirming={value => setConfirmDeleteId(value ? entry.id : null)}
                            onDelete={() => removeEntry(entry.id)} />
                        </div>
                      </li>
                    )
                  })}
                </ul>
              ) : <p className="ledger-message">本月暂无账目</p>}
            </>
          )}
        </section>
        {categories && categories.length > 0 && (
          <details className="entry-panel ledger-categories">
            <summary>管理分类</summary>
            <ul className="record-list">
              {categories.map(category => (
                <li key={category.id} className="ledger-category">
                  <span>{category.name}{category.archived && <small>已归档</small>}</span>
                  <Button type="button" variant="ghost" className="row-action" aria-haspopup="dialog"
                    aria-label={`编辑分类「${category.name}」`}
                    onClick={event => openEditor(event, { kind: 'category', category })}>编辑</Button>
                </li>
              ))}
            </ul>
            {canRecord && (
              <Button type="button" variant="outline" className="row-action" aria-haspopup="dialog"
                onClick={event => openEditor(event, { kind: 'category' })}>新建分类</Button>
            )}
          </details>
        )}
      </div>
      {editor && target && (
        <ComposeDialog open={editor.open}
          title={target.kind === 'entry' ? (editing ? '编辑账目' : '记一笔') : (editing ? '编辑分类' : '新建分类')}
          fallbackFocus={add} onDismiss={dismissEditor} submitting={submitting} onSubmit={submit}
          submitLabel={editing ? '保存' : '添加'} submittingLabel={editing ? '保存中…' : '添加中…'}
          closeLabel="关闭编辑窗口">
          <fieldset key={editor.key} disabled={submitting}
            className={target.kind === 'entry' ? 'ledger-form-fields ledger-entry-fields' : 'ledger-form-fields'}>
            {target.kind === 'entry'
              ? <LedgerEntryFields entry={target.entry} categories={categories ?? []}
                  date={today.startsWith(month) ? today : `${month}-01`} />
              : <LedgerCategoryFields category={target.category} />}
          </fieldset>
          {formError && <p role="alert" className="mt-2 text-sm text-destructive">{formError}</p>}
        </ComposeDialog>
      )}
    </ModulePage>
  )
}
