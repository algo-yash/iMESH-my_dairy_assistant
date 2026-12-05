import { cn } from '@/lib/utils'

interface SegmentedProps<T extends string> {
  value: T
  onChange: (value: T) => void
  options: { value: T; label: string; tone?: 'accent' | 'danger' | 'info' }[]
  label: string
}

const activeTone = { accent: 'bg-accent/15 text-accent', danger: 'bg-danger/15 text-danger', info: 'bg-accent-secondary/15 text-accent-secondary' }

export function Segmented<T extends string>({ value, onChange, options, label }: SegmentedProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-lg bg-bg-elevated p-1">
      {options.map((o) => {
        const active = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cn(
              'flex-1 rounded-md py-2 text-sm font-medium capitalize transition-colors',
              active ? activeTone[o.tone ?? 'accent'] : 'text-text-muted hover:text-text-secondary',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
