import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRightLeft, Copy, Download, Pencil, Plus, Receipt, Search, Trash2, Undo2 } from 'lucide-react'
import { Header } from '@/components/layout/Header'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Money } from '@/components/ui/Money'
import { Badge } from '@/components/ui/Badge'
import { Select } from '@/components/ui/Select'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { EmptyState } from '@/components/ui/EmptyState'
import { useToast } from '@/components/ui/Toast'
import { ListSkeleton } from '@/components/common/PageSkeleton'
import { ErrorState } from '@/components/common/ErrorState'
import { TransactionForm, type TransactionFormValues } from '@/components/finance/TransactionForm'
import { RefundModal } from '@/components/finance/RefundModal'
import { useActions } from '@/context/ActionsContext'
import { api, ApiError, download } from '@/lib/api'
import { formatDate } from '@/lib/utils'
import type { Account, Category, Transaction, TransactionPage } from '@/types'

const PER_PAGE = 20
const TYPES = [
  { value: '', label: 'All types' },
  { value: 'expense', label: 'Expenses' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfers' },
]

function useDebounced<T>(value: T, delay = 300): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), delay)
    return () => window.clearTimeout(t)
  }, [value, delay])
  return v
}

export function TransactionsPage() {
  const [params, setParams] = useSearchParams()
  const { openTransaction } = useActions()
  const qc = useQueryClient()
  const { toast } = useToast()

  const type = params.get('type') ?? ''
  const categoryId = params.get('category_id') ?? ''
  const accountId = params.get('account_id') ?? ''
  const dateFrom = params.get('date_from') ?? ''
  const dateTo = params.get('date_to') ?? ''
  const sort = params.get('sort') ?? 'date'
  const order = params.get('order') ?? 'desc'
  const page = Number(params.get('page') ?? 1)
  const [searchInput, setSearchInput] = useState(params.get('search') ?? '')
  const search = useDebounced(searchInput)

  const [editing, setEditing] = useState<Transaction | null>(null)
  const [refunding, setRefunding] = useState<Transaction | null>(null)
  const [deleting, setDeleting] = useState<Transaction | null>(null)

  useEffect(() => {
    if (params.get('new') === '1') {
      openTransaction({ type: 'expense' })
      const next = new URLSearchParams(params)
      next.delete('new')
      setParams(next, { replace: true })
    }
  }, [params, openTransaction, setParams])

  useEffect(() => {
    const current = params.get('search') ?? ''
    if (search === current) return
    const next = new URLSearchParams(params)
    if (search) next.set('search', search)
    else next.delete('search')
    next.delete('page')
    setParams(next, { replace: true })
  }, [search]) // eslint-disable-line react-hooks/exhaustive-deps

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    next.delete('page')
    setParams(next, { replace: true })
  }

  const query = useMemo(() => {
    const q = new URLSearchParams({ page: String(page), per_page: String(PER_PAGE), sort, order })
    if (search) q.set('search', search)
    if (type) q.set('type', type)
    if (categoryId) q.set('category_id', categoryId)
    if (accountId) q.set('account_id', accountId)
    if (dateFrom) q.set('date_from', dateFrom)
    if (dateTo) q.set('date_to', dateTo)
    return q.toString()
  }, [page, sort, order, search, type, categoryId, accountId, dateFrom, dateTo])

  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['transactions', query], queryFn: () => api.get<TransactionPage>(`/transactions?${query}`) })
  const { data: accounts = [] } = useQuery({ queryKey: ['accounts'], queryFn: () => api.get<Account[]>('/accounts') })
  const { data: categories = [] } = useQuery({ queryKey: ['categories'], queryFn: () => api.get<Category[]>('/categories') })

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['transactions'] })
    qc.invalidateQueries({ queryKey: ['dashboard'] })
    qc.invalidateQueries({ queryKey: ['accounts'] })
    qc.invalidateQueries({ queryKey: ['analytics'] })
    qc.invalidateQueries({ queryKey: ['budgets'] })
  }

  const update = useMutation({
    mutationFn: ({ id, values }: { id: string; values: TransactionFormValues }) => {
      const isTransfer = values.transaction_type === 'transfer'
      return api.patch(`/transactions/${id}`, {
        amount: values.amount.trim(),
        account_id: values.account_id,
        to_account_id: isTransfer ? values.to_account_id : undefined,
        category_id: isTransfer ? undefined : values.category_id || null,
        date: values.date,
        description: values.description.trim(),
        merchant: values.merchant?.trim() || null,
        notes: values.notes?.trim() || null,
        tags: (values.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean),
      })
    },
    onSuccess: () => { invalidate(); setEditing(null); toast('success', 'Transaction updated') },
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not update the transaction'),
  })

  const duplicate = useMutation({
    mutationFn: (id: string) => api.post(`/transactions/${id}/duplicate`),
    onSuccess: () => { invalidate(); toast('success', 'Duplicated for today') },
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not duplicate'),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/transactions/${id}`),
    onSuccess: () => { invalidate(); setDeleting(null); toast('success', 'Transaction deleted') },
    onError: (e: unknown) => { setDeleting(null); toast('error', e instanceof ApiError ? e.message : 'Could not delete') },
  })

  const exportCsv = async () => {
    const q = new URLSearchParams(query)
    q.delete('page'); q.delete('per_page'); q.delete('sort'); q.delete('order')
    try {
      await download(`/transactions/export.csv?${q.toString()}`, `monarch-transactions-${new Date().toISOString().slice(0, 10)}.csv`)
    } catch {
      toast('error', 'Export failed. Try again.')
    }
  }

  const activeFilters = [type, categoryId, accountId, dateFrom, dateTo, searchInput].filter(Boolean).length
  const clearFilters = () => { setSearchInput(''); setParams(new URLSearchParams(), { replace: true }) }
  const categoryOptions = [{ value: '', label: 'All categories' }, ...categories.map((c) => ({ value: c.id, label: `${c.name} (${c.type})` }))]
  const accountOptions = [{ value: '', label: 'All accounts' }, ...accounts.map((a) => ({ value: a.id, label: a.name }))]

  return (
    <>
      <Header title="Transactions" />
      <div className="space-y-4 p-4 md:p-6">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
          <div className="relative flex-1">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search description, merchant or notes"
              aria-label="Search transactions"
              className="h-10 w-full rounded-lg border border-border bg-bg-elevated pl-9 pr-3 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-accent/40"
            />
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:flex">
            <Select label="Type" aria-label="Transaction type" value={type} onChange={(e) => setFilter('type', e.target.value)} options={TYPES} />
            <Select label="Category" aria-label="Category" value={categoryId} onChange={(e) => setFilter('category_id', e.target.value)} options={categoryOptions} />
            <Select label="Account" aria-label="Account" value={accountId} onChange={(e) => setFilter('account_id', e.target.value)} options={accountOptions} />
            <Select label="Sort" aria-label="Sort by" value={`${sort}:${order}`} onChange={(e) => { const [s, o] = e.target.value.split(':'); const next = new URLSearchParams(params); next.set('sort', s); next.set('order', o); setParams(next, { replace: true }) }}
              options={[{ value: 'date:desc', label: 'Newest first' }, { value: 'date:asc', label: 'Oldest first' }, { value: 'amount:desc', label: 'Amount high-low' }, { value: 'amount:asc', label: 'Amount low-high' }]} />
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={exportCsv}><Download size={15} /> CSV</Button>
            <Button onClick={() => openTransaction({ type: 'expense' })}><Plus size={15} /> Add</Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="flex items-center gap-2 text-text-muted">From <input type="date" value={dateFrom} onChange={(e) => setFilter('date_from', e.target.value)} className="h-8 rounded-md border border-border bg-bg-elevated px-2 text-text-primary" aria-label="From date" /></label>
          <label className="flex items-center gap-2 text-text-muted">To <input type="date" value={dateTo} onChange={(e) => setFilter('date_to', e.target.value)} className="h-8 rounded-md border border-border bg-bg-elevated px-2 text-text-primary" aria-label="To date" /></label>
          {activeFilters > 0 && <button type="button" onClick={clearFilters} className="text-accent hover:underline">Clear {activeFilters} filter{activeFilters > 1 ? 's' : ''}</button>}
          {data && <span className="ml-auto text-text-muted">{data.total} result{data.total === 1 ? '' : 's'}</span>}
        </div>

        {error ? <ErrorState message={error instanceof ApiError ? error.message : 'Could not load transactions.'} onRetry={() => refetch()} /> : (
          <Card className="overflow-hidden p-0">
            {isLoading ? <div className="p-5"><ListSkeleton rows={6} /></div> : !data || data.items.length === 0 ? (
              <EmptyState icon={Receipt} title={activeFilters ? 'No transactions match these filters' : 'No transactions yet'}
                body={activeFilters ? 'Try widening the date range or clearing filters.' : 'Record income, expenses and transfers to build your ledger.'}
                action={activeFilters ? <Button variant="secondary" size="sm" onClick={clearFilters}>Clear filters</Button> : <Button size="sm" onClick={() => openTransaction({ type: 'expense' })}>Add a transaction</Button>} />
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-xs text-text-muted">
                        <th className="p-4 font-medium">Date</th>
                        <th className="p-4 font-medium">Description</th>
                        <th className="p-4 font-medium">Category</th>
                        <th className="p-4 font-medium">Account</th>
                        <th className="p-4 text-right font-medium">Amount</th>
                        <th className="p-4 text-right font-medium"><span className="sr-only">Actions</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.map((tx) => (
                        <tr key={tx.id} className="group border-b border-border/50 transition-colors hover:bg-bg-elevated/50">
                          <td className="whitespace-nowrap p-4 text-text-secondary">{formatDate(tx.date)}</td>
                          <td className="p-4">
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-text-primary">{tx.description}</span>
                              {tx.refund_of_id && <Badge tone="info">Refund</Badge>}
                              {tx.transaction_type === 'transfer' && <Badge tone="info">Transfer</Badge>}
                            </div>
                            {tx.merchant && <p className="text-xs text-text-muted">{tx.merchant}</p>}
                          </td>
                          <td className="p-4 text-text-secondary">{tx.category_name ?? '—'}</td>
                          <td className="p-4 text-text-secondary">
                            {tx.transaction_type === 'transfer' ? `${tx.account_name} → ${tx.counterparty_account_name ?? '—'}` : tx.account_name}
                          </td>
                          <td className="p-4 text-right">
                            <Money value={tx.amount} sign={tx.transaction_type !== 'transfer'} tone={tx.transaction_type === 'income' ? 'positive' : tx.transaction_type === 'expense' ? 'negative' : 'muted'} />
                          </td>
                          <td className="p-4">
                            <RowActions tx={tx} onEdit={() => setEditing(tx)} onDuplicate={() => duplicate.mutate(tx.id)} onRefund={() => setRefunding(tx)} onDelete={() => setDeleting(tx)} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="divide-y divide-border/60 md:hidden">
                  {data.items.map((tx) => (
                    <li key={tx.id} className="flex items-start justify-between gap-3 p-4">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-text-primary">{tx.description}</p>
                        <p className="truncate text-xs text-text-muted">{tx.transaction_type === 'transfer' ? `${tx.account_name} → ${tx.counterparty_account_name ?? '—'}` : tx.category_name ?? 'Uncategorised'} · {formatDate(tx.date)}</p>
                        <div className="mt-2"><RowActions tx={tx} onEdit={() => setEditing(tx)} onDuplicate={() => duplicate.mutate(tx.id)} onRefund={() => setRefunding(tx)} onDelete={() => setDeleting(tx)} /></div>
                      </div>
                      <Money value={tx.amount} sign={tx.transaction_type !== 'transfer'} tone={tx.transaction_type === 'income' ? 'positive' : tx.transaction_type === 'expense' ? 'negative' : 'muted'} className="shrink-0 text-sm" />
                    </li>
                  ))}
                </ul>
              </>
            )}
            {data && data.pages > 1 && (
              <div className="flex items-center justify-between border-t border-border p-4">
                <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => { const n = new URLSearchParams(params); n.set('page', String(page - 1)); setParams(n, { replace: true }) }}>Previous</Button>
                <span className="text-xs text-text-muted">Page {page} of {data.pages}</span>
                <Button variant="ghost" size="sm" disabled={page >= data.pages} onClick={() => { const n = new URLSearchParams(params); n.set('page', String(page + 1)); setParams(n, { replace: true }) }}>Next</Button>
              </div>
            )}
          </Card>
        )}
      </div>

      <Modal open={!!editing} onClose={() => setEditing(null)} title="Edit transaction" size="lg">
        {editing && (
          <TransactionForm
            accounts={accounts}
            categories={categories}
            initial={editing}
            lockType
            submitLabel="Save changes"
            submitting={update.isPending}
            onSubmit={(values) => update.mutate({ id: editing.id, values })}
            onCancel={() => setEditing(null)}
          />
        )}
      </Modal>

      <RefundModal expense={refunding && refunding.transaction_type === 'expense' ? refunding : null} onClose={() => setRefunding(null)} />

      <ConfirmDialog
        open={!!deleting}
        title="Delete this transaction?"
        message={deleting?.transaction_type === 'transfer'
          ? 'Both sides of this transfer will be removed and balances recalculated. This cannot be undone.'
          : 'Balances will be recalculated without it. This cannot be undone.'}
        confirmLabel="Delete transaction"
        busy={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
        onCancel={() => setDeleting(null)}
      />
    </>
  )
}

function RowActions({ tx, onEdit, onDuplicate, onRefund, onDelete }: { tx: Transaction; onEdit: () => void; onDuplicate: () => void; onRefund: () => void; onDelete: () => void }) {
  return (
    <div className="flex items-center justify-end gap-1 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
      <IconBtn label="Edit" onClick={onEdit}><Pencil size={14} /></IconBtn>
      <IconBtn label="Duplicate" onClick={onDuplicate}><Copy size={14} /></IconBtn>
      {tx.transaction_type === 'expense' && !tx.transfer_pair_id && <IconBtn label="Record refund" onClick={onRefund}><Undo2 size={14} /></IconBtn>}
      {tx.transaction_type === 'transfer' && <ArrowRightLeft size={14} className="mx-1 text-text-muted" aria-hidden="true" />}
      <IconBtn label="Delete" onClick={onDelete} danger><Trash2 size={14} /></IconBtn>
    </div>
  )
}

function IconBtn({ label, onClick, children, danger }: { label: string; onClick: () => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className={`rounded-md p-1.5 text-text-muted transition-colors hover:bg-bg-elevated ${danger ? 'hover:text-danger' : 'hover:text-text-primary'}`}>
      {children}
    </button>
  )
}
