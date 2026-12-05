import { forwardRef, useId, type SelectHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string
  error?: string
  options: { value: string; label: string }[]
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, error, options, className, id: idProp, ...props }, ref) => {
    const generated = useId()
    const id = idProp ?? generated
    const errorId = `${id}-error`
    return (
      <div className="space-y-1.5">
        {label && <label htmlFor={id} className="text-sm font-medium text-text-secondary">{label}</label>}
        <select
          ref={ref}
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={cn(
            'flex h-10 w-full rounded-lg border border-border bg-bg-elevated px-3 text-sm text-text-primary',
            'focus:outline-none focus:ring-2 focus:ring-accent/40 focus:border-accent/50',
            'transition-colors appearance-none',
            error && 'border-danger',
            className
          )}
          {...props}
        >
          {options.map(o => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        {error && <p id={errorId} className="text-xs text-danger">{error}</p>}
      </div>
    )
  }
)
Select.displayName = 'Select'
