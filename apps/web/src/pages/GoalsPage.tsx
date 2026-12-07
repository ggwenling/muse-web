import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { Target } from 'lucide-react'
import type { Goal, GoalRecord, Milestone } from '@muse/shared'
import { ComposeDialog } from '@/components/ComposeDialog'
import { DeleteAction } from '@/components/DeleteAction'
import { ModuleEmpty, ModulePage } from '@/components/ModulePage'
import { PlusIcon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ApiError } from '@/lib/api'
import { deleteGoal, deleteMilestone, listGoals, saveGoal, saveMilestone } from '@/lib/goals-api'
import '@/goals.css'

type Editor = { kind: 'goal'; record?: GoalRecord } | { kind: 'milestone'; goalId: string; record?: Milestone }
type FormError = { field?: 'title'; message: string }

function GoalProgress({ title, progress }: { title: string; progress: number }) {
  return (
    <div className="goals-progress">
      <progress value={progress} max={100} aria-label={`${title}的进度`} />
      <span aria-hidden="true">{progress}%</span>
    </div>
  )
}

export default function GoalsPage() {
  const [goals, setGoals] = useState<Goal[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editor, setEditor] = useState<{ target: Editor; key: number; open: boolean } | null>(null)
  const [formError, setFormError] = useState<FormError | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmation, setConfirmation] = useState<string | null>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const titleField = useRef<HTMLInputElement>(null)

  const load = useCallback(async (signal?: AbortSignal, afterWrite = false) => {
    try {
      const items = await listGoals(signal)
      if (!signal?.aborted) {
        setGoals(items)
        setError('')
      }
    } catch (cause) {
      if (!signal?.aborted) {
        const message = cause instanceof ApiError ? cause.message : '目标加载失败，请重试'
        setError(afterWrite ? `改动已保存。${message}` : message)
      }
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (loading || error || deleting || editor?.open || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.isComposing || document.querySelector('dialog[open]')) return
      if (event.key !== 'n' && event.key !== 'N') return
      const active = event.target as HTMLElement | null
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.isContentEditable)) return
      event.preventDefault()
      setConfirmation(null)
      setFormError(null)
      setEditor(current => ({ target: { kind: 'goal' }, key: (current?.key ?? 0) + 1, open: true }))
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [loading, error, deleting, editor?.open])

  function openEditor(event: MouseEvent<HTMLButtonElement>, target: Editor) {
    event.currentTarget.focus({ preventScroll: true })
    setConfirmation(null)
    setFormError(null)
    setEditor(current => ({ target, key: (current?.key ?? 0) + 1, open: true }))
  }

  function dismissEditor() {
    setEditor(current => current && { ...current, open: false })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor || submitting) return
    const { target } = editor
    const form = new FormData(event.currentTarget)
    const title = String(form.get('title') ?? '').trim()
    const dueDate = String(form.get('dueDate') ?? '') || null
    if (!title) {
      setFormError({ field: 'title', message: '请填写标题' })
      titleField.current?.focus()
      return
    }

    const label = target.kind === 'goal' ? '目标' : '里程碑'
    setFormError(null)
    setSubmitting(true)
    try {
      if (target.kind === 'goal') {
        await saveGoal({ title, dueDate }, target.record?.id)
      } else {
        const progress = Number(form.get('progress'))
        await saveMilestone({ title, dueDate, progress }, target.goalId, target.record?.id)
      }
      await load(undefined, true)
      dismissEditor()
      setNotice(`已${target.record ? '更新' : '添加'}${label}`)
    } catch (cause) {
      setFormError({ message: cause instanceof ApiError ? cause.message : '保存失败，请重试' })
    } finally {
      setSubmitting(false)
    }
  }

  async function remove(goalId: string, milestoneId?: string) {
    setDeleting(true)
    try {
      if (milestoneId) await deleteMilestone(goalId, milestoneId)
      else await deleteGoal(goalId)
      await load(undefined, true)
      setConfirmation(null)
      setNotice(milestoneId ? '已删除里程碑' : '已删除目标')
    } finally {
      setDeleting(false)
    }
  }

  const target = editor?.target
  const editLabel = target?.kind === 'milestone' ? '里程碑' : '目标'
  const dialogTitle = target ? (target.record ? `编辑${editLabel}` : target.kind === 'goal' ? '新建目标' : '添加里程碑') : ''
  const invalidTitle = formError?.field === 'title'

  return (
    <ModulePage kind="goals" title="目标" loading={loading} error={error} notice={notice}
      onNoticeDismiss={() => setNotice('')}
      onRetry={() => { setLoading(true); void load() }}
      action={
        <Button ref={addButton} type="button" aria-haspopup="dialog" className="module-add" disabled={deleting}
          onClick={event => openEditor(event, { kind: 'goal' })}><PlusIcon />新建目标</Button>
      }>
      <section className="goals-list" aria-labelledby="goals-list-heading">
        <h2 id="goals-list-heading" tabIndex={-1} className="sr-only">目标列表</h2>
        {goals.length === 0 ? (
          <ModuleEmpty icon={<Target aria-hidden="true" />} title="暂无目标" action="写下第一个目标"
            onAction={event => openEditor(event, { kind: 'goal' })} />
        ) : (
          <ul className="goals-cards">
            {goals.map(goal => (
              <li key={goal.id} className="entry-panel goals-card">
                <h3 className="record-title">{goal.title}</h3>
                {goal.dueDate && <p className="record-meta">截止 <time dateTime={goal.dueDate}>{goal.dueDate}</time></p>}
                <GoalProgress title={goal.title} progress={goal.progress} />
                <div className="goals-controls">
                  <Button type="button" variant="outline" aria-haspopup="dialog" className="row-action" disabled={deleting}
                    aria-label={`为「${goal.title}」添加里程碑`}
                    onClick={event => openEditor(event, { kind: 'milestone', goalId: goal.id })}>添加里程碑</Button>
                  <Button type="button" variant="ghost" aria-haspopup="dialog" className="row-action" disabled={deleting}
                    aria-label={`编辑目标「${goal.title}」`}
                    onClick={event => openEditor(event, { kind: 'goal', record: goal })}>编辑</Button>
                  <DeleteAction label={`删除目标「${goal.title}」`} confirming={confirmation === goal.id}
                    onConfirming={value => { if (!deleting) setConfirmation(value ? goal.id : null) }}
                    onDelete={() => remove(goal.id)} />
                </div>
                {confirmation === goal.id && goal.milestones.length > 0 && (
                  <p role="status" className="goals-delete-note">删除此目标也会删除其全部里程碑。</p>
                )}
                {goal.milestones.length > 0 && (
                  <ul className="record-list goals-milestones" aria-label="里程碑">
                    {goal.milestones.map(milestone => (
                      <li key={milestone.id} className="goals-milestone">
                        <h4 className="record-title">{milestone.title}</h4>
                        {milestone.dueDate && (
                          <p className="record-meta">截止 <time dateTime={milestone.dueDate}>{milestone.dueDate}</time></p>
                        )}
                        <GoalProgress title={milestone.title} progress={milestone.progress} />
                        <div className="goals-controls">
                          <Button type="button" variant="ghost" aria-haspopup="dialog" className="row-action" disabled={deleting}
                            aria-label={`编辑里程碑「${milestone.title}」`}
                            onClick={event => openEditor(event, { kind: 'milestone', goalId: goal.id, record: milestone })}>编辑</Button>
                          <DeleteAction label={`删除里程碑「${milestone.title}」`} confirming={confirmation === milestone.id}
                            onConfirming={value => { if (!deleting) setConfirmation(value ? milestone.id : null) }}
                            onDelete={() => remove(goal.id, milestone.id)} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {editor && target && (
        <ComposeDialog open={editor.open}
          title={dialogTitle}
          fallbackFocus={addButton} onDismiss={dismissEditor} submitting={submitting} onSubmit={submit}
          submitLabel={target.record ? '保存' : '添加'} submittingLabel={target.record ? '保存中…' : '添加中…'}
          closeLabel="关闭编辑窗口">
          <fieldset key={editor.key} disabled={submitting} className="goals-fields">
            <legend className="sr-only">{dialogTitle}</legend>
            <div className="entry-field">
              <Label htmlFor="goals-title">标题</Label>
              <Input ref={titleField} id="goals-title" name="title" autoComplete="off"
                defaultValue={target.record?.title} required
                aria-invalid={invalidTitle} aria-describedby={invalidTitle ? 'goals-form-error' : undefined}
                onChange={() => { if (invalidTitle) setFormError(null) }}
                className="entry-input" />
            </div>
            <div className="entry-field">
              <Label htmlFor="goals-date">截止日期</Label>
              <Input id="goals-date" name="dueDate" type="date" min="0001-01-01" max="9999-12-31"
                defaultValue={target.record?.dueDate ?? ''} className="entry-input" />
            </div>
            {target.kind === 'milestone' && (
              <div className="entry-field">
                <Label htmlFor="goals-progress">完成进度（%）</Label>
                <Input id="goals-progress" name="progress" type="number" inputMode="numeric" autoComplete="off" min="0" max="100" step="1"
                  required defaultValue={target.record?.progress ?? 0} className="entry-input" />
              </div>
            )}
          </fieldset>
          {formError && <p id="goals-form-error" role="alert" className="mt-2 text-sm text-destructive">{formError.message}</p>}
        </ComposeDialog>
      )}
    </ModulePage>
  )
}
