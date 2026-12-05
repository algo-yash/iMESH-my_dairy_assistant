import { useAuth } from '@/context/AuthContext'

export function DemoBanner() {
  const { user } = useAuth()
  if (!user?.preferences?.is_demo) return null
  return (
    <div className="border-b border-warning/30 bg-warning/10 px-4 py-2 text-center text-xs text-warning md:px-6">
      You are viewing sample data. Nothing here is a real financial record.
    </div>
  )
}
