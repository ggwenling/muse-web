import { useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import { EASE_EXIT, EASE_OUT_EXPO, useSafeReducedMotion } from '@/lib/motion'

interface DeleteActionProps {
  label?: string
  confirming: boolean
  onConfirming: (value: boolean) => void
  onDelete: () => Promise<void>
}

export function DeleteAction({ label = '删除', confirming, onConfirming, onDelete }: DeleteActionProps) {
  const button = useRef<HTMLButtonElement>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [errorPulse, setErrorPulse] = useState(0)
  const reduced = useSafeReducedMotion()

  async function activate() {
    if (pending) return
    setError('')
    if (!confirming) {
      onConfirming(true)
      return
    }
    setPending(true)
    const trigger = button.current
    const heading = trigger?.closest('section')?.querySelector<HTMLElement>('h2')
    try {
      await onDelete()
      if (document.activeElement === trigger || document.activeElement === document.body) {
        heading?.focus()
      }
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : '删除失败，请重试')
      setErrorPulse(n => n + 1)
    } finally {
      setPending(false)
    }
  }

  function cancel() {
    setError('')
    onConfirming(false)
    button.current?.focus()
  }

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-1.5">
        <Button ref={button} type="button" variant={confirming ? 'destructive' : 'ghost'}
          aria-label={confirming ? undefined : label} aria-disabled={pending}
          onClick={() => void activate()} className="row-action">
          {pending ? '删除中…' : confirming ? '确认删除' : '删除'}
        </Button>
        <AnimatePresence initial={false}>
          {confirming && (
            <motion.div
              key="cancel"
              initial={reduced ? { opacity: 0 } : { opacity: 0, x: -6, scale: 0.94 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, x: -4, scale: 0.94, transition: { duration: 0.12, ease: EASE_EXIT } }}
              transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
            >
              <Button type="button" variant="outline" disabled={pending} onClick={cancel} className="row-action">取消</Button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {confirming && error && (
        <p key={errorPulse} role="alert" className="field-error-shake mt-1 break-words text-sm text-destructive">{error}</p>
      )}
    </div>
  )
}
