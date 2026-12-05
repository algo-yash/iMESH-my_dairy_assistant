import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '@/lib/api'
import type { TokenPair, User } from '@/types'

interface AuthContextType {
  user: User | null
  isLoading: boolean
  isAuthenticated: boolean
  login: (email: string, password: string) => Promise<void>
  register: (name: string, email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  logoutEverywhere: () => Promise<void>
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | null>(null)

export function storeTokens(tokens: TokenPair) {
  localStorage.setItem('access_token', tokens.access_token)
  localStorage.setItem('refresh_token', tokens.refresh_token)
}

function clearTokens() {
  localStorage.removeItem('access_token')
  localStorage.removeItem('refresh_token')
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  const refreshUser = useCallback(async () => {
    const me = await api.get<User>('/auth/me')
    setUser(me)
  }, [])

  useEffect(() => {
    if (!localStorage.getItem('access_token')) {
      setIsLoading(false)
      return
    }
    refreshUser()
      .catch(() => setUser(null))
      .finally(() => setIsLoading(false))
  }, [refreshUser])

  const login = useCallback(async (email: string, password: string) => {
    storeTokens(await api.post<TokenPair>('/auth/login', { email, password }))
    await refreshUser()
  }, [refreshUser])

  const register = useCallback(async (name: string, email: string, password: string) => {
    storeTokens(await api.post<TokenPair>('/auth/register', { name, email, password }))
    await refreshUser()
  }, [refreshUser])

  const logout = useCallback(async () => {
    clearTokens()
    setUser(null)
  }, [])

  const logoutEverywhere = useCallback(async () => {
    try {
      await api.post('/auth/logout')
    } finally {
      clearTokens()
      setUser(null)
    }
  }, [])

  const value = useMemo(
    () => ({ user, isLoading, isAuthenticated: !!user, login, register, logout, logoutEverywhere, refreshUser }),
    [user, isLoading, login, register, logout, logoutEverywhere, refreshUser],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
