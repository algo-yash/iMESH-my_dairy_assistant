import { cn, formatINR } from '@/lib/utils'

type Tone = 'default' | 'positive' | 'negative' | 'muted'

const tones: Record<Tone, string> = {
  default: 'text-text-primary',
  positive: 'text-accent',
  negative: 'text-danger',
  muted: 'text-text-secondary',
}

export function Money({ value, tone = 'default', sign = false, className }: { value: string | null | undefined; tone?: Tone; sign?: boolean; className?: string }) {
  return <span className={cn('tabular-nums', tones[tone], className)}>{formatINR(value, { sign })}</span>
}
