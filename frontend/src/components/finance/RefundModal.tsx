import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Button } from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { api, ApiError } from '@/lib/api'
import { todayIso } from '@/lib/utils'
import type { Account, Transaction } from '@/types'
import { useQuery } from '@tanstack/react-query'

const AMOUNT = /^\d{1,11}(\.\d{1,2})?$/

export function RefundModal({ expense, onClose }: { expense: Transaction | null; onClose: () => void }) {
  const qc = useQueryClient()
  const { toast } = useToast()
  const { data: accounts = [] } = useQuery({ queryKey: ['accounts'], queryFn: () => api.get<Account[]>('/accounts'), enabled: !!expense })
  const [amount, setAmount] = useState('')
  const [accountId, setAccountId] = useState('')
  const [date, setDate] = useState(todayIso())
  const [error, setError] = useState<string | null>(null)

  const refund = useMutation({
    mutationFn: () =>
      api.post('/transactions', {
        amount,
        transaction_type: 'income',
        account_id: accountId || expense?.account_id,
        refund_of_id: expense?.id,
        date,
        description: `Refund: ${expense?.description ?? ''}`.slice(0, 200),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['transactions'] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
      qc.invalidateQueries({ queryKey: ['accounts'] })
      toast('success', 'Refund recorded')
      onClose()
    },
    onError: (e: unknown) => setError(e instanceof ApiError ? e.message : 'Could not record the refund'),
  })

  const submit = () => {
    setError(null)
    if (!AMOUNT.test(amount) || Number(amount) <= 0) return setError('Enter a refund amount with up to two decimal places')
    refund.mutate()
  }

  return (
    <Modal open={!!expense} onClose={onClose} title="Record refund" size="sm">
      <div className="space-y-4">
        <p className="text-sm text-text-secondary">Refund for <span className="text-text-primary">{expense?.description}</span> (original {expense?.amount}). Refunds reduce that expense and cannot exceed it.</p>
        <Input label="Refund amount (₹)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={error ?? undefined} />
        <div className="grid grid-cols-2 gap-4">
          <Select label="Refund to" value={accountId || expense?.account_id || ''} onChange={(e) => setAccountId(e.target.value)}
            options={accounts.filter((a) => !a.is_archived).map((a) => ({ value: a.id, label: a.name }))} />
          <Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} loading={refund.isPending}>Record refund</Button>
        </div>
      </div>
    </Modal>
  )
}
