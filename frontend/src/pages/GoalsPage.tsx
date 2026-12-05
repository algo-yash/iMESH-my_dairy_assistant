import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ArrowDownCircle, ArrowUpCircle, Plus, Target, Trash2 } from 'lucide-react'
import { Header } from '@/components/layout/Header'
import { Card } from '@/components/ui/Card'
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
import type { Account, Goal } from '@/types'

const amount = z.string().regex(/^\d{1,11}(\.\d{1,2})?$/, 'Enter an amount with up to two decimals')
const positiveAmount = amount.refine((v) => Number(v) > 0, 'Must be more than zero')
const goalSchema = z.object({
  name: z.string().trim().min(1, 'Name the goal').max(120),
  target_amount: positiveAmount,
  current_amount: amount,
  target_date: z.string().min(1, 'Choose a target date'),
  account_id: z.string(),
  notes: z.string().max(1000).optional(),
})
type GoalValues = z.infer<typeof goalSchema>

type Movement = { goal: Goal; mode: 'contribute' | 'withdraw' }

export function GoalsPage() {
  const [params, setParams] = useSearchParams()
  const [showForm, setShowForm] = useState(false)
  const [movement, setMovement] = useState<Movement | null>(null)
  const [deleting, setDeleting] = useState<Goal | null>(null)
  const qc = useQueryClient()
  const { toast } = useToast()
  const goals = useQuery({ queryKey: ['goals'], queryFn: () => api.get<Goal[]>('/goals') })

  useEffect(() => {
    if (params.get('new') === '1') {
      setShowForm(true)
      const next = new URLSearchParams(params)
      next.delete('new')
      setParams(next, { replace: true })
    }
  }, [params, setParams])

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['goals'] })
    qc.invalidateQueries({ queryKey: ['dashboard'] })
  }

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/goals/${id}`),
    onSuccess: () => { invalidate(); setDeleting(null); toast('success', 'Goal deleted. Money in it stays in its account.') },
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not delete the goal'),
  })

  return (
    <>
      <Header title="Goals" />
      <div className="space-y-5 p-4 md:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <p className="max-w-xl text-xs text-text-muted">
            Goals are earmarks. Contributions and withdrawals only track what you've set aside. They never move money between accounts, change balances or change net worth.
          </p>
          <Button onClick={() => setShowForm(true)}><Plus size={16} /> New goal</Button>
        </div>

        {goals.error ? <ErrorState message="Could not load goals." onRetry={() => goals.refetch()} /> : goals.isLoading ? (
          <div className="grid gap-4 md:grid-cols-2"><KpiSkeleton count={2} /><Card className="md:col-span-2"><ListSkeleton rows={2} /></Card></div>
        ) : goals.data?.length === 0 ? (
          <Card>
            <EmptyState icon={Target} title="No goals yet" body="Name something you're saving for, set a target and a date. MONARCH shows how much to set aside each month."
              action={<Button size="sm" onClick={() => setShowForm(true)}>Create a goal</Button>} />
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {goals.data?.map((g) => {
              const pct = Math.min(Number(g.progress_percentage), 100)
              const reached = Number(g.remaining_amount) === 0
              return (
                <Card key={g.id} className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-text-primary">{g.name}</p>
                      <p className="text-xs text-text-muted">Target {formatDate(g.target_date)}</p>
                    </div>
                    <span className={cn('rounded-md px-2 py-0.5 text-xs font-medium', reached ? 'bg-accent/10 text-accent' : 'bg-bg-elevated text-text-secondary')}>
                      {reached ? 'Reached' : formatPercent(g.progress_percentage)}
                    </span>
                  </div>
                  <div className="mt-4 flex items-baseline justify-between gap-2">
                    <Money value={g.current_amount} className="text-xl font-semibold" />
                    <span className="text-xs text-text-muted">of <Money value={g.target_amount} /></span>
                  </div>
                  <div role="progressbar" aria-label={`${g.name} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}
                    className="mt-3 h-2 overflow-hidden rounded-full bg-bg-elevated">
                    <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${pct}%` }} />
                  </div>
                  <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
                    <div><dt className="text-text-muted">Still to save</dt><dd><Money value={g.remaining_amount} className="font-medium" /></dd></div>
                    <div><dt className="text-text-muted">Per month needed</dt><dd><Money value={reached ? '0' : g.monthly_required} className="font-medium" /></dd></div>
                    <div className="col-span-2"><dt className="text-text-muted">Estimated completion at your recent pace</dt>
                      <dd className="text-text-secondary">{reached ? 'Reached' : g.estimated_completion_date ? formatDate(g.estimated_completion_date) : 'Not enough recent saving to estimate'}</dd></div>
                  </dl>
                  <div className="mt-4 flex items-center gap-2 border-t border-border/60 pt-3">
                    <Button size="sm" variant="secondary" onClick={() => setMovement({ goal: g, mode: 'contribute' })}><ArrowDownCircle size={14} /> Set aside</Button>
                    <Button size="sm" variant="ghost" onClick={() => setMovement({ goal: g, mode: 'withdraw' })} disabled={Number(g.current_amount) === 0}><ArrowUpCircle size={14} /> Withdraw</Button>
                    <button type="button" aria-label={`Delete ${g.name}`} onClick={() => setDeleting(g)} className="ml-auto rounded-lg p-1.5 text-text-muted hover:bg-danger/10 hover:text-danger"><Trash2 size={15} /></button>
                  </div>
                </Card>
              )
            })}
          </div>
        )}
      </div>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="New goal">
        {showForm && <GoalForm onDone={() => { setShowForm(false); invalidate(); toast('success', 'Goal created') }} />}
      </Modal>
      <Modal open={!!movement} onClose={() => setMovement(null)} title={movement?.mode === 'withdraw' ? `Withdraw from ${movement.goal.name}` : `Set aside for ${movement?.goal.name ?? ''}`} size="sm">
        {movement && <MovementForm key={`${movement.goal.id}-${movement.mode}`} movement={movement} onDone={() => { setMovement(null); invalidate() }} />}
      </Modal>
      <ConfirmDialog
        open={!!deleting}
        title={`Delete ${deleting?.name ?? 'goal'}?`}
        message="The goal and its contribution history are removed. No balances change."
        confirmLabel="Delete goal"
        busy={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
        onCancel={() => setDeleting(null)}
      />
    </>
  )
}

function GoalForm({ onDone }: { onDone: () => void }) {
  const { toast } = useToast()
  const { data: accounts = [] } = useQuery({ queryKey: ['accounts'], queryFn: () => api.get<Account[]>('/accounts') })
  const form = useForm<GoalValues>({
    resolver: zodResolver(goalSchema),
    defaultValues: { name: '', target_amount: '', current_amount: '0', target_date: todayIso(), account_id: '', notes: '' },
  })
  const create = useMutation({
    mutationFn: (v: GoalValues) => api.post('/goals', {
      name: v.name,
      target_amount: v.target_amount,
      current_amount: v.current_amount,
      target_date: v.target_date,
      account_id: v.account_id || null,
      notes: v.notes?.trim() || null,
    }),
    onSuccess: onDone,
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not create the goal'),
  })
  const errors = form.formState.errors
  const accountOptions = [{ value: '', label: 'No linked account' }, ...accounts.filter((a) => !a.is_archived).map((a) => ({ value: a.id, label: a.name }))]
  return (
    <form noValidate onSubmit={form.handleSubmit((v) => create.mutate(v))} className="space-y-4">
      <Input label="Goal name" placeholder="e.g. Goa trip, Emergency fund" {...form.register('name')} error={errors.name?.message} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Target (₹)" inputMode="decimal" {...form.register('target_amount')} error={errors.target_amount?.message} />
        <Input label="Already saved (₹)" inputMode="decimal" {...form.register('current_amount')} error={errors.current_amount?.message} />
        <Input label="Target date" type="date" {...form.register('target_date')} error={errors.target_date?.message} />
        <Select label="Linked account (optional)" options={accountOptions} {...form.register('account_id')} />
      </div>
      <Input label="Notes (optional)" {...form.register('notes')} />
      <div className="flex justify-end gap-3 pt-2">
        <Button variant="ghost" type="button" onClick={onDone}>Cancel</Button>
        <Button type="submit" loading={create.isPending}>Create goal</Button>
      </div>
    </form>
  )
}

function MovementForm({ movement, onDone }: { movement: Movement; onDone: () => void }) {
  const { toast } = useToast()
  const schema = z.object({ amount: positiveAmount, note: z.string().max(300).optional() })
  const form = useForm<{ amount: string; note?: string }>({ resolver: zodResolver(schema), defaultValues: { amount: '', note: '' } })
  const save = useMutation({
    mutationFn: (v: { amount: string; note?: string }) =>
      api.post(`/goals/${movement.goal.id}/${movement.mode}`, { amount: v.amount, note: v.note?.trim() || null }),
    onSuccess: () => { toast('success', movement.mode === 'withdraw' ? 'Withdrawn from the goal' : 'Set aside for the goal'); onDone() },
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not save this movement'),
  })
  return (
    <form noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))} className="space-y-4">
      <Input label="Amount (₹)" inputMode="decimal" {...form.register('amount')} error={form.formState.errors.amount?.message} />
      <Input label="Note (optional)" {...form.register('note')} />
      <p className="text-xs text-text-muted">
        {movement.mode === 'withdraw' ? 'You can withdraw up to the amount currently set aside.' : 'This only earmarks money. Your account balance is not changed.'}
      </p>
      <div className="flex justify-end gap-3">
        <Button variant="ghost" type="button" onClick={onDone}>Cancel</Button>
        <Button type="submit" loading={save.isPending}>{movement.mode === 'withdraw' ? 'Withdraw' : 'Set aside'}</Button>
      </div>
    </form>
  )
}
