import type { ReactNode } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

interface ModulePageProps {
  title: string
  summary?: ReactNode
  action?: ReactNode
  loading: boolean
  error: string
  notice: string
  onRetry: () => void
  children: ReactNode
}

export function ModulePage({ title, summary, action, loading, error, notice, onRetry, children }: ModulePageProps) {
  return (
    <div className="module-page">
      <header className="module-head">
        <div className="min-w-0">
          <h1 className="page-title">{title}</h1>
          {!loading && !error && summary && <p className="mt-2 text-sm text-muted-foreground">{summary}</p>}
        </div>
        {!loading && !error && action}
      </header>
      {loading ? (
        <p role="status" className="mt-6 text-muted-foreground">加载中…</p>
      ) : error ? (
        <Alert variant="destructive" className="mt-6 bg-card">
          <AlertTitle>加载失败</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
          <Button type="button" onClick={onRetry} className="mt-3 min-h-11">重试</Button>
        </Alert>
      ) : (
        <>
          <p role="status" className="module-notice">{notice}</p>
          {children}
        </>
      )}
    </div>
  )
}
