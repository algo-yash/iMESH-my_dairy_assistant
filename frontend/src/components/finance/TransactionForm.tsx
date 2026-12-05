import { useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Segmented } from '@/components/ui/Segmented'
import { todayIso } from '@/lib/utils'
import type { Account, Category, Transaction, TransactionType } from '@/types'

const AMOUNT_PATTERN = /^\d{1,11}(\.\d{1,2})?$/

const schema = z
  .object({
    transaction_type: z.enum(['income', 'expense', 'transfer']),
    amount: z
      .string()
      .trim()
      .regex(AMOUNT_PATTERN, 'Enter an amount in rupees, up to two decimal places')
      .refine((v) => Number(v) > 0, 'Amount must be greater than zero'),
    date: z.string().min(1, 'Choose a date'),
    description: z.string().trim().min(1, 'Describe this transaction').max(200),
    account_id: z.string().min(1, 'Choose an account'),
    to_account_id: z.string().optional(),
    category_id: z.string().optional(),
    merchant: z.string().max(120).optional(),
    notes: z.string().max(2000).optional(),
    tags: z.string().max(400).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.transaction_type === 'transfer') {
      if (!v.to_account_id) ctx.addIssue({ code: 'custom', path: ['to_account_id'], message: 'Choose the receiving account' })
      else if (v.to_account_id === v.account_id) ctx.addIssue({ code: 'custom', path: ['to_account_id'], message: 'Choose a different account' })
    }
  })

export type TransactionFormValues = z.infer<typeof schema>

interface TransactionFormProps {
  accounts: Account[]
  categories: Category[]
  initial?: Transaction
  defaults?: Partial<TransactionFormValues>
  submitting?: boolean
  submitLabel?: string
  lockType?: boolean
  onSubmit: (values: TransactionFormValues) => void
  onCancel: () => void
}

function toFormValues(tx: Transaction): TransactionFormValues {
  return {
    transaction_type: tx.transaction_type,
    amount: tx.amount,
    date: tx.date,
    description: tx.description,
    account_id: tx.transfer_direction === 'in' ? '' : tx.account_id,
    to_account_id: '',
    category_id: tx.category_id ?? '',
    merchant: tx.merchant ?? '',
    notes: tx.notes ?? '',
    tags: tx.tags.join(', '),
  }
}

export function TransactionForm({ accounts, categories, initial, defaults, submitting, submitLabel, lockType, onSubmit, onCancel }: TransactionFormProps) {
  const base: TransactionFormValues = initial
    ? toFormValues(initial)
    : {
        transaction_type: 'expense',
        amount: '',
        date: todayIso(),
        description: '',
        account_id: accounts.find((a) => !a.is_archived)?.id ?? '',
        to_account_id: '',
        category_id: '',
        merchant: '',
        notes: '',
        tags: '',
      }

  const form = useForm<TransactionFormValues>({ resolver: zodResolver(schema), defaultValues: { ...base, ...defaults } })
  const type = form.watch('transaction_type') as TransactionType
  const errors = form.formState.errors

  const accountOptions = useMemo(
    () => [{ value: '', label: 'Choose account' }, ...accounts.filter((a) => !a.is_archived).map((a) => ({ value: a.id, label: a.name }))],
    [accounts],
  )
  const categoryOptions = useMemo(
    () => [
      { value: '', label: 'Uncategorised' },
      ...categories.filter((c) => c.type === type).map((c) => ({ value: c.id, label: c.name })),
    ],
    [categories, type],
  )

  const handleType = (next: TransactionType) => {
    form.setValue('transaction_type', next, { shouldValidate: false })
    form.setValue('category_id', '')
  }

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((values) => onSubmit(values))}
      className="space-y-4"
    >
      {lockType ? (
        <p className="rounded-lg bg-bg-elevated px-3 py-2 text-sm capitalize text-text-secondary">{type} · type cannot be changed</p>
      ) : (
        <Segmented
          label="Transaction type"
          value={type}
          onChange={handleType}
          options={[
            { value: 'expense', label: 'Expense', tone: 'danger' },
            { value: 'income', label: 'Income', tone: 'accent' },
            { value: 'transfer', label: 'Transfer', tone: 'info' },
          ]}
        />
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Amount (₹)" inputMode="decimal" autoComplete="off" placeholder="0.00" {...form.register('amount')} error={errors.amount?.message} />
        <Input label="Date" type="date" {...form.register('date')} error={errors.date?.message} />
      </div>

      <Input label="Description" placeholder={type === 'transfer' ? 'e.g. Monthly savings top-up' : 'e.g. Grocery run'} {...form.register('description')} error={errors.description?.message} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Select label={type === 'transfer' ? 'From account' : 'Account'} options={accountOptions} {...form.register('account_id')} error={errors.account_id?.message} />
        {type === 'transfer' ? (
          <Select label="To account" options={accountOptions} {...form.register('to_account_id')} error={errors.to_account_id?.message} />
        ) : (
          <Select label="Category" options={categoryOptions} {...form.register('category_id')} />
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Merchant (optional)" {...form.register('merchant')} />
        <Input label="Tags (optional)" placeholder="comma, separated" {...form.register('tags')} />
      </div>
      <Input label="Notes (optional)" {...form.register('notes')} />

      <div className="flex justify-end gap-3 pt-2">
        <Button variant="ghost" type="button" onClick={onCancel} disabled={submitting}>Cancel</Button>
        <Button type="submit" loading={submitting}>{submitLabel ?? 'Save transaction'}</Button>
      </div>
    </form>
  )
}
