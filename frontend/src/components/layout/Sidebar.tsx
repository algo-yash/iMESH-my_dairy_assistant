import { NavLink } from 'react-router-dom'
import { ArrowLeftRight, BarChart3, ChevronsLeft, CreditCard, Crown, LayoutDashboard, PieChart, Settings, Target, TrendingUp, Wallet } from 'lucide-react'
import { cn } from '@/lib/utils'

export const NAV_ITEMS = [
  { to: '/', icon: LayoutDashboard, label: 'Overview' },
  { to: '/transactions', icon: ArrowLeftRight, label: 'Transactions' },
  { to: '/accounts', icon: Wallet, label: 'Accounts' },
  { to: '/budgets', icon: PieChart, label: 'Budgets' },
  { to: '/investments', icon: TrendingUp, label: 'Investments' },
  { to: '/analytics', icon: BarChart3, label: 'Analytics' },
  { to: '/goals', icon: Target, label: 'Goals' },
  { to: '/subscriptions', icon: CreditCard, label: 'Subscriptions' },
  { to: '/settings', icon: Settings, label: 'Settings' },
]

interface SidebarProps {
  expanded: boolean
  onToggle: () => void
}

export function Sidebar({ expanded, onToggle }: SidebarProps) {
  return (
    <aside
      aria-label="Primary"
      className={cn(
        'fixed inset-y-0 left-0 z-40 flex flex-col border-r border-border bg-bg-secondary transition-[width] duration-300',
        expanded ? 'w-[232px]' : 'w-[72px]',
      )}
    >
      <div className={cn('flex h-16 items-center gap-3 border-b border-border', expanded ? 'px-4' : 'justify-center px-0')}>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/10">
          <Crown size={18} className="text-accent" />
        </div>
        {expanded && (
          <div className="min-w-0">
            <p className="text-sm font-bold tracking-[0.18em] text-text-primary">MONARCH</p>
            <p className="truncate text-[10px] uppercase tracking-widest text-text-muted">Your money. Your command.</p>
          </div>
        )}
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            title={expanded ? undefined : item.label}
            aria-label={item.label}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-lg py-2.5 text-sm font-medium transition-colors',
                expanded ? 'px-3' : 'justify-center px-0',
                isActive ? 'bg-accent/10 text-accent' : 'text-text-secondary hover:bg-bg-elevated hover:text-text-primary',
              )
            }
          >
            <item.icon size={18} className="shrink-0" />
            {expanded && <span className="truncate">{item.label}</span>}
          </NavLink>
        ))}
      </nav>

      <button
        type="button"
        onClick={onToggle}
        aria-label={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
        className="flex h-12 items-center justify-center border-t border-border text-text-muted transition-colors hover:text-text-primary"
      >
        <ChevronsLeft size={18} className={cn('transition-transform', !expanded && 'rotate-180')} />
      </button>
    </aside>
  )
}

export function MobileTabBar() {
  return (
    <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-bg-secondary/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md">
      <div className="flex overflow-x-auto px-1">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) =>
              cn('flex min-w-[68px] flex-1 flex-col items-center gap-1 py-2 text-[11px] font-medium', isActive ? 'text-accent' : 'text-text-muted')
            }
          >
            <item.icon size={19} />
            <span className="truncate">{item.label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  )
}
