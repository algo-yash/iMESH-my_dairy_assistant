import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Plus, Search, ArrowRightLeft, Repeat, Target, TrendingUp, PieChart, Wallet, ArrowRight } from 'lucide-react'
import { useActions } from '@/context/ActionsContext'
import { api } from '@/lib/api'
import { formatDate, formatINR } from '@/lib/utils'
import { NAV_ITEMS } from '@/components/layout/Sidebar'
import type { Transaction, TransactionPage } from '@/types'

interface Command {
  id: string
  label: string
  hint?: string
  icon: typeof Plus
  run: () => void
}

export function CommandPalette() {
  const { paletteOpen, closePalette, openTransaction } = useActions()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)

  useEffect(() => {
    if (!paletteOpen) {
      setQuery('')
      setActive(0)
    }
  }, [paletteOpen])

  const { data: results } = useQuery({
    queryKey: ['palette-search', query],
    queryFn: () => api.get<TransactionPage>(`/transactions?search=${encodeURIComponent(query.trim())}&per_page=6`),
    enabled: paletteOpen && query.trim().length >= 2,
  })

  const go = (to: string) => {
    closePalette()
    navigate(to)
  }

  const commands = useMemo<Command[]>(() => {
    const actions: Command[] = [
      { id: 'add-expense', label: 'Add expense', icon: Plus, hint: 'N', run: () => { closePalette(); openTransaction({ type: 'expense' }) } },
      { id: 'add-income', label: 'Add income', icon: Plus, run: () => { closePalette(); openTransaction({ type: 'income' }) } },
      { id: 'transfer', label: 'Transfer money', icon: ArrowRightLeft, run: () => { closePalette(); openTransaction({ type: 'transfer' }) } },
      { id: 'add-investment', label: 'Add investment', icon: TrendingUp, run: () => go('/investments?new=1') },
      { id: 'create-budget', label: 'Create budget', icon: PieChart, run: () => go('/budgets?new=1') },
      { id: 'create-goal', label: 'Create financial goal', icon: Target, run: () => go('/goals?new=1') },
      { id: 'add-subscription', label: 'Add subscription', icon: Repeat, run: () => go('/subscriptions?new=1') },
    ]
    const nav: Command[] = NAV_ITEMS.map((n) => ({ id: `nav-${n.to}`, label: `Go to ${n.label}`, icon: n.icon, run: () => go(n.to) }))
    const all = [...actions, ...nav]
    const q = query.trim().toLowerCase()
    return q ? all.filter((c) => c.label.toLowerCase().includes(q)) : all
  }, [query, openTransaction, closePalette, navigate]) // eslint-disable-line react-hooks/exhaustive-deps

  const txHits: Transaction[] = results?.items ?? []
  const total = commands.length + txHits.length

  useEffect(() => {
    if (!paletteOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePalette()
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, total - 1)) }
      if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
      if (e.key === 'Enter') {
        e.preventDefault()
        if (active < commands.length) commands[active]?.run()
        else if (txHits[active - commands.length]) go(`/transactions?search=${encodeURIComponent(txHits[active - commands.length].description)}`)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [paletteOpen, total, active, commands, txHits, closePalette]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!paletteOpen) return null

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Search and commands">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={closePalette} aria-hidden="true" />
      <div className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-bg-card shadow-2xl">
        <div className="flex items-center gap-3 border-b border-border px-4">
          <Search size={18} className="text-text-muted" />
          <input
            autoFocus
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0) }}
            placeholder="Search transactions or run a command"
            className="h-14 flex-1 bg-transparent text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
            aria-label="Search transactions or run a command"
          />
          <kbd className="rounded border border-border px-1.5 py-0.5 text-[10px] text-text-muted">Esc</kbd>
        </div>
        <div className="max-h-[50vh] overflow-y-auto p-2">
          {commands.length > 0 && <p className="px-3 pb-1 pt-2 text-[11px] uppercase tracking-wider text-text-muted">Commands</p>}
          {commands.map((c, i) => (
            <button key={c.id} type="button" onMouseEnter={() => setActive(i)} onClick={c.run}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm ${active === i ? 'bg-accent/10 text-accent' : 'text-text-secondary'}`}>
              <c.icon size={16} />
              <span className="flex-1">{c.label}</span>
              {c.hint && <kbd className="text-[10px] text-text-muted">{c.hint}</kbd>}
            </button>
          ))}
          {txHits.length > 0 && <p className="px-3 pb-1 pt-3 text-[11px] uppercase tracking-wider text-text-muted">Transactions</p>}
          {txHits.map((t, j) => {
            const idx = commands.length + j
            return (
              <button key={t.id} type="button" onMouseEnter={() => setActive(idx)}
                onClick={() => go(`/transactions?search=${encodeURIComponent(t.description)}`)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm ${active === idx ? 'bg-accent/10 text-accent' : 'text-text-secondary'}`}>
                <Wallet size={16} />
                <span className="flex-1 truncate">{t.description}</span>
                <span className="text-xs text-text-muted">{formatDate(t.date)}</span>
                <span className="text-xs tabular-nums text-text-primary">{formatINR(t.amount)}</span>
                <ArrowRight size={14} />
              </button>
            )
          })}
          {query.trim().length >= 2 && txHits.length === 0 && <p className="px-3 py-6 text-center text-xs text-text-muted">No matching transactions</p>}
        </div>
      </div>
    </div>
  )
}
