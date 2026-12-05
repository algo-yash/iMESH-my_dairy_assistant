import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Lightbulb, ChevronDown } from 'lucide-react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { api } from '@/lib/api'
import type { InsightsResponse } from '@/types'
import { cn } from '@/lib/utils'

export function InsightsCard() {
  const { data, isLoading } = useQuery({ queryKey: ['insights'], queryFn: () => api.get<InsightsResponse>('/insights') })
  const [open, setOpen] = useState<number | null>(null)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base text-text-primary">Insights</CardTitle>
        <span className="text-[11px] text-text-muted">Calculated from your records</span>
      </CardHeader>
      {isLoading || !data ? (
        <div className="h-20 animate-pulse rounded-lg bg-bg-elevated" />
      ) : (
        <div className="space-y-2">
          {data.observations.map((o, i) => (
            <div key={i} className="rounded-lg border border-border/70 bg-bg-elevated/40">
              <button type="button" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}
                className="flex w-full items-start gap-3 px-3 py-2.5 text-left">
                <Lightbulb size={15} className="mt-0.5 shrink-0 text-accent" />
                <span className="flex-1 text-sm text-text-primary">{o.text}</span>
                <ChevronDown size={14} className={cn('mt-1 shrink-0 text-text-muted transition-transform', open === i && 'rotate-180')} />
              </button>
              {open === i && (
                <div className="space-y-1 border-t border-border/70 px-3 py-2.5 pl-9 text-xs text-text-muted">
                  <p><span className="text-text-secondary">Method:</span> {o.method}</p>
                  <p className="tabular-nums"><span className="text-text-secondary">Figures:</span> {Object.entries(o.figures).map(([k, v]) => `${k.replace(/_/g, ' ')} ${String(v)}`).join(' · ') || 'none'}</p>
                </div>
              )}
            </div>
          ))}
          {data.recommendations.length > 0 && (
            <div className="pt-2">
              <p className="mb-1 text-[11px] uppercase tracking-wider text-text-muted">Suggestions</p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-text-secondary">
                {data.recommendations.map((r) => <li key={r}>{r}</li>)}
              </ul>
            </div>
          )}
          <p className="pt-2 text-[11px] leading-relaxed text-text-muted">{data.disclaimer}</p>
        </div>
      )}
    </Card>
  )
}
