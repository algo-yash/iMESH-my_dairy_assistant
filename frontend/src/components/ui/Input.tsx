import { forwardRef, useId, type InputHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, className, id: idProp, ...props }, ref) => {
    const generated = useId()
    const id = idProp ?? generated
    const errorId = `${id}-error`
    return (
      <div className="space-y-1.5">
        {label && <label htmlFor={id} className="text-sm font-medium text-text-secondary">{label}</label>}
        <input
          ref={ref}
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={cn(
            'flex h-10 w-full rounded-lg border border-border bg-bg-elevated px-3 text-sm text-text-primary',
            'placeholder:text-text-muted',
            'focus:outline-none focus:ring-2 focus:ring-accent/40 focus:border-accent/50',
            'transition-colors',
            error && 'border-danger focus:ring-danger/40',
            className
          )}
          {...props}
        />
        {error && <p id={errorId} className="text-xs text-danger">{error}</p>}
      </div>
    )
  }
)
Input.displayName = 'Input'
