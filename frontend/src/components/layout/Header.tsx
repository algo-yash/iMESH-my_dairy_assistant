import { useState } from 'react'
import { Bell, LogOut, Plus, Search } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { useActions } from '@/context/ActionsContext'
import { api } from '@/lib/api'
import { formatDate, todayIso } from '@/lib/utils'
import type { AppNotification } from '@/types'
import { NotificationsMenu } from '@/components/finance/NotificationsMenu'

export function Header({ title }: { title: string }) {
  const { user, logout } = useAuth()
  const { openPalette, openTransaction } = useActions()
  const navigate = useNavigate()
  const [showNotifications, setShowNotifications] = useState(false)
  const { data: notifications } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get<{ items: AppNotification[]; has_unread: boolean }>('/notifications'),
    refetchInterval: 60_000,
  })

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-border bg-bg-secondary/85 px-4 backdrop-blur-md md:px-6">
      <div className="min-w-0">
        <h1 className="truncate text-lg font-semibold text-text-primary">{title}</h1>
        <p className="text-xs text-text-muted">{formatDate(todayIso())}</p>
      </div>

      <div className="flex items-center gap-1.5">
        <button type="button" onClick={openPalette} aria-label="Search and commands (Ctrl or Cmd K)" title="Search (Ctrl K)"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-bg-elevated hover:text-text-primary">
          <Search size={18} />
        </button>
        <div className="relative">
          <button type="button" onClick={() => setShowNotifications((v) => !v)} aria-label="Notifications" aria-expanded={showNotifications}
            className="relative flex h-9 w-9 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-bg-elevated hover:text-text-primary">
            <Bell size={18} />
            {notifications?.has_unread && <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-accent" />}
          </button>
          {showNotifications && <NotificationsMenu items={notifications?.items ?? []} onClose={() => setShowNotifications(false)} />}
        </div>
        <button type="button" onClick={() => openTransaction({ type: 'expense' })}
          className="flex h-9 items-center gap-1.5 rounded-lg bg-accent/10 px-3 text-sm font-medium text-accent transition-colors hover:bg-accent/20">
          <Plus size={16} />
          <span className="hidden sm:inline">Add</span>
        </button>
        <div className="ml-2 flex items-center gap-1 border-l border-border pl-3">
          <div title={user?.email} className="flex h-8 w-8 items-center justify-center rounded-full bg-accent/20 text-xs font-semibold text-accent">
            {user?.name?.charAt(0).toUpperCase() || 'U'}
          </div>
          <button type="button" aria-label="Sign out" title="Sign out"
            onClick={async () => { await logout(); navigate('/login') }}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-text-muted transition-colors hover:text-danger">
            <LogOut size={16} />
          </button>
        </div>
      </div>
    </header>
  )
}
