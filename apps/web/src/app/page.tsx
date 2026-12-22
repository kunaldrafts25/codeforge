'use client'

import Link from 'next/link'
import { useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Code2,
  Compass,
  LockKeyhole,
  Trophy,
} from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { useJudgeCapability, useReviewedTests } from '@/lib/useStudyResource'

const destinations = [
  {
    icon: Code2,
    title: 'Code practice',
    description: 'Explore reviewed problems by difficulty and topic.',
    href: '/problems',
    action: 'Problem catalog',
  },
  {
    icon: BookOpen,
    title: 'Aptitude',
    description: 'Work through timed, reviewed objective assessments.',
    href: '/aptitude',
    action: 'Assessment catalog',
  },
  {
    icon: CalendarDays,
    title: 'Contests',
    description: 'See the published competition schedule and entry requirements.',
    href: '/contests',
    action: 'Contest schedule',
  },
  {
    icon: Trophy,
    title: 'Rankings',
    description: 'Explore official server-recorded rated competition standings.',
    href: '/leaderboard',
    action: 'Leaderboard',
  },
] as const

export default function Home() {
  const { user, loading } = useAuth()
  const [mode, setMode] = useState<'aptitude' | 'coding'>('aptitude')
  // Independent API requests start in parallel; no catalog/auth waterfall.
  const aptitude = useReviewedTests()
  const judge = useJudgeCapability()

  return (
    <div className="cf-home">
      <div className="cf-wrap">
        <section className="cf-hero" aria-labelledby="hero-title">
          <div className="cf-hero-copy">
            <div className="cf-eyebrow">
              <span className="cf-dot" aria-hidden="true" />
              Build skills, one session at a time
            </div>
            <h1 id="hero-title">
              Make practice
              <br />
              <em>a habit.</em>
            </h1>
            <p className="cf-hero-lead">
              Sharpen your coding and aptitude skills, prepare for interviews and grow through
              real, recorded results. Your next session starts here.
            </p>
            <div className="cf-actions">
              <a className="cf-button cf-button-primary" href="#study">
                Choose your practice <ArrowRight size={18} aria-hidden="true" />
              </a>
              <Link className="cf-button cf-button-plain" href="/problems">
                Explore problems <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
            </div>
            <div className="cf-hero-note">
              <CheckCircle2 aria-hidden="true" size={16} /> Free core practice · Built for students
            </div>
          </div>

          <aside id="study" tabIndex={-1} className="cf-sprint" aria-labelledby="study-title">
            <div className="cf-sprint-head">
              <span className="cf-kicker">Your study session</span>
              <Compass size={22} aria-hidden="true" />
            </div>
            <h2 id="study-title">What will you work on?</h2>
            <div className="cf-switch" role="group" aria-label="Study focus">
              <button
                type="button"
                aria-pressed={mode === 'aptitude'}
                onClick={() => setMode('aptitude')}
              >
                <BookOpen size={17} aria-hidden="true" /> Aptitude
              </button>
              <button
                type="button"
                aria-pressed={mode === 'coding'}
                onClick={() => setMode('coding')}
              >
                <Code2 size={17} aria-hidden="true" /> Coding
              </button>
            </div>

            {mode === 'aptitude' ? (
              <div className="cf-study-content">
                {aptitude.resource.state === 'loading' ? (
                  <div className="cf-study-state" role="status">
                    <span className="cf-status cf-status-muted">Checking catalog</span>
                    <h3>Finding reviewed assessments…</h3>
                    <p>Published tests will appear here when available.</p>
                  </div>
                ) : aptitude.resource.state === 'error' ? (
                  <div className="cf-study-state">
                    <span className="cf-status cf-status-warn">Could not verify catalog</span>
                    <h3>Assessments unavailable right now.</h3>
                    <p role="status">The catalog could not be loaded. Try again when connected.</p>
                    <button className="cf-inline-action" type="button" onClick={aptitude.retry}>
                      Retry catalog
                    </button>
                  </div>
                ) : aptitude.resource.data.length === 0 ? (
                  <div className="cf-study-state">
                    <span className="cf-status cf-status-muted">No published tests</span>
                    <h3>New assessments need review first.</h3>
                    <p>Check the catalog for the next published test.</p>
                  </div>
                ) : (
                  <div className="cf-study-state">
                    <span className="cf-status cf-status-good">
                      {aptitude.resource.data.length}{' '}
                      {aptitude.resource.data.length === 1 ? 'reviewed test' : 'reviewed tests'}
                    </span>
                    <h3>Pick a reviewed assessment.</h3>
                    <Link
                      className="cf-test-preview"
                      href={`/aptitude/${aptitude.resource.data[0]!.slug}`}
                    >
                      <div>
                        <strong>{aptitude.resource.data[0]!.title}</strong>
                        <span>
                          <Clock3 size={14} aria-hidden="true" />
                          {aptitude.resource.data[0]!.durationMinutes} min ·{' '}
                          {aptitude.resource.data[0]!.questionCount} questions
                        </span>
                      </div>
                      <ChevronRight size={20} aria-hidden="true" />
                    </Link>
                  </div>
                )}
                <Link href="/aptitude" className="cf-button cf-sprint-action">
                  Browse aptitude tests <ArrowRight size={17} aria-hidden="true" />
                </Link>
              </div>
            ) : (
              <div className="cf-study-content">
                <div className="cf-study-state">
                  {judge.resource.state === 'loading' ? (
                    <>
                      <span className="cf-status cf-status-muted" role="status">
                        Checking execution
                      </span>
                      <h3>Checking judge availability…</h3>
                      <p>You can still explore the problem catalog.</p>
                    </>
                  ) : judge.resource.state === 'error' ? (
                    <>
                      <span className="cf-status cf-status-warn">Status unavailable</span>
                      <h3>Judge status could not be verified.</h3>
                      <p role="status">Review a problem or retry the availability check.</p>
                      <button className="cf-inline-action" type="button" onClick={judge.retry}>
                        Retry availability
                      </button>
                    </>
                  ) : judge.resource.data.enabled ? (
                    <>
                      <span className="cf-status cf-status-good">Judge available</span>
                      <h3>Choose a problem and solve it.</h3>
                      <p>Submissions are checked by the server. Individual problems may have additional requirements.</p>
                    </>
                  ) : (
                    <>
                      <span className="cf-status cf-status-warn">Execution unavailable</span>
                      <h3>Browse and prepare your approach.</h3>
                      <p>{judge.resource.data.reason ?? 'The judge is not accepting new coding work right now.'}</p>
                    </>
                  )}
                </div>
                <Link href="/problems" className="cf-button cf-sprint-action">
                  Browse coding problems <ArrowRight size={17} aria-hidden="true" />
                </Link>
              </div>
            )}
            <div className="cf-sprint-foot">
              <LockKeyhole size={14} aria-hidden="true" /> Results belong to your account.
            </div>
          </aside>
        </section>

        <section className="cf-routes" aria-labelledby="journey-title">
          <div className="cf-section-heading">
            <div>
              <span className="cf-eyebrow">The learning path</span>
              <h2 id="journey-title">Practice. Prove. Progress.</h2>
            </div>
            <p>Pick your next step, whether you are starting out or preparing for placement season.</p>
          </div>
          <div className="cf-route-grid">
            {destinations.map(({ icon: Icon, title, description, href, action }) => (
              <Link className="cf-route" href={href} key={href}>
                <span className="cf-route-icon"><Icon size={25} aria-hidden="true" /></span>
                <h3>{title}</h3>
                <p>{description}</p>
                <span className="cf-route-action">
                  {action} <ArrowRight size={15} aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        </section>

        <section className="cf-progress" aria-labelledby="progress-title">
          <div>
            <span className="cf-eyebrow">Make progress visible</span>
            <h2 id="progress-title">Your work should count.</h2>
            <p>
              Track real submissions and competition participation. Aptitude scores stay in the
              authenticated assessment result flow; official rankings come from rated contests.
            </p>
          </div>
          <div className="cf-progress-panel">
            {loading ? (
              <p className="cf-muted" role="status">Checking your account…</p>
            ) : user ? (
              <>
                <h3>{user.displayName ?? user.username}</h3>
                <p className="cf-muted">Account totals from the server</p>
                <div className="cf-progress-totals">
                  <div><span>Problems solved</span><strong>{user.problemsSolved}</strong></div>
                  <div><span>Recorded contests</span><strong>{user.contestsCount}</strong></div>
                </div>
                <div className="cf-actions">
                  <Link className="cf-button cf-button-primary" href="/practice/history">
                    View practice history <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                  <Link className="cf-button cf-button-plain" href="/profile">Your profile</Link>
                </div>
              </>
            ) : (
              <>
                <h3>Ready when you are.</h3>
                <p className="cf-muted">Sign in to see your private practice history and account totals.</p>
                <div className="cf-actions">
                  <Link className="cf-button cf-button-primary" href="/login">Sign in <ArrowRight size={16} aria-hidden="true" /></Link>
                  <Link className="cf-button cf-button-plain" href="/register">Create an account</Link>
                </div>
              </>
            )}
            <p className="cf-progress-note">
              Daily practice is up to you for now. Automated daily challenges and tracked streaks
              are not yet available.
            </p>
          </div>
        </section>

        <footer className="cf-footer">
          <span>CodeForge · Build the habit.</span>
          <Link href="/aptitude">Aptitude</Link>
          <Link href="/problems">Practice</Link>
          <Link href="/leaderboard">Rankings</Link>
        </footer>
      </div>
    </div>
  )
}
