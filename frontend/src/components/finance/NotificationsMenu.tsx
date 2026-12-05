import { useEffect, useRef } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { BellOff } from 'lucide-react'
import { api } from '@/lib/api'
import { formatDate } from '@/lib/utils'
import { cn } from '@/lib/utils'
import type { AppNotification } from '@/types'
import { EmptyState } from '@/components/ui/EmptyState'

export function NotificationsMenu({ items, onClose }: { items: AppNotification[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const qc = useQueryClient()
  const readAll = useMutation({
    mutationFn: () => api.post('/notifications/read-all'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  })

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [onClose])

  return (
    <div ref={ref} role="menu" className="absolute right-0 top-11 z-50 w-[calc(100vw-2rem)] max-w-sm overflow-hidden rounded-xl border border-border bg-bg-card shadow-2xl">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <p className="text-sm font-medium text-text-primary">Notifications</p>
        {items.some((i) => !i.read) && (
          <button type="button" onClick={() => readAll.mutate()} className="text-xs text-accent hover:underline">Mark all read</button>
        )}
      </div>
      <div className="max-h-80 overflow-y-auto">
        {items.length === 0 ? (
          <EmptyState icon={BellOff} title="You are all caught up" body="Budget alerts at 70%, 85% and 100% appear here." />
        ) : (
          items.map((n) => (
            <div key={n.id} className={cn('border-b border-border/60 px-4 py-3 last:border-0', !n.read && 'bg-accent/5')}>
              <p className={cn('text-sm', n.severity === 'danger' ? 'text-danger' : n.severity === 'warning' ? 'text-warning' : 'text-text-primary')}>{n.title}</p>
              <p className="mt-0.5 text-xs text-text-muted">{n.body}</p>
              <p className="mt-1 text-[11px] text-text-muted">{formatDate(n.created_at)}</p>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
