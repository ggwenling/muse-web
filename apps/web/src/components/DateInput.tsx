import { forwardRef, type ComponentProps, type ReactNode } from 'react'
import { CalendarIcon } from '@/components/icons'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export const DateInput = forwardRef<HTMLInputElement, Omit<ComponentProps<'input'>, 'type' | 'value'> & { value: string; calendarIcon?: ReactNode }>(
  function DateInput({ value, className, calendarIcon, ...props }, ref) {
    return (
      <span className="date-control">
        <Input {...props} ref={ref} type="date" value={value} className={cn('block min-h-11 min-w-0 text-base', className)} />
        {!value && (
          <span aria-hidden="true" className="date-hint">
            选择日期{calendarIcon ?? <CalendarIcon width={16} height={16} />}
          </span>
        )}
      </span>
    )
  },
)
