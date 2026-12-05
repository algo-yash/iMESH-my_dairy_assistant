import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { CheckCheck, Pause, Pencil, Play, Plus, Repeat, Trash2 } from 'lucide-react'
import { Header } from '@/components/layout/Header'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Modal } from '@/components/ui/Modal'
import { Money } from '@/components/ui/Money'
import { Badge } from '@/components/ui/Badge'
import { EmptyState } from '@/components/ui/EmptyState'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useToast } from '@/components/ui/Toast'
import { KpiSkeleton, ListSkeleton } from '@/components/common/PageSkeleton'
import { ErrorState } from '@/components/common/ErrorState'
import { api, ApiError } from '@/lib/api'
import { formatDate, todayIso } from '@/lib/utils'
import type { Account, Category, Subscription, SubscriptionSummary } from '@/types'

const FREQUENCIES = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'half_yearly', label: 'Half-yearly' },
  { value: 'annually', label: 'Yearly' },
]
const FREQ_LABEL: Record<string, string> = Object.fromEntries(FREQUENCIES.map((f) => [f.value, f.label]))
const STATUS_TONE = { active: 'positive', paused: 'warning', cancelled: 'neutral' } as const

const schema = z.object({
  name: z.string().trim().min(1, 'Name the subscription').max(120),
  amount: z.string().regex(/^\d{1,11}(\.\d{1,2})?$/, 'Enter an amount with up to two decimals').refine((v) => Number(v) > 0, 'Must be more than zero'),
  frequency: z.enum(['weekly', 'monthly', 'quarterly', 'half_yearly', 'annually']),
  next_payment_date: z.string().min(1, 'Choose the next payment date'),
  account_id: z.string().min(1, 'Choose the account the payment comes from'),
  category_id: z.string(),
})
type FormValues = z.infer<typeof schema>

export function SubscriptionsPage() {
  const [params, setParams] = useSearchParams()
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<Subscription | null>(null)
  const [paying, setPaying] = useState<Subscription | null>(null)
  const [deleting, setDeleting] = useState<Subscription | null>(null)
  const qc = useQueryClient()
  const { toast } = useToast()
  const subs = useQuery({ queryKey: ['subscriptions'], queryFn: () => api.get<SubscriptionSummary>('/subscriptions') })

  useEffect(() => {
    if (params.get('new') === '1') {
      setEditing(null)
      setShowForm(true)
      const next = new URLSearchParams(params)
      next.delete('new')
      setParams(next, { replace: true })
    }
  }, [params, setParams])

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['subscriptions'] })
    qc.invalidateQueries({ queryKey: ['dashboard'] })
    qc.invalidateQueries({ queryKey: ['transactions'] })
    qc.invalidateQueries({ queryKey: ['accounts'] })
  }

  const markPaid = useMutation({
    mutationFn: (s: Subscription) => api.post(`/subscriptions/${s.id}/mark-paid`, { due_date: s.next_payment_date }),
    onSuccess: () => { invalidate(); setPaying(null); toast('success', 'Payment recorded and the next date moved on') },
    onError: (e: unknown) => {
      invalidate()
      setPaying(null)
      if (e instanceof ApiError && e.status === 409) toast('info', 'This bill was already recorded. The list is up to date.')
      else toast('error', e instanceof ApiError ? e.message : 'Could not record the payment')
    },
  })

  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'active' | 'paused' | 'cancelled' }) => api.post(`/subscriptions/${id}/status?status=${status}`),
    onSuccess: (_r, v) => { invalidate(); toast('success', v.status === 'active' ? 'Subscription resumed' : v.status === 'paused' ? 'Subscription paused' : 'Subscription cancelled') },
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not change the status'),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/subscriptions/${id}`),
    onSuccess: () => { invalidate(); setDeleting(null); toast('success', 'Subscription deleted. Past payments are kept.') },
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not delete the subscription'),
  })

  const openNew = () => { setEditing(null); setShowForm(true) }
  const openEdit = (s: Subscription) => { setEditing(s); setShowForm(true) }

  return (
    <>
      <Header title="Subscriptions" />
      <div className="space-y-5 p-4 md:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          {!subs.data ? <KpiSkeleton count={3} /> : (
            <div className="grid grid-cols-3 gap-6">
              <div><p className="text-xs text-text-muted">Monthly</p><Money value={subs.data.monthly_total} className="text-2xl font-semibold" /></div>
              <div><p className="text-xs text-text-muted">Yearly</p><Money value={subs.data.annual_total} tone="muted" className="text-2xl font-semibold" /></div>
              <div><p className="text-xs text-text-muted">Active</p><p className="text-2xl font-semibold tabular-nums">{subs.data.active_count}</p></div>
            </div>
          )}
          <Button onClick={openNew}><Plus size={16} /> Add subscription</Button>
        </div>

        {subs.error ? <ErrorState message="Could not load subscriptions." onRetry={() => subs.refetch()} /> : subs.isLoading ? (
          <Card><ListSkeleton rows={4} /></Card>
        ) : subs.data?.items.length === 0 ? (
          <Card>
            <EmptyState icon={Repeat} title="No subscriptions yet" body="Add recurring bills and streaming services. Marking one paid records the expense once and moves the next date forward."
              action={<Button size="sm" onClick={openNew}>Add a subscription</Button>} />
          </Card>
        ) : (
          <Card className="divide-y divide-border/60 p-0">
            {subs.data?.items.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-4 sm:px-5">
                <div className="min-w-[180px] flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate font-medium text-text-primary">{s.name}</p>
                    <Badge tone={STATUS_TONE[s.status]}>{s.status}</Badge>
                  </div>
                  <p className="text-xs text-text-muted">{FREQ_LABEL[s.frequency]} · {s.account_name}{s.category_name ? ` · ${s.category_name}` : ''}</p>
                </div>
                <div className="text-right">
                  <Money value={s.amount} className="font-semibold" />
                  <p className="text-xs text-text-muted">next {formatDate(s.next_payment_date)}</p>
                </div>
                <div className="flex items-center gap-1">
                  {s.status === 'active' && (
                    <Button size="sm" variant="secondary" onClick={() => setPaying(s)}><CheckCheck size={14} /> Mark paid</Button>
                  )}
                  {s.status !== 'cancelled' && (
                    <button type="button" aria-label={`${s.status === 'active' ? 'Pause' : 'Resume'} ${s.name}`}
                      onClick={() => setStatus.mutate({ id: s.id, status: s.status === 'active' ? 'paused' : 'active' })}
                      className="rounded-lg p-1.5 text-text-muted hover:bg-bg-elevated hover:text-text-primary">
                      {s.status === 'active' ? <Pause size={15} /> : <Play size={15} />}
                    </button>
                  )}
                  <button type="button" aria-label={`Edit ${s.name}`} onClick={() => openEdit(s)} className="rounded-lg p-1.5 text-text-muted hover:bg-bg-elevated hover:text-text-primary"><Pencil size={15} /></button>
                  <button type="button" aria-label={`Delete ${s.name}`} onClick={() => setDeleting(s)} className="rounded-lg p-1.5 text-text-muted hover:bg-danger/10 hover:text-danger"><Trash2 size={15} /></button>
                </div>
              </div>
            ))}
          </Card>
        )}
      </div>

      <Modal open={showForm} onClose={() => setShowForm(false)} title={editing ? 'Edit subscription' : 'New subscription'}>
        {showForm && <SubscriptionForm key={editing?.id ?? 'new'} sub={editing} onDone={() => { setShowForm(false); invalidate(); toast('success', editing ? 'Subscription updated' : 'Subscription added') }} />}
      </Modal>

      <ConfirmDialog
        open={!!paying}
        title={`Record ${paying?.name ?? ''} payment?`}
        message={paying ? `This records a ₹${paying.amount} expense on ${paying.account_name} dated ${formatDate(paying.next_payment_date)} and moves the next payment forward. Pressing it again for the same date won't record a second payment.` : ''}
        confirmLabel="Record payment"
        destructive={false}
        busy={markPaid.isPending}
        onConfirm={() => paying && markPaid.mutate(paying)}
        onCancel={() => setPaying(null)}
      />
      <ConfirmDialog
        open={!!deleting}
        title={`Delete ${deleting?.name ?? 'subscription'}?`}
        message="The subscription stops and its schedule is removed. Expenses already recorded from it stay in your transactions."
        confirmLabel="Delete subscription"
        busy={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
        onCancel={() => setDeleting(null)}
      />
    </>
  )
}

function SubscriptionForm({ sub, onDone }: { sub: Subscription | null; onDone: () => void }) {
  const { toast } = useToast()
  const { data: accounts = [] } = useQuery({ queryKey: ['accounts'], queryFn: () => api.get<Account[]>('/accounts') })
  const { data: categories = [] } = useQuery({ queryKey: ['categories'], queryFn: () => api.get<Category[]>('/categories') })
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: sub
      ? { name: sub.name, amount: sub.amount, frequency: sub.frequency, next_payment_date: sub.next_payment_date, account_id: sub.account_id, category_id: sub.category_id ?? '' }
      : { name: '', amount: '', frequency: 'monthly', next_payment_date: todayIso(), account_id: '', category_id: '' },
  })
  const save = useMutation({
    mutationFn: (v: FormValues) => {
      const body = {
        name: v.name,
        amount: v.amount,
        frequency: v.frequency,
        next_payment_date: v.next_payment_date,
        account_id: v.account_id,
        category_id: v.category_id || null,
      }
      return sub ? api.put(`/subscriptions/${sub.id}`, body) : api.post('/subscriptions', body)
    },
    onSuccess: onDone,
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not save the subscription'),
  })
  const errors = form.formState.errors
  const accountOptions = [{ value: '', label: 'Choose an account' }, ...accounts.filter((a) => !a.is_archived).map((a) => ({ value: a.id, label: a.name }))]
  const categoryOptions = [{ value: '', label: 'No category' }, ...categories.filter((c) => c.type === 'expense').map((c) => ({ value: c.id, label: c.name }))]
  return (
    <form noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))} className="space-y-4">
      <Input label="Name" placeholder="e.g. Streaming, Internet, Gym" {...form.register('name')} error={errors.name?.message} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Amount per payment (₹)" inputMode="decimal" {...form.register('amount')} error={errors.amount?.message} />
        <Select label="Frequency" options={FREQUENCIES} {...form.register('frequency')} />
        <Input label="Next payment date" type="date" {...form.register('next_payment_date')} error={errors.next_payment_date?.message} />
        <Select label="Paid from" options={accountOptions} {...form.register('account_id')} error={errors.account_id?.message} />
      </div>
      <Select label="Category (optional)" options={categoryOptions} {...form.register('category_id')} />
      <div className="flex justify-end gap-3 pt-2">
        <Button variant="ghost" type="button" onClick={onDone}>Cancel</Button>
        <Button type="submit" loading={save.isPending}>{sub ? 'Save changes' : 'Add subscription'}</Button>
      </div>
    </form>
  )
}
