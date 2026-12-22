import type { Metadata } from 'next'
import './globals.css'
import { Providers } from '@/components/Providers'
import { Navbar } from '@/components/Navbar'


export const metadata: Metadata = {
  title: 'CodeForge | Practice, learn, progress',
  description: 'Student-first coding practice, reviewed aptitude tests, competition and trusted progress.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <Providers>
          <div className="min-h-screen flex flex-col">
            <a className="cf-skip" href="#main-content">Skip to main content</a>
            <Navbar />
            <main id="main-content" tabIndex={-1} className="flex-1">{children}</main>
          </div>
        </Providers>
      </body>
    </html>
  )
}
