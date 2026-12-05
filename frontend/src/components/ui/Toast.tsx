import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { AlertCircle, CheckCircle, Info, X } from 'lucide-react'
import { cn } from '@/lib/utils'

type ToastType = 'success' | 'error' | 'info'
interface Toast {
  id: number
  type: ToastType
  message: string
}
interface ToastContextType {
  toast: (type: ToastType, message: string) => void
}

const ToastContext = createContext<ToastContextType>({ toast: () => {} })
const icons = { success: CheckCircle, error: AlertCircle, info: Info }
const colors = { success: 'border-accent/30 text-accent', error: 'border-danger/30 text-danger', info: 'border-accent-secondary/30 text-accent-secondary' }

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(0)

  const remove = useCallback((id: number) => setToasts((prev) => prev.filter((t) => t.id !== id)), [])

  const toast = useCallback(
    (type: ToastType, message: string) => {
      const id = ++nextId.current
      setToasts((prev) => [...prev.slice(-2), { id, type, message }])
      window.setTimeout(() => remove(id), type === 'error' ? 6000 : 3500)
    },
    [remove],
  )

  const value = useMemo(() => ({ toast }), [toast])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-20 left-1/2 z-[70] flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 flex-col gap-2 md:bottom-6 md:left-auto md:right-6 md:translate-x-0" aria-live="polite">
        {toasts.map((t) => {
          const Icon = icons[t.type]
          return (
            <div key={t.id} role="status" className={cn('pointer-events-auto flex items-center gap-3 rounded-xl border bg-bg-card px-4 py-3 shadow-lg', colors[t.type])}>
              <Icon size={18} className="shrink-0" />
              <span className="flex-1 text-sm text-text-primary">{t.message}</span>
              <button type="button" onClick={() => remove(t.id)} aria-label="Dismiss" className="text-text-muted hover:text-text-primary">
                <X size={14} />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  return useContext(ToastContext)
}
