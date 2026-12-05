import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

export function EmptyState({ icon: Icon, title, body, action }: { icon: LucideIcon; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-10 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-bg-elevated text-text-muted">
        <Icon size={22} />
      </div>
      <div>
        <p className="text-sm font-medium text-text-primary">{title}</p>
        {body && <p className="mt-1 max-w-xs text-xs leading-relaxed text-text-muted">{body}</p>}
      </div>
      {action}
    </div>
  )
}
