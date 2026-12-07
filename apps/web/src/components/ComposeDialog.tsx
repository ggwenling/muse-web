import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEventHandler, type ReactNode, type RefObject } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface ComposeDialogProps {
  open: boolean
  title: string
  submitting: boolean
  noValidate?: boolean
  submitLabel?: string
  submittingLabel?: string
  closeLabel?: string
  fallbackFocus: RefObject<HTMLButtonElement | null>
  onDismiss: () => void
  onSubmit: FormEventHandler<HTMLFormElement>
  children: ReactNode
}

function supportsNativeClosedBy(): boolean {
  return typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype
}

function isOutsideDialog(dialog: HTMLDialogElement, clientX: number, clientY: number): boolean {
  const rect = dialog.getBoundingClientRect()
  return clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom
}

export function ComposeDialog({
  open, title, submitting, noValidate, submitLabel = '添加', submittingLabel = '添加中…',
  closeLabel = '取消添加', fallbackFocus, onDismiss, onSubmit, children,
}: ComposeDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const backdropPress = useRef(false)
  const [rendered, setRendered] = useState(open)
  const titleId = useId()

  if (open && !rendered) {
    setRendered(true)
  }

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

  // Keep form mounted through the CSS close transition so closing never flashes an empty shell,
  // while unmounting immediately in environments without running animations (e.g. reduced-motion / jsdom).
  useEffect(() => {
    if (open || !rendered) return
    const element = dialog.current
    const animations = typeof element?.getAnimations === 'function' ? element.getAnimations() : []
    if (!animations.length) {
      setRendered(false)
      return
    }
    const timer = window.setTimeout(() => setRendered(false), 320)
    return () => window.clearTimeout(timer)
  }, [open, rendered])

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="compose-dialog"
      closedby={submitting ? 'none' : 'any'}
      onTransitionEnd={event => {
        if (!open && event.target === event.currentTarget) setRendered(false)
      }}
      onPointerDown={event => {
        if (supportsNativeClosedBy()) {
          backdropPress.current = false
          return
        }
        backdropPress.current =
          event.target === event.currentTarget &&
          isOutsideDialog(event.currentTarget, event.clientX, event.clientY)
      }}
      onClick={event => {
        const startedOnBackdrop = backdropPress.current
        backdropPress.current = false
        if (supportsNativeClosedBy() || submitting || !startedOnBackdrop) return
        if (event.detail === 0 && event.clientX === 0 && event.clientY === 0) return
        if (
          event.target === event.currentTarget &&
          isOutsideDialog(event.currentTarget, event.clientX, event.clientY)
        ) {
          onDismiss()
        }
      }}
      onClose={event => {
        if (!open || event.currentTarget.open) return
        if (submitting) event.currentTarget.showModal()
        else onDismiss()
      }}
      onCancel={event => {
        event.preventDefault()
        if (!submitting) onDismiss()
      }}
    >
      {rendered && (
        <form
          noValidate={noValidate}
          onSubmit={onSubmit}
          className="entry-panel compose-form"
          aria-hidden={!open || undefined}
        >
          <header className="compose-header">
            <h2 id={titleId} ref={heading} tabIndex={-1}>{title}</h2>
            <Button type="button" variant="ghost" size="icon" className="compose-close"
              disabled={submitting} onClick={onDismiss} aria-label={closeLabel}><X aria-hidden="true" /></Button>
          </header>
          {children}
          <Button type="submit" disabled={submitting} className="entry-submit">
            {submitting ? submittingLabel : submitLabel}
          </Button>
        </form>
      )}
    </dialog>
  )
}
