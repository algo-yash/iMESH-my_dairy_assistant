import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import type { TransactionType } from '@/types'

interface TransactionDraft {
  type?: TransactionType
  refundOfId?: string
  accountId?: string
  description?: string
  amount?: string
}

interface ActionsValue {
  draft: TransactionDraft | null
  txOpen: boolean
  paletteOpen: boolean
  openTransaction: (draft?: TransactionDraft) => void
  closeTransaction: () => void
  openPalette: () => void
  closePalette: () => void
}

const ActionsContext = createContext<ActionsValue | null>(null)

export function ActionsProvider({ children }: { children: ReactNode }) {
  const [draft, setDraft] = useState<TransactionDraft | null>(null)
  const [txOpen, setTxOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)

  const openTransaction = useCallback((d?: TransactionDraft) => {
    setDraft(d ?? {})
    setTxOpen(true)
  }, [])
  const closeTransaction = useCallback(() => setTxOpen(false), [])
  const openPalette = useCallback(() => setPaletteOpen(true), [])
  const closePalette = useCallback(() => setPaletteOpen(false), [])

  const value = useMemo(
    () => ({ draft, txOpen, paletteOpen, openTransaction, closeTransaction, openPalette, closePalette }),
    [draft, txOpen, paletteOpen, openTransaction, closeTransaction, openPalette, closePalette],
  )
  return <ActionsContext.Provider value={value}>{children}</ActionsContext.Provider>
}

export function useActions() {
  const ctx = useContext(ActionsContext)
  if (!ctx) throw new Error('useActions must be used within ActionsProvider')
  return ctx
}
