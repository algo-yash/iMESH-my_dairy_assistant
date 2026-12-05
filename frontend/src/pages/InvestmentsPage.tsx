import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import Decimal from 'decimal.js'
import { Pencil, Plus, RefreshCw, Trash2, TrendingUp } from 'lucide-react'
import { Header } from '@/components/layout/Header'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Modal } from '@/components/ui/Modal'
import { Money } from '@/components/ui/Money'
import { EmptyState } from '@/components/ui/EmptyState'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useToast } from '@/components/ui/Toast'
import { KpiSkeleton, ListSkeleton } from '@/components/common/PageSkeleton'
import { ErrorState } from '@/components/common/ErrorState'
import { api, ApiError } from '@/lib/api'
import { cn, formatDate, formatPercent, todayIso } from '@/lib/utils'
import type { Holding, InvestmentSummary } from '@/types'

const ASSET_CLASSES = ['Indian Equities', 'US Equities', 'ETFs', 'Mutual Funds', 'Gold', 'Bonds', 'Fixed Deposits', 'Cryptocurrency', 'Other']
const COLORS = ['#42D392', '#8AE6B7', '#F5BC62', '#6366f1', '#ec4899', '#14b8a6', '#f97316', '#8b5cf6', '#616B63']

const money = z.string().regex(/^\d{1,11}(\.\d{1,2})?$/, 'Up to two decimals').refine((v) => Number(v) > 0, 'Must be more than zero')
const quantity = z.string().regex(/^\d{1,11}(\.\d{1,6})?$/, 'Up to six decimals').refine((v) => Number(v) > 0, 'Must be more than zero')
const holdingSchema = z.object({
  asset_name: z.string().trim().min(1, 'Name the asset').max(120),
  ticker: z.string().max(32).optional(),
  asset_class: z.string().min(1),
  quantity,
  avg_purchase_price: money,
  current_price: money,
  purchase_date: z.string().min(1, 'Choose the purchase date'),
})
type HoldingValues = z.infer<typeof holdingSchema>

export function InvestmentsPage() {
  const [params, setParams] = useSearchParams()
  const [showForm, setShowForm] = useState(false)
  const [pricing, setPricing] = useState<Holding | null>(null)
  const [deleting, setDeleting] = useState<Holding | null>(null)
  const qc = useQueryClient()
  const { toast } = useToast()
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['investments'], queryFn: () => api.get<InvestmentSummary>('/investments') })

  useEffect(() => {
    if (params.get('new') === '1') {
      setShowForm(true)
      const next = new URLSearchParams(params)
      next.delete('new')
      setParams(next, { replace: true })
    }
  }, [params, setParams])

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['investments'] })
    qc.invalidateQueries({ queryKey: ['dashboard'] })
  }

  const refresh = useMutation({
    mutationFn: () => api.post<{ provider: string; updated: number; message: string }>('/investments/refresh-prices'),
    onSuccess: (r) => { invalidate(); toast(r.updated > 0 ? 'success' : 'info', r.message) },
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not refresh prices'),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/investments/${id}`),
    onSuccess: () => { invalidate(); setDeleting(null); toast('success', 'Holding removed') },
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not remove the holding'),
  })

  const allocation = useMemo(() => {
    if (!data) return []
    const total = new Decimal(data.portfolio_value)
    const groups = new Map<string, Decimal>()
    for (const h of data.holdings) groups.set(h.asset_class, (groups.get(h.asset_class) ?? new Decimal(0)).plus(h.current_value))
    return [...groups.entries()]
      .map(([cls, value]) => ({ cls, value, pct: total.isZero() ? 0 : Math.round(value.div(total).times(100).toNumber()) }))
      .sort((a, b) => b.value.comparedTo(a.value))
  }, [data])

  const pnlNegative = data ? new Decimal(data.unrealized_pnl).isNegative() : false

  return (
    <>
      <Header title="Investments" />
      <div className="space-y-5 p-4 md:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          {!data ? <KpiSkeleton count={3} /> : (
            <div className="grid grid-cols-2 gap-6 sm:grid-cols-3">
              <div><p className="text-xs text-text-muted">Portfolio value</p><Money value={data.portfolio_value} className="text-2xl font-semibold" /></div>
              <div><p className="text-xs text-text-muted">Invested</p><Money value={data.total_invested} tone="muted" className="text-2xl font-semibold" /></div>
              <div>
                <p className="text-xs text-text-muted">Unrealised P&amp;L</p>
                <Money value={data.unrealized_pnl} sign tone={pnlNegative ? 'negative' : 'positive'} className="text-2xl font-semibold" />
                <span className={cn('ml-2 text-xs tabular-nums', pnlNegative ? 'text-danger' : 'text-accent')}>{formatPercent(data.pnl_percentage, { sign: true })}</span>
              </div>
            </div>
          )}
          <div className="flex gap-2">
            <Button variant="secondary" loading={refresh.isPending} onClick={() => refresh.mutate()}><RefreshCw size={15} /> Refresh prices</Button>
            <Button onClick={() => setShowForm(true)}><Plus size={16} /> Add holding</Button>
          </div>
        </div>
        <p className="text-xs text-text-muted">Prices are the ones you enter. MONARCH does not invent or guess market prices. Refresh only uses a market-data provider if one is configured.</p>

        {error ? <ErrorState message="Could not load investments." onRetry={() => refetch()} /> : isLoading || !data ? <Card><ListSkeleton rows={4} /></Card> : data.holdings.length === 0 ? (
          <Card>
            <EmptyState icon={TrendingUp} title="No holdings yet" body="Add what you own with its quantity and buy price. Update the current price whenever you check it."
              action={<Button size="sm" onClick={() => setShowForm(true)}>Add your first holding</Button>} />
          </Card>
        ) : (
          <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
            <div className="space-y-3">
              {data.holdings.map((h) => {
                const negative = new Decimal(h.unrealized_pnl).isNegative()
                return (
                  <Card key={h.id} className="p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-text-primary">{h.asset_name}{h.ticker && <span className="ml-2 text-xs text-text-muted">{h.ticker}</span>}</p>
                        <p className="text-xs text-text-muted">{h.asset_class} · {h.quantity} units · bought {formatDate(h.purchase_date)}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button type="button" aria-label={`Update price of ${h.asset_name}`} onClick={() => setPricing(h)} className="rounded-lg p-1.5 text-text-muted hover:bg-bg-elevated hover:text-text-primary"><Pencil size={15} /></button>
                        <button type="button" aria-label={`Remove ${h.asset_name}`} onClick={() => setDeleting(h)} className="rounded-lg p-1.5 text-text-muted hover:bg-danger/10 hover:text-danger"><Trash2 size={15} /></button>
                      </div>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                      <div><p className="text-xs text-text-muted">Current value</p><Money value={h.current_value} className="font-semibold" /></div>
                      <div><p className="text-xs text-text-muted">Avg buy / unit</p><Money value={h.avg_purchase_price} tone="muted" /></div>
                      <div><p className="text-xs text-text-muted">Price / unit</p><Money value={h.current_price} /></div>
                      <div>
                        <p className="text-xs text-text-muted">Gain / loss</p>
                        <Money value={h.unrealized_pnl} sign tone={negative ? 'negative' : 'positive'} className="font-semibold" />
                        <span className={cn('ml-1.5 text-xs tabular-nums', negative ? 'text-danger' : 'text-accent')}>{formatPercent(h.pnl_percentage, { sign: true })}</span>
                      </div>
                    </div>
                    <p className="mt-3 text-xs text-text-muted">
                      {h.price_source === 'manual' ? 'Manual price' : h.price_source} {h.price_updated_at ? `· updated ${formatDate(h.price_updated_at)}` : ''}
                    </p>
                  </Card>
                )
              })}
            </div>

            <Card className="h-fit">
              <CardHeader><CardTitle className="text-text-primary">Allocation</CardTitle></CardHeader>
              <ul className="space-y-3">
                {allocation.map((a, i) => (
                  <li key={a.cls}>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="text-text-secondary">{a.cls}</span>
                      <span className="tabular-nums text-text-muted">{a.pct}%</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-bg-elevated">
                      <div className="h-full rounded-full" style={{ width: `${a.pct}%`, backgroundColor: COLORS[i % COLORS.length] }} />
                    </div>
                    <Money value={a.value.toFixed(2)} tone="muted" className="mt-1 block text-xs" />
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        )}
      </div>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="Add holding">
        {showForm && <HoldingForm onDone={() => { setShowForm(false); invalidate(); toast('success', 'Holding added') }} />}
      </Modal>
      <Modal open={!!pricing} onClose={() => setPricing(null)} title={`Update price · ${pricing?.asset_name ?? ''}`} size="sm">
        {pricing && <PriceForm holding={pricing} onDone={() => { setPricing(null); invalidate(); toast('success', 'Price updated') }} />}
      </Modal>
      <ConfirmDialog
        open={!!deleting}
        title={`Remove ${deleting?.asset_name ?? 'holding'}?`}
        message="The holding and its history are deleted. This does not create or change any cash transactions."
        confirmLabel="Remove holding"
        busy={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
        onCancel={() => setDeleting(null)}
      />
    </>
  )
}

function HoldingForm({ onDone }: { onDone: () => void }) {
  const form = useForm<HoldingValues>({
    resolver: zodResolver(holdingSchema),
    defaultValues: { asset_name: '', ticker: '', asset_class: 'Indian Equities', quantity: '', avg_purchase_price: '', current_price: '', purchase_date: todayIso() },
  })
  const { toast } = useToast()
  const create = useMutation({
    mutationFn: (v: HoldingValues) => api.post('/investments', {
      asset_name: v.asset_name,
      ticker: v.ticker?.trim() || null,
      asset_class: v.asset_class,
      quantity: v.quantity,
      avg_purchase_price: v.avg_purchase_price,
      current_price: v.current_price,
      purchase_date: v.purchase_date,
    }),
    onSuccess: onDone,
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not add the holding'),
  })
  const errors = form.formState.errors
  return (
    <form noValidate onSubmit={form.handleSubmit((v) => create.mutate(v))} className="space-y-4">
      <Input label="Asset name" {...form.register('asset_name')} error={errors.asset_name?.message} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Ticker (optional)" {...form.register('ticker')} />
        <Select label="Asset class" options={ASSET_CLASSES.map((c) => ({ value: c, label: c }))} {...form.register('asset_class')} />
        <Input label="Quantity" inputMode="decimal" {...form.register('quantity')} error={errors.quantity?.message} />
        <Input label="Purchase date" type="date" {...form.register('purchase_date')} error={errors.purchase_date?.message} />
        <Input label="Avg buy price / unit (₹)" inputMode="decimal" {...form.register('avg_purchase_price')} error={errors.avg_purchase_price?.message} />
        <Input label="Current price / unit (₹)" inputMode="decimal" {...form.register('current_price')} error={errors.current_price?.message} />
      </div>
      <div className="flex justify-end gap-3 pt-2">
        <Button variant="ghost" type="button" onClick={onDone}>Cancel</Button>
        <Button type="submit" loading={create.isPending}>Add holding</Button>
      </div>
    </form>
  )
}

function PriceForm({ holding, onDone }: { holding: Holding; onDone: () => void }) {
  const form = useForm<{ current_price: string }>({
    resolver: zodResolver(z.object({ current_price: money })),
    defaultValues: { current_price: holding.current_price },
  })
  const { toast } = useToast()
  const save = useMutation({
    mutationFn: (v: { current_price: string }) => api.patch(`/investments/${holding.id}/price`, { current_price: v.current_price }),
    onSuccess: onDone,
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not update the price'),
  })
  return (
    <form noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))} className="space-y-4">
      <Input label="Current price per unit (₹)" inputMode="decimal" {...form.register('current_price')} error={form.formState.errors.current_price?.message} />
      <p className="text-xs text-text-muted">Enter the price you checked and the date is recorded. Old prices stay in the holding history.</p>
      <div className="flex justify-end gap-3">
        <Button variant="ghost" type="button" onClick={onDone}>Cancel</Button>
        <Button type="submit" loading={save.isPending}>Save price</Button>
      </div>
    </form>
  )
}
