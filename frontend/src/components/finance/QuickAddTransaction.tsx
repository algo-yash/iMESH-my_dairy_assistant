import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Modal } from '@/components/ui/Modal'
import { useActions } from '@/context/ActionsContext'
import { useToast } from '@/components/ui/Toast'
import { api, ApiError } from '@/lib/api'
import type { Account, Category } from '@/types'
import { TransactionForm, type TransactionFormValues } from './TransactionForm'

function newIdempotencyKey(): string {
  return crypto.randomUUID()
}

export function QuickAddTransaction() {
  const { txOpen, draft, closeTransaction } = useActions()
  const qc = useQueryClient()
  const { toast } = useToast()
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey)

  const { data: accounts = [] } = useQuery({ queryKey: ['accounts'], queryFn: () => api.get<Account[]>('/accounts'), enabled: txOpen })
  const { data: categories = [] } = useQuery({ queryKey: ['categories'], queryFn: () => api.get<Category[]>('/categories'), enabled: txOpen })

  useEffect(() => {
    if (txOpen) setIdempotencyKey(newIdempotencyKey())
  }, [txOpen])

  const defaults = useMemo(
    () => ({
      transaction_type: draft?.type ?? 'expense',
      account_id: draft?.accountId ?? '',
      description: draft?.description ?? '',
      amount: draft?.amount ?? '',
    }) as Partial<TransactionFormValues>,
    [draft],
  )

  const create = useMutation({
    mutationFn: (values: TransactionFormValues) => api.post('/transactions', toPayload(values), { 'Idempotency-Key': idempotencyKey }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['dashboard'] })
      qc.invalidateQueries({ queryKey: ['transactions'] })
      qc.invalidateQueries({ queryKey: ['accounts'] })
      qc.invalidateQueries({ queryKey: ['notifications'] })
      toast('success', 'Transaction saved')
      closeTransaction()
    },
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not save the transaction'),
  })

  return (
    <Modal open={txOpen} onClose={closeTransaction} title="New transaction" size="lg">
      {txOpen && (
        <TransactionForm
          accounts={accounts}
          categories={categories}
          defaults={defaults}
          submitting={create.isPending}
          onSubmit={(v) => create.mutate(v)}
          onCancel={closeTransaction}
        />
      )}
    </Modal>
  )
}

export function toPayload(values: TransactionFormValues) {
  const isTransfer = values.transaction_type === 'transfer'
  return {
    amount: values.amount.trim(),
    transaction_type: values.transaction_type,
    account_id: values.account_id,
    to_account_id: isTransfer ? values.to_account_id : undefined,
    category_id: !isTransfer && values.category_id ? values.category_id : undefined,
    date: values.date,
    description: values.description.trim(),
    merchant: values.merchant?.trim() || undefined,
    notes: values.notes?.trim() || undefined,
    tags: (values.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean),
  }
}
