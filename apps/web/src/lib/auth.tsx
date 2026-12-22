'use client'

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, ensureCsrf } from './api'
import { createSessionReadGate } from './auth-session-read'

interface User {
  id: string
  email: string
  username: string
  displayName: string | null
  avatarUrl: string | null
  role: string
  rating: number
  maxRating: number
  problemsSolved: number
  contestsCount: number
  emailVerified: boolean
}

interface AuthContextType {
  user: User | null
  loading: boolean
  csrfReady: boolean
  refresh: () => Promise<void>
  login: (email: string, password: string) => Promise<void>
  register: (email: string, username: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

async function bootstrapCsrf(): Promise<boolean> {
  try {
    await ensureCsrf()
    return true
  } catch {
    // Existing non-login callers retain their bounded request behavior.
    return false
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [csrfReady, setCsrfReady] = useState(false)

  const sessionGate = useRef(createSessionReadGate()).current
  const readUser = useCallback(async (read: {signal:AbortSignal;current:()=>boolean}) => {
    try {
      const res = await api.get('/auth/me', { signal: read.signal })
      if (read.current()) setUser(res.data.user)
    } catch {
      if (read.current()) setUser(null)
    }
  }, [])

  const refresh = useCallback(() => sessionGate.read(readUser), [sessionGate, readUser])

  // Complete readiness in the same current guarded read, whether the initial
  // bootstrap ran to completion or a credential operation superseded it.
  // A logout never rehydrates the previous session from /auth/me.
  const settleBootstrap = useCallback((readIdentity = true) => sessionGate.read(async read => {
    if (!readIdentity && read.current()) setUser(null)
    const ready = await bootstrapCsrf()
    if (!read.current()) return
    if (readIdentity) await readUser(read)
    if (read.current()) {
      setCsrfReady(ready)
      setLoading(false)
    }
  }), [sessionGate, readUser])

  useEffect(() => {
    const dispose = sessionGate.mount()
    void settleBootstrap()
    return dispose
  }, [sessionGate, settleBootstrap])

  const login = (email: string, password: string) => sessionGate.mutate(async () => {
    await bootstrapCsrf()
    await api.post('/auth/login', { email, password })
  }, () => settleBootstrap())

  const register = async (email: string, username: string, password: string) => {
    await bootstrapCsrf()
    await api.post('/auth/register', { email, username, password })
    // Registration does NOT log the user in — email verification gate.
  }

  const logout = () => sessionGate.mutate(async () => {
    await api.post('/auth/logout').catch(() => undefined)
  }, () => settleBootstrap(false))

  return (
    <AuthContext.Provider value={{ user, loading, csrfReady, refresh, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
