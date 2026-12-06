import { useId, useLayoutEffect, useRef, type FormEventHandler, type ReactNode, type RefObject } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface ComposeDialogProps {
  open: boolean
  title: string
  submitting: boolean
  noValidate?: boolean
  fallbackFocus: RefObject<HTMLButtonElement | null>
  onDismiss: () => void
  onSubmit: FormEventHandler<HTMLFormElement>
  children: ReactNode
}

export function ComposeDialog({ open, title, submitting, noValidate, fallbackFocus, onDismiss, onSubmit, children }: ComposeDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const titleId = useId()
  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) {
      if (!element.closest('.module-page')?.contains(document.activeElement)) {
        fallbackFocus.current?.focus({ preventScroll: true })
      }
      element.showModal()
      heading.current?.focus({ preventScroll: true })
    } else if (!open && element.open) {
      element.close()
    }
  }, [open, fallbackFocus, submitting])

  return (
    <dialog ref={dialog} aria-labelledby={titleId} className="compose-dialog" closedby={submitting ? 'none' : undefined}
      onClose={event => {
        if (!open || event.currentTarget.open) return
        if (submitting) event.currentTarget.showModal()
        else onDismiss()
      }}
      onCancel={event => {
        event.preventDefault()
        if (!submitting) onDismiss()
      }}>
      {open && (
        <form noValidate={noValidate} onSubmit={onSubmit} className="entry-panel compose-form">
          <header className="compose-header">
            <h2 id={titleId} ref={heading} tabIndex={-1}>{title}</h2>
            <Button type="button" variant="ghost" size="icon" className="compose-close"
              disabled={submitting} onClick={onDismiss} aria-label="取消添加"><X aria-hidden="true" /></Button>
          </header>
          {children}
          <Button type="submit" disabled={submitting} className="entry-submit">
            {submitting ? '添加中…' : '添加'}
          </Button>
        </form>
      )}
    </dialog>
  )
}
