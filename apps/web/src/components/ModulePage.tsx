import type { MouseEventHandler, ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { motion } from 'motion/react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { EASE_OUT_EXPO, useSafeReducedMotion } from '@/lib/motion'

interface ModulePageProps {
  kind: 'subscriptions' | 'todos' | 'schedule'
  title: string
  summary?: ReactNode
  action?: ReactNode
  loading: boolean
  error: string
  notice: string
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

export function ModulePage({ kind, title, summary, action, loading, error, notice, onRetry, children }: ModulePageProps) {
  const reduced = useSafeReducedMotion()
  return (
    <div className={`module-page module-${kind}`}>
      <header className="module-head">
        <h1 className="page-title">{title}</h1>
        {!loading && !error && summary && <p className="module-summary">{summary}</p>}
        {!loading && !error && action && <div className="module-head-action">{action}</div>}
      </header>
      {loading ? (
        <p role="status" className="mt-6 text-muted-foreground loading-breathe">加载中…</p>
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
          <p role="status" className="module-notice">
            {notice ? <span key={notice} className="module-notice-enter inline-block">{notice}</span> : null}
          </p>
          {children}
        </>
      )}
    </div>
  )
}
