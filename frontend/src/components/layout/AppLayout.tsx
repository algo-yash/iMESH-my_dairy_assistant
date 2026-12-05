import { useEffect, useState } from 'react'
import { Outlet } from 'react-router-dom'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { ActionsProvider, useActions } from '@/context/ActionsContext'
import { cn } from '@/lib/utils'
import { MobileTabBar, Sidebar } from './Sidebar'
import { QuickAddTransaction } from '@/components/finance/QuickAddTransaction'
import { CommandPalette } from '@/components/finance/CommandPalette'
import { DemoBanner } from '@/components/finance/DemoBanner'

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

function Shortcuts() {
  const { openTransaction, openPalette } = useActions()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        openPalette()
        return
      }
      if (!isTypingTarget(e.target) && !e.metaKey && !e.ctrlKey && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        openTransaction({ type: 'expense' })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openTransaction, openPalette])
  return null
}

export function AppLayout() {
  const isWide = useMediaQuery('(min-width: 1280px)')
  const isTablet = useMediaQuery('(min-width: 768px)')
  const [expanded, setExpanded] = useState(isWide)

  useEffect(() => {
    setExpanded(isWide)
  }, [isWide])

  return (
    <ActionsProvider>
      <div className="min-h-screen bg-bg-main">
        {isTablet && <Sidebar expanded={expanded} onToggle={() => setExpanded((v) => !v)} />}
        <main className={cn('min-h-screen transition-[margin] duration-300', isTablet ? (expanded ? 'ml-[232px]' : 'ml-[72px]') : 'pb-20')}>
          <DemoBanner />
          <Outlet />
        </main>
        {!isTablet && <MobileTabBar />}
        <Shortcuts />
        <QuickAddTransaction />
        <CommandPalette />
      </div>
    </ActionsProvider>
  )
}
