'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Code2, Sun, Moon, Monitor, Menu, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTheme } from './ThemeProvider'
import { useAuth } from '@/lib/auth'

const navLinks = [
  { href: '/problems', label: 'Practice' },
  { href: '/aptitude', label: 'Aptitude' },
  { href: '/contests', label: 'Contests' },
  { href: '/leaderboard', label: 'Rankings' },
]

function isCurrent(pathname: string | null, href: string) {
  return pathname === href || pathname?.startsWith(href + '/')
}

type Theme = 'light' | 'dark' | 'system'

const themeChoices = [
  { value: 'light', label: 'Light theme', icon: Sun },
  { value: 'dark', label: 'Dark theme', icon: Moon },
  { value: 'system', label: 'System theme', icon: Monitor },
] as const

function ThemeToggle({ theme, setTheme }: { theme: Theme; setTheme: (theme: Theme) => void }) {
  return (
    <div className="cf-theme" role="group" aria-label="Appearance">
      {themeChoices.map(({ value, label, icon: Icon }) => (
        <button
          type="button"
          key={value}
          aria-label={label}
          aria-pressed={theme === value}
          title={label}
          onClick={() => setTheme(value)}
        >
          <Icon size={16} aria-hidden="true" />
        </button>
      ))}
    </div>
  )
}

export function Navbar() {
  const pathname = usePathname()
  const { theme, setTheme } = useTheme()
  const { user, loading, logout } = useAuth()
  const [openForPath, setOpenForPath] = useState<string | null>(null)
  const mobileOpen = openForPath !== null && openForPath === pathname
  const menuButton = useRef<HTMLButtonElement>(null)

  const close = () => setOpenForPath(null)

  // A path change closes the drawer through derived state; clear the old flag
  // so navigating back cannot unexpectedly reopen it.
  useEffect(() => setOpenForPath(null), [pathname])

  useEffect(() => {
    if (!mobileOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenForPath(null)
        menuButton.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mobileOpen])

  const signOut = () => {
    close()
    void logout()
  }

  return (
    <header className="cf-nav">
      <div className="cf-nav-inner">
        <Link href="/" className="cf-brand" onClick={close}>
          <span className="cf-brand-symbol"><Code2 size={21} aria-hidden="true" /></span>
          <span>Code<span className="cf-brand-accent">Forge</span></span>
        </Link>
        <nav className="cf-nav-links" aria-label="Main navigation">
          {navLinks.map(({ href, label }) => (
            <Link key={href} href={href} aria-current={isCurrent(pathname, href) ? 'page' : undefined}>{label}</Link>
          ))}
        </nav>
        <div className="cf-nav-actions">
          <ThemeToggle theme={theme} setTheme={setTheme} />
          <div className="cf-account-links">
            {loading ? (
              <span className="cf-nav-pending" role="status">Checking account…</span>
            ) : user ? (
              <>
                <Link href="/profile" className="cf-account-name" aria-label={`Profile: ${user.username}`}>{user.username}</Link>
                <button type="button" onClick={signOut}>Sign out</button>
              </>
            ) : (
              <>
                <Link href="/login">Sign in</Link>
                <Link href="/register" className="cf-nav-register">Join CodeForge</Link>
              </>
            )}
          </div>
          <button
            type="button"
            ref={menuButton}
            className="cf-menu-toggle"
            aria-label={mobileOpen ? 'Close navigation' : 'Open navigation'}
            aria-expanded={mobileOpen}
            aria-controls="cf-mobile-navigation"
            onClick={() => setOpenForPath(mobileOpen ? null : pathname ?? '/')}
          >
            {mobileOpen ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
          </button>
        </div>
      </div>
      <div className="cf-mobile-menu" id="cf-mobile-navigation" hidden={!mobileOpen}>
        <nav aria-label="Mobile navigation">
          {navLinks.map(({ href, label }) => (
            <Link key={href} href={href} onClick={close} aria-current={isCurrent(pathname, href) ? 'page' : undefined}>{label}</Link>
          ))}
          <div className="cf-mobile-account">
            {loading ? (
              <span role="status">Checking account…</span>
            ) : user ? (
              <>
                <Link href="/profile" onClick={close}>Your profile</Link>
                <Link href="/practice/history" onClick={close}>Practice history</Link>
                <button type="button" onClick={signOut}>Sign out</button>
              </>
            ) : (
              <>
                <Link href="/login" onClick={close}>Sign in</Link>
                <Link href="/register" onClick={close}>Join CodeForge</Link>
              </>
            )}
          </div>
        </nav>
      </div>
    </header>
  )
}
