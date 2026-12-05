import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import Decimal from 'decimal.js'
import { Pencil, PiggyBank, Plus, Trash2 } from 'lucide-react'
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
import { cn, formatDate, formatPercent, monthRange } from '@/lib/utils'
import type { Budget, BudgetStatus, Category } from '@/types'

const STATUS: Record<BudgetStatus, { label: string; tone: 'positive' | 'warning' | 'danger'; bar: string }> = {
  normal: { label: 'On track', tone: 'positive', bar: 'bg-accent' },
  approaching: { label: 'Approaching', tone: 'warning', bar: 'bg-warning' },
  exceeded: { label: 'Exceeded', tone: 'danger', bar: 'bg-danger' },
}

const schema = z
  .object({
    name: z.string().trim().min(1, 'Name the budget').max(120),
    category_id: z.string(),
    amount: z
      .string()
      .regex(/^\d{1,11}(\.\d{1,2})?$/, 'Enter an amount with up to two decimals')
      .refine((v) => Number(v) > 0, 'Amount must be more than zero'),
    period_start: z.string().min(1, 'Choose a start date'),
    period_end: z.string().min(1, 'Choose an end date'),
    thresholds: z.string().regex(/^\s*\d{1,3}(\s*,\s*\d{1,3})*\s*$/, 'Use percentages separated by commas, for example 70, 85, 100'),
  })
  .refine((v) => v.period_end >= v.period_start, { path: ['period_end'], message: 'The period must end on or after its start' })
type FormValues = z.infer<typeof schema>

export function BudgetsPage() {
  const [params, setParams] = useSearchParams()
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<Budget | null>(null)
  const [deleting, setDeleting] = useState<Budget | null>(null)
  const qc = useQueryClient()
  const { toast } = useToast()
  const budgets = useQuery({ queryKey: ['budgets'], queryFn: () => api.get<Budget[]>('/budgets') })
  const { data: categories = [] } = useQuery({ queryKey: ['categories'], queryFn: () => api.get<Category[]>('/categories') })

  useEffect(() => {
    if (params.get('new') === '1') {
      setEditing(null)
      setShowForm(true)
      const next = new URLSearchParams(params)
      next.delete('new')
      setParams(next, { replace: true })
    }
  }, [params, setParams])

  const totals = (budgets.data ?? []).reduce(
    (acc, b) => ({ budgeted: acc.budgeted.plus(b.amount), spent: acc.spent.plus(b.spent) }),
    { budgeted: new Decimal(0), spent: new Decimal(0) },
  )

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/budgets/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['budgets'] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
      setDeleting(null)
      toast('success', 'Budget deleted')
    },
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not delete the budget'),
  })

  const openNew = () => { setEditing(null); setShowForm(true) }
  const openEdit = (b: Budget) => { setEditing(b); setShowForm(true) }

  return (
    <>
      <Header title="Budgets" />
      <div className="space-y-5 p-4 md:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          {!budgets.data ? <KpiSkeleton count={2} /> : (
            <div className="grid grid-cols-2 gap-6">
              <div><p className="text-xs text-text-muted">Budgeted</p><Money value={totals.budgeted.toFixed(2)} className="text-2xl font-semibold" /></div>
              <div><p className="text-xs text-text-muted">Spent so far</p><Money value={totals.spent.toFixed(2)} className="text-2xl font-semibold" /></div>
            </div>
          )}
          <Button onClick={openNew}><Plus size={16} /> New budget</Button>
        </div>

        {budgets.error ? <ErrorState message="Could not load budgets." onRetry={() => budgets.refetch()} /> : budgets.isLoading ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"><Card><ListSkeleton rows={2} /></Card></div>
        ) : budgets.data?.length === 0 ? (
          <Card>
            <EmptyState icon={PiggyBank} title="No budgets yet" body="Set a monthly limit for a category. Spending is measured as expenses minus refunds, so a refund reduces what you've spent."
              action={<Button size="sm" onClick={openNew}>Create a budget</Button>} />
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {budgets.data?.map((b) => {
              const s = STATUS[b.status]
              const pct = Math.min(Number(b.utilization_pct), 100)
              const over = new Decimal(b.remaining).isNegative()
              return (
                <Card key={b.id} className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-text-primary">{b.name}</p>
                      <p className="truncate text-xs text-text-muted">{b.category_name ?? 'All spending'} · {formatDate(b.period_start)} – {formatDate(b.period_end)}</p>
                    </div>
                    <Badge tone={s.tone}>{s.label}</Badge>
                  </div>
                  <div className="mt-4 flex items-baseline justify-between gap-2">
                    <Money value={b.spent} className="text-xl font-semibold" />
                    <span className="text-xs text-text-muted">of <Money value={b.amount} /></span>
                  </div>
                  <div role="progressbar" aria-label={`${b.name} usage`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}
                    className="mt-3 h-2 overflow-hidden rounded-full bg-bg-elevated">
                    <div className={cn('h-full rounded-full transition-[width] duration-500', s.bar)} style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-text-muted">
                    <span>{formatPercent(b.utilization_pct)} used</span>
                    <span>{over ? 'Over by ' : 'Left '}<Money value={b.remaining.replace('-', '')} tone={over ? 'negative' : 'muted'} /></span>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-3">
                    <span className="text-xs text-text-muted">Alerts at {b.alert_thresholds.join('%, ')}%</span>
                    <div className="flex gap-1">
                      <button type="button" aria-label={`Edit ${b.name}`} onClick={() => openEdit(b)} className="rounded-lg p-1.5 text-text-muted hover:bg-bg-elevated hover:text-text-primary"><Pencil size={15} /></button>
                      <button type="button" aria-label={`Delete ${b.name}`} onClick={() => setDeleting(b)} className="rounded-lg p-1.5 text-text-muted hover:bg-danger/10 hover:text-danger"><Trash2 size={15} /></button>
                    </div>
                  </div>
                </Card>
              )
            })}
          </div>
        )}
      </div>

      <Modal open={showForm} onClose={() => setShowForm(false)} title={editing ? 'Edit budget' : 'New budget'}>
        {showForm && <BudgetForm key={editing?.id ?? 'new'} budget={editing} categories={categories} onDone={() => setShowForm(false)} />}
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title={`Delete ${deleting?.name ?? 'budget'}?`}
        message="The budget goes away. Your transactions are not changed."
        confirmLabel="Delete budget"
        busy={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
        onCancel={() => setDeleting(null)}
      />
    </>
  )
}

function BudgetForm({ budget, categories, onDone }: { budget: Budget | null; categories: Category[]; onDone: () => void }) {
  const qc = useQueryClient()
  const { toast } = useToast()
  const range = monthRange()
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: budget
      ? {
          name: budget.name,
          category_id: budget.category_id ?? '',
          amount: budget.amount,
          period_start: budget.period_start,
          period_end: budget.period_end,
          thresholds: budget.alert_thresholds.join(', '),
        }
      : { name: '', category_id: '', amount: '', period_start: range.start, period_end: range.end, thresholds: '70, 85, 100' },
  })
  const save = useMutation({
    mutationFn: (v: FormValues) => {
      const body = {
        name: v.name,
        category_id: v.category_id || null,
        amount: v.amount,
        period_start: v.period_start,
        period_end: v.period_end,
        alert_thresholds: v.thresholds.split(',').map((t) => Number(t.trim())),
      }
      return budget ? api.put<Budget>(`/budgets/${budget.id}`, body) : api.post<Budget>('/budgets', body)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['budgets'] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
      toast('success', budget ? 'Budget updated' : 'Budget created')
      onDone()
    },
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not save the budget'),
  })
  const errors = form.formState.errors
  const categoryOptions = [{ value: '', label: 'All spending' }, ...categories.filter((c) => c.type === 'expense').map((c) => ({ value: c.id, label: c.name }))]

  return (
    <form noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))} className="space-y-4">
      <Input label="Budget name" {...form.register('name')} error={errors.name?.message} />
      <Select label="Category" options={categoryOptions} {...form.register('category_id')} />
      <Input label="Limit (₹)" inputMode="decimal" {...form.register('amount')} error={errors.amount?.message} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Period start" type="date" {...form.register('period_start')} error={errors.period_start?.message} />
        <Input label="Period end" type="date" {...form.register('period_end')} error={errors.period_end?.message} />
      </div>
      <Input label="Alert thresholds (%)" {...form.register('thresholds')} error={errors.thresholds?.message} />
      <p className="text-xs text-text-muted">Each threshold alerts once per period. Spending is expenses minus refunds in the period, never below zero.</p>
      <div className="flex justify-end gap-3 pt-2">
        <Button variant="ghost" type="button" onClick={onDone}>Cancel</Button>
        <Button type="submit" loading={save.isPending}>{budget ? 'Save changes' : 'Create budget'}</Button>
      </div>
    </form>
  )
}
