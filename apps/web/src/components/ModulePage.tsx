import { useEffect, useRef, useState, type MouseEventHandler, type ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { motion } from 'motion/react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { EASE_OUT_EXPO, useSafeReducedMotion } from '@/lib/motion'

interface ModulePageProps {
  kind: 'subscriptions' | 'todos' | 'schedule' | 'ledger' | 'goals'
  title: string
  summary?: ReactNode
  action?: ReactNode
  loading: boolean
  error: string
  notice: string
  onNoticeDismiss?: () => void
  onRetry: () => void
  children: ReactNode
}

export function ModuleEmpty({ icon, title, action, onAction }: {
  icon: ReactNode
  title: string
  action: string
  onAction: MouseEventHandler<HTMLButtonElement>
}) {
  const reduced = useSafeReducedMotion()
  return (
    <motion.div
      className="module-empty"
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.26, ease: EASE_OUT_EXPO }}
    >
      <span className="module-empty-icon">{icon}</span>
      <p>{title}</p>
      <button type="button" onClick={onAction}>{action}<ArrowUpRight aria-hidden="true" /></button>
    </motion.div>
  )
}

function ModuleSkeleton({ kind }: { kind: ModulePageProps['kind'] }) {
  return (
    <div role="status" className={`module-skeleton module-layout ${kind === 'subscriptions' ? '' : 'module-list-layout'}`}>
      <span className="sr-only">加载中…</span>
      <div className="module-records" aria-hidden="true">
        <div className="skeleton-bar skeleton-heading" />
        <div className="skeleton-list">
          {[0, 1, 2].map(row => (
            <div key={row} className="skeleton-row">
              {kind !== 'subscriptions' && <span className={`skeleton-swatch ${kind === 'schedule' ? 'is-tile' : 'is-dot'}`} />}
              <div className="skeleton-lines">
                <span className="skeleton-bar skeleton-title" style={{ width: `${62 - row * 11}%` }} />
                <span className="skeleton-bar skeleton-meta" style={{ width: `${38 - row * 5}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>
      {kind === 'subscriptions' && (
        <div className="module-tools entry-panel statement" aria-hidden="true">
          <div className="skeleton-bar skeleton-heading" />
          <div className="skeleton-bar skeleton-meta mt-4" style={{ width: '42%' }} />
          <div className="skeleton-bar skeleton-amount mt-3" />
          <div className="skeleton-bar skeleton-meta mt-6" style={{ width: '78%' }} />
        </div>
      )}
    </div>
  )
}

export function ModulePage({ kind, title, summary, action, loading, error, notice, onNoticeDismiss, onRetry, children }: ModulePageProps) {
  const reduced = useSafeReducedMotion()
  const [visibleNotice, setVisibleNotice] = useState(notice)
  const [noticeSeq, setNoticeSeq] = useState(0)
  const [noticePaused, setNoticePaused] = useState(false)
  const onNoticeDismissRef = useRef(onNoticeDismiss)

  useEffect(() => {
    onNoticeDismissRef.current = onNoticeDismiss
  })

  useEffect(() => {
    setVisibleNotice(notice)
    setNoticePaused(false)
    if (notice) setNoticeSeq(seq => seq + 1)
  }, [notice])

  useEffect(() => {
    if (loading || error || !visibleNotice) {
      setNoticePaused(false)
    }
  }, [loading, error, visibleNotice])

  useEffect(() => {
    if (!visibleNotice || noticePaused) return
    const timer = window.setTimeout(() => {
      setVisibleNotice('')
      setNoticePaused(false)
      onNoticeDismissRef.current?.()
    }, 6000)
    return () => window.clearTimeout(timer)
  }, [visibleNotice, noticePaused, noticeSeq])

  return (
    <div className={`module-page module-${kind}`}>
      <header className="module-head">
        <h1 className="page-title">{title}</h1>
        {!loading && !error && summary && <p className="module-summary">{summary}</p>}
        {!loading && !error && action && <div className="module-head-action">{action}</div>}
      </header>
      {loading ? (
        <ModuleSkeleton kind={kind} />
      ) : error ? (
        <motion.div
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
        >
          <Alert variant="destructive" className="mt-6 bg-card">
            <AlertTitle>加载失败</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
            <Button type="button" onClick={onRetry} className="mt-3 min-h-11">重试</Button>
          </Alert>
        </motion.div>
      ) : (
        <>
          <p
            role="status"
            aria-live="polite"
            className="module-notice"
            onMouseEnter={() => { if (visibleNotice) setNoticePaused(true) }}
            onMouseLeave={() => setNoticePaused(false)}
          >
            {visibleNotice ? <span key={noticeSeq} className="module-notice-enter inline-block">{visibleNotice}</span> : null}
          </p>
          {children}
        </>
      )}
    </div>
  )
}
