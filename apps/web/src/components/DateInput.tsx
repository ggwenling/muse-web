import { forwardRef, useRef, type ComponentProps, type MouseEvent, type ReactNode } from 'react'
import { CalendarIcon } from '@/components/icons'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export const DateInput = forwardRef<HTMLInputElement, Omit<ComponentProps<'input'>, 'type' | 'value'> & { value: string; calendarIcon?: ReactNode }>(
  function DateInput({ value, className, calendarIcon, onClick, autoComplete = 'off', ...props }, ref) {
    const innerRef = useRef<HTMLInputElement | null>(null)

    function assignRef(node: HTMLInputElement | null) {
      innerRef.current = node
      if (typeof ref === 'function') ref(node)
      else if (ref) ref.current = node
    }

    function handleClick(event: MouseEvent<HTMLInputElement>) {
      onClick?.(event)
      if (event.defaultPrevented) return
      const input = innerRef.current
      if (!input || input.disabled || input.readOnly) return
      // Open native date picker on first click when empty so desktop users do not need a second click
      if (!value && typeof input.showPicker === 'function') {
        try {
          input.showPicker()
        } catch {
          // Ignore browsers that reject showPicker outside strict gesture rules
        }
      }
    }

    return (
      <span className="date-control">
        <Input
          {...props}
          ref={assignRef}
          type="date"
          value={value}
          autoComplete={autoComplete}
          onClick={handleClick}
          className={cn('block min-h-11 min-w-0 text-base', className)}
        />
        {!value && (
          <span aria-hidden="true" className="date-hint">
            选择日期{calendarIcon ?? <CalendarIcon width={16} height={16} />}
          </span>
        )}
      </span>
    )
  },
)
