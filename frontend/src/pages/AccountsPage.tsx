import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Archive, Plus, Wallet, X } from 'lucide-react'
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Header } from '@/components/layout/Header'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Modal } from '@/components/ui/Modal'
import { Money } from '@/components/ui/Money'
import { Badge } from '@/components/ui/Badge'
import { EmptyState } from '@/components/ui/EmptyState'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useToast } from '@/components/ui/Toast'
import { ListSkeleton, KpiSkeleton } from '@/components/common/PageSkeleton'
import { ErrorState } from '@/components/common/ErrorState'
import { api, ApiError } from '@/lib/api'
import { formatDate, formatINR } from '@/lib/utils'
import type { Account, Adjustment, Transaction } from '@/types'

const ACCOUNT_TYPES = [
  { value: 'savings_bank', label: 'Savings bank account' },
  { value: 'current', label: 'Current account' },
  { value: 'cash', label: 'Cash' },
  { value: 'credit_card', label: 'Credit card' },
  { value: 'fixed_deposit', label: 'Fixed deposit' },
  { value: 'savings', label: 'Savings account' },
  { value: 'investment', label: 'Investment account' },
  { value: 'other', label: 'Other' },
]
const COLORS = ['#42D392', '#6366f1', '#f97316', '#ec4899', '#14b8a6', '#F5BC62', '#8b5cf6', '#FF6565']
const LABEL: Record<string, string> = Object.fromEntries(ACCOUNT_TYPES.map((t) => [t.value, t.label]))

const schema = z.object({
  name: z.string().trim().min(1, 'Give the account a name').max(120),
  institution: z.string().max(120).optional(),
  account_type: z.string().min(1),
  opening_balance: z.string().regex(/^-?\d{1,11}(\.\d{1,2})?$/, 'Enter an amount with up to two decimals'),
  color: z.string(),
  account_alias: z.string().max(40).optional(),
})
type AccountFormValues = z.infer<typeof schema>

export function AccountsPage() {
  const [params, setParams] = useSearchParams()
  const [showAdd, setShowAdd] = useState(false)
  const [archiving, setArchiving] = useState<Account | null>(null)
  const selectedId = params.get('account')
  const qc = useQueryClient()
  const { toast } = useToast()
  const { data: accounts, isLoading, error, refetch } = useQuery({ queryKey: ['accounts'], queryFn: () => api.get<Account[]>('/accounts') })

  useEffect(() => {
    if (params.get('new') === '1') {
      setShowAdd(true)
      const next = new URLSearchParams(params)
      next.delete('new')
      setParams(next, { replace: true })
    }
  }, [params, setParams])

  const total = accounts?.reduce((sum, a) => sum + Number(a.current_balance), 0) ?? 0
  const liquid = accounts?.filter((a) => ['savings_bank', 'current', 'cash', 'savings'].includes(a.account_type))
  const liquidTotal = liquid?.reduce((sum, a) => sum + Number(a.current_balance), 0) ?? 0
  void total

  const archive = useMutation({
    mutationFn: (id: string) => api.post(`/accounts/${id}/archive`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['accounts'] }); setArchiving(null); toast('success', 'Account archived. Its history is kept.') },
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not archive'),
  })

  const select = (id: string | null) => {
    const next = new URLSearchParams(params)
    if (id) next.set('account', id)
    else next.delete('account')
    setParams(next, { replace: true })
  }

  return (
    <>
      <Header title="Accounts" />
      <div className="space-y-5 p-4 md:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          {!accounts ? <KpiSkeleton count={2} /> : (
            <div className="grid grid-cols-2 gap-6">
              <div><p className="text-xs text-text-muted">Liquid balance</p><Money value={String(liquidTotal)} className="text-2xl font-semibold" /></div>
              <div><p className="text-xs text-text-muted">All accounts, net</p><Money value={String(total)} className="text-2xl font-semibold" /></div>
            </div>
          )}
          <Button onClick={() => setShowAdd(true)}><Plus size={16} /> Add account</Button>
        </div>

        {error ? <ErrorState message="Could not load accounts." onRetry={() => refetch()} /> : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {isLoading ? <Card><ListSkeleton rows={2} /></Card> : accounts?.length === 0 ? (
              <Card className="md:col-span-2 xl:col-span-3">
                <EmptyState icon={Wallet} title="No accounts yet" body="Add the bank accounts, cards and wallets you want to track. Balances are calculated from the ledger."
                  action={<Button size="sm" onClick={() => setShowAdd(true)}>Add your first account</Button>} />
              </Card>
            ) : accounts?.map((acc) => (
              <button key={acc.id} type="button" onClick={() => select(acc.id)} aria-label={`Open ${acc.name}`}
                className="group rounded-xl border border-border bg-bg-card p-5 text-left transition-colors hover:border-border-hover">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold" style={{ backgroundColor: `${acc.color}22`, color: acc.color }}>{acc.name.charAt(0)}</span>
                    <div className="min-w-0">
                      <p className="truncate font-medium text-text-primary">{acc.name}</p>
                      <p className="truncate text-xs text-text-muted">{LABEL[acc.account_type]}{acc.institution ? ` · ${acc.institution}` : ''}</p>
                    </div>
                  </div>
                  {acc.account_type === 'credit_card' && <Badge tone="warning">Liability</Badge>}
                </div>
                <Money value={acc.current_balance} tone={Number(acc.current_balance) < 0 ? 'negative' : 'default'} className="mt-5 block text-2xl font-semibold tracking-tight" />
              </button>
            ))}
          </div>
        )}
      </div>

      <AccountDrawer accountId={selectedId} onClose={() => select(null)} onArchive={(a) => setArchiving(a)} accounts={accounts ?? []} />

      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="Add account">
        {showAdd && <AccountForm onDone={() => setShowAdd(false)} />}
      </Modal>

      <ConfirmDialog
        open={!!archiving}
        title={`Archive ${archiving?.name ?? 'account'}?`}
        message="Archived accounts stop accepting new transactions but keep their full history and count toward past reports. You can't archive an account with pending subscriptions."
        confirmLabel="Archive account"
        busy={archive.isPending}
        onConfirm={() => archiving && archive.mutate(archiving.id)}
        onCancel={() => setArchiving(null)}
      />
    </>
  )
}

function AccountForm({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient()
  const { toast } = useToast()
  const form = useForm<AccountFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', institution: '', account_type: 'savings_bank', opening_balance: '0', color: COLORS[0], account_alias: '' },
  })
  const create = useMutation({
    mutationFn: (v: AccountFormValues) => api.post('/accounts', {
      name: v.name, institution: v.institution ?? '', account_type: v.account_type, opening_balance: v.opening_balance,
      color: v.color, account_alias: v.account_alias || null,
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['accounts'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); toast('success', 'Account created'); onDone() },
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not create the account'),
  })
  const color = form.watch('color')
  return (
    <form noValidate onSubmit={form.handleSubmit((v) => create.mutate(v))} className="space-y-4">
      <Input label="Account name" {...form.register('name')} error={form.formState.errors.name?.message} />
      <Input label="Institution (optional)" {...form.register('institution')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Account type" options={ACCOUNT_TYPES} {...form.register('account_type')} />
        <Input label="Opening balance (₹)" inputMode="decimal" {...form.register('opening_balance')} error={form.formState.errors.opening_balance?.message} />
      </div>
      <Input label="Account number alias (optional)" placeholder="e.g. ••4821" {...form.register('account_alias')} />
      <div>
        <p className="mb-1.5 text-sm font-medium text-text-secondary">Colour</p>
        <div className="flex flex-wrap gap-2">
          {COLORS.map((c) => (
            <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={color === c} onClick={() => form.setValue('color', c)}
              className={`h-8 w-8 rounded-full transition-transform ${color === c ? 'scale-110 ring-2 ring-accent ring-offset-2 ring-offset-bg-card' : ''}`} style={{ backgroundColor: c }} />
          ))}
        </div>
      </div>
      <p className="text-xs text-text-muted">Enter balances only. MONARCH never asks for bank passwords, PINs, CVVs or OTPs.</p>
      <div className="flex justify-end gap-3 pt-2">
        <Button variant="ghost" type="button" onClick={onDone}>Cancel</Button>
        <Button type="submit" loading={create.isPending}>Create account</Button>
      </div>
    </form>
  )
}

function AccountDrawer({ accountId, onClose, onArchive, accounts }: { accountId: string | null; onClose: () => void; onArchive: (a: Account) => void; accounts: Account[] }) {
  const qc = useQueryClient()
  const { toast } = useToast()
  const [adjusting, setAdjusting] = useState(false)
  const [newBalance, setNewBalance] = useState('')
  const [reason, setReason] = useState('')
  const [adjustError, setAdjustError] = useState<string | null>(null)
  const { data, isLoading, error } = useQuery({
    queryKey: ['account-detail', accountId],
    queryFn: () => api.get<{ account: Account; month_to_date: { income: string; expenses: string }; recent_transactions: Transaction[]; balance_trend: { date: string; balance: string }[] }>(`/accounts/${accountId}`),
    enabled: !!accountId,
  })
  const { data: adjustments = [] } = useQuery({
    queryKey: ['adjustments', accountId],
    queryFn: () => api.get<Adjustment[]>(`/accounts/${accountId}/adjustments`),
    enabled: !!accountId,
  })

  const adjust = useMutation({
    mutationFn: () => api.post<Adjustment>(`/accounts/${accountId}/adjustments`, { new_balance: newBalance, reason }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['accounts'] })
      qc.invalidateQueries({ queryKey: ['account-detail', accountId] })
      qc.invalidateQueries({ queryKey: ['adjustments', accountId] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
      setAdjusting(false); setNewBalance(''); setReason(''); setAdjustError(null)
      toast('success', 'Balance corrected and recorded in the audit trail')
    },
    onError: (e: unknown) => setAdjustError(e instanceof ApiError ? e.message : 'Could not adjust the balance'),
  })

  if (!accountId) return null
  const acc = data?.account ?? accounts.find((a) => a.id === accountId)

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <aside role="dialog" aria-modal="true" aria-label="Account details" className="relative h-full w-full max-w-xl overflow-y-auto border-l border-border bg-bg-secondary p-5 md:p-6">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="truncate text-lg font-semibold text-text-primary">{acc?.name ?? 'Account'}</p>
            <p className="text-xs text-text-muted">{acc && LABEL[acc.account_type]}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-text-muted hover:bg-bg-elevated hover:text-text-primary"><X size={18} /></button>
        </div>

        {error ? <ErrorState message="Could not load this account." /> : isLoading || !data ? <ListSkeleton rows={5} /> : (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-3">
              <Card className="p-4"><p className="text-xs text-text-muted">Current</p><Money value={data.account.current_balance} tone={Number(data.account.current_balance) < 0 ? 'negative' : 'default'} className="mt-1 block text-lg font-semibold" /></Card>
              <Card className="p-4"><p className="text-xs text-text-muted">Income this month</p><Money value={data.month_to_date.income} tone="positive" className="mt-1 block text-lg font-semibold" /></Card>
              <Card className="p-4"><p className="text-xs text-text-muted">Spent this month</p><Money value={data.month_to_date.expenses} tone="negative" className="mt-1 block text-lg font-semibold" /></Card>
            </div>

            <Card>
              <CardHeader><CardTitle className="text-text-primary">Balance trend · 90 days</CardTitle></CardHeader>
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.balance_trend.map((p) => ({ ...p, v: Number(p.balance) }))} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                    <defs><linearGradient id="balGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#42D392" stopOpacity={0.3} /><stop offset="100%" stopColor="#42D392" stopOpacity={0} /></linearGradient></defs>
                    <XAxis dataKey="date" hide />
                    <YAxis hide domain={['auto', 'auto']} />
                    <Tooltip contentStyle={{ background: '#151A17', border: '1px solid #1E2621', borderRadius: 8, fontSize: 12 }} formatter={(v) => formatINR(String(v))} labelFormatter={(l) => formatDate(String(l))} />
                    <Area type="monotone" dataKey="v" stroke="#42D392" fill="url(#balGrad)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-text-primary">Manual balance correction</CardTitle>
                {!adjusting && <Button size="sm" variant="secondary" onClick={() => setAdjusting(true)}>Correct balance</Button>}
              </CardHeader>
              {adjusting ? (
                <div className="space-y-3">
                  <Input label="Actual balance from statement (₹)" inputMode="decimal" value={newBalance} onChange={(e) => setNewBalance(e.target.value)} />
                  <Input label="Reason (kept in the audit trail)" value={reason} onChange={(e) => setReason(e.target.value)} error={adjustError ?? undefined} />
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => { setAdjusting(false); setAdjustError(null) }}>Cancel</Button>
                    <Button size="sm" loading={adjust.isPending} onClick={() => {
                      if (!/^-?\d{1,11}(\.\d{1,2})?$/.test(newBalance)) return setAdjustError('Enter the balance with up to two decimals')
                      if (reason.trim().length < 3) return setAdjustError('Give a short reason, at least 3 characters')
                      adjust.mutate()
                    }}>Record correction</Button>
                  </div>
                </div>
              ) : <p className="text-xs text-text-muted">Use this when the ledger differs from your bank statement. The change is stored as a signed adjustment with before and after balances.</p>}
              {adjustments.length > 0 && (
                <ul className="mt-4 divide-y divide-border/60 text-xs">
                  {adjustments.slice(0, 5).map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 py-2">
                      <span className="text-text-muted">{formatDate(a.created_at)} · {a.reason}</span>
                      <span className={`tabular-nums ${Number(a.delta) >= 0 ? 'text-accent' : 'text-danger'}`}>{formatINR(a.delta, { sign: true })}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-text-primary">Recent activity</CardTitle></CardHeader>
              {data.recent_transactions.length === 0 ? <p className="py-4 text-center text-xs text-text-muted">No transactions on this account yet.</p> : (
                <ul className="divide-y divide-border/60">
                  {data.recent_transactions.map((tx) => (
                    <li key={tx.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0"><p className="truncate text-sm text-text-primary">{tx.description}</p><p className="text-xs text-text-muted">{formatDate(tx.date)} · {tx.transaction_type}</p></div>
                      <Money value={tx.amount} sign={tx.transaction_type !== 'transfer'} tone={tx.transaction_type === 'income' ? 'positive' : tx.transaction_type === 'expense' ? 'negative' : 'muted'} className="shrink-0 text-sm" />
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {acc && !acc.is_archived && (
              <Button variant="danger" size="sm" onClick={() => onArchive(acc)}><Archive size={14} /> Archive account</Button>
            )}
          </div>
        )}
      </aside>
    </div>
  )
}
