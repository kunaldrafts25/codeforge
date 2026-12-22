'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/lib/auth'
import type { AxiosError } from 'axios'

export default function LoginPage() {
  const router = useRouter()
  const { login, loading: authLoading, csrfReady } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const formReady = !authLoading && csrfReady && !loading

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formReady) return
    setError('')
    setLoading(true)

    try {
      await login(email, password)
      router.push('/aptitude')
    } catch (err) {
      const error = err as AxiosError<{ error?: { message: string } }>
      setError(error.response?.data?.error?.message ?? 'Login failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center px-4">
      <div className="w-full max-w-md">
        <div className="bg-card border border-border rounded-xl p-8">
          <h1 className="text-2xl font-bold text-center mb-6">Welcome Back</h1>

          {error && (
            <div role="alert" className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm">
              {error}
            </div>
          )}

          {authLoading && <p role="status" className="mb-4 text-sm text-muted-foreground">Preparing secure sign-in…</p>}
          {!authLoading && !csrfReady && (
            <div role="alert" className="mb-4 text-sm text-muted-foreground">
              Secure sign-in is temporarily unavailable. <button type="button" onClick={() => window.location.reload()} className="text-primary underline">Reload to try again</button>.
            </div>
          )}
          <form onSubmit={handleSubmit} aria-busy={authLoading || loading}>
            <fieldset disabled={!formReady} className="space-y-4 disabled:opacity-60">
              <div>
                <label htmlFor="login-email" className="block text-sm font-medium mb-2">
                  Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  className="w-full px-4 py-2 rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                  placeholder="you@example.com"
                  required
                />
              </div>

              <div>
                <label htmlFor="login-password" className="block text-sm font-medium mb-2">
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  className="w-full px-4 py-2 rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                  placeholder="••••••••"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={!formReady}
                className="w-full py-2 px-4 bg-primary text-primary-foreground rounded-lg font-medium hover:opacity-90 transition disabled:opacity-50"
              >
                {loading ? 'Signing in...' : authLoading ? 'Preparing sign-in…' : 'Sign In'}
              </button>
            </fieldset>
          </form>

          <p className="mt-6 text-center text-sm text-muted-foreground">
            <Link href="/auth/forgot-password" className="text-primary hover:underline">
              Forgot password?
            </Link>
          </p>
          <p className="mt-3 text-center text-sm text-muted-foreground">
            Don&apos;t have an account?{' '}
            <Link href="/register" className="text-primary hover:underline">
              Register
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
