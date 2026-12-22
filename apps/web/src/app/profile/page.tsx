'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, ArrowUpRight, BookOpen, CalendarDays, ChevronRight, Clock3, Code2, LockKeyhole, Target, Trophy } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { api } from '@/lib/api'
import { accountTotal, parseRecentPractice, practiceLabel, type RecentPractice } from '@/lib/student-hub'
import styles from './profile.module.css'

type Viewer = NonNullable<ReturnType<typeof useAuth>['user']>
type Activity = { state:'loading' } | { state:'error' } | { state:'ready'; rows:RecentPractice[] }

const paths = [
  { icon:Code2, href:'/problems', title:'Coding practice', text:'Explore reviewed problems, work through examples and check your next submission.' },
  { icon:BookOpen, href:'/aptitude', title:'Aptitude preparation', text:'Choose a published timed assessment and review your actual result.' },
  { icon:CalendarDays, href:'/contests', title:'Upcoming competitions', text:'Find published contests, entry requirements and the official schedule.' },
  { icon:Trophy, href:'/leaderboard', title:'Official rankings', text:'See recorded rated contest standings, separate from personal practice.' },
] as const

export default function ProfilePage() {
  const { user, loading } = useAuth()
  const router = useRouter()
  useEffect(() => {
    if (!loading && !user) router.replace('/login')
  }, [loading, user, router])
  if (loading) return <div className={styles.shell}><div className={styles.wrap}><p className={styles.accountState} role="status">Loading your study space…</p></div></div>
  if (!user) return (
    <div className={styles.shell}>
      <div className={styles.wrap}><section className={styles.accountState}>
        <h1>Your study space</h1><p>Sign in to review your private practice activity.</p>
        <Link href="/login" className={styles.primary}>Sign in <ArrowRight size={17} aria-hidden="true" /></Link>
      </section></div>
    </div>
  )
  // Private data is mounted for one authenticated account only.
  return <StudentHub key={user.id} viewer={user} />
}

function StudentHub({ viewer }: { viewer: Viewer }) {
  const name = viewer.displayName?.trim() || viewer.username
  const [activity, setActivity] = useState<Activity>({ state:'loading' })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setActivity({ state:'loading' })
    void api.get('/practice/history', { params:{ page:1, limit:5 }, signal:controller.signal })
      .then(response => {
        if (controller.signal.aborted) return
        setActivity({ state:'ready', rows:parseRecentPractice(response.data) })
      })
      .catch(() => {
        if (!controller.signal.aborted) setActivity({ state:'error' })
      })
    return () => controller.abort()
  }, [viewer.id, attempt])
  const stats = [
    { label:'Problems solved', value:viewer.problemsSolved, subtitle:'Account total', icon:Target },
    { label:'Recorded contests', value:viewer.contestsCount, subtitle:'Account participation', icon:CalendarDays },
    { label:'Account rating', value:viewer.rating, subtitle:'Stored rating, not rank', icon:Trophy },
    { label:'Highest rating', value:viewer.maxRating, subtitle:'Recorded maximum', icon:ArrowUpRight },
  ] as const

  return (
    <div className={styles.shell}>
      <div className={styles.wrap}>
        <header className={styles.hero}>
          <div className={styles.heroCopy}>
            <span className={styles.kicker}><LockKeyhole size={14} aria-hidden="true" /> Private study space</span>
            <h1>{name}</h1>
            <p className={styles.username}>@{viewer.username}</p>
            <p className={styles.heroLead}>Keep learning at your pace. Review what you have worked on and choose your next real practice session.</p>
          </div>
          <div className={styles.actions}>
            <Link href="/problems" className={styles.heroPrimary}>Continue coding <ArrowRight size={17} aria-hidden="true" /></Link>
            <Link href="/practice/history" className={styles.heroSecondary}>View practice history <ChevronRight size={17} aria-hidden="true" /></Link>
          </div>
        </header>

        <section aria-labelledby="hub-totals" className={styles.section}>
          <div className={styles.sectionHeading}>
            <div><span className="cf-eyebrow">Your account</span><h2 id="hub-totals">Progress at a glance</h2></div>
            <p>Recorded server totals, not estimates.</p>
          </div>
          <dl className={styles.stats}>
            {stats.map(({ label, value, subtitle, icon:Icon }) => (
              <div key={label} className={styles.stat}>
                <dt><Icon size={21} aria-hidden="true" /><span>{label}</span></dt>
                <dd>{accountTotal(value)}<small>{subtitle}</small></dd>
              </div>
            ))}
          </dl>
          <p className={styles.annotation}>Practice and rated competition are separate. A stored account rating does not establish a leaderboard rank.</p>
        </section>

        <div className={styles.dashboard}>
          <section className={styles.panel} aria-labelledby="hub-activity">
            <div className={styles.panelHeading}>
              <div><span className="cf-eyebrow">Recent practice</span><h2 id="hub-activity">Your latest activity</h2></div>
              <Clock3 size={23} aria-hidden="true" />
            </div>
            <p className={styles.panelLead}>Up to five recorded sample runs or submissions. A sample run is not a recorded solve.</p>
            {activity.state === 'loading' && <p className={styles.state} role="status">Loading recent practice…</p>}
            {activity.state === 'error' && <div className={styles.state}><p role="alert">Recent practice is unavailable right now.</p><button className={styles.retry} type="button" onClick={() => setAttempt(n => n+1)}>Retry recent practice</button></div>}
            {activity.state === 'ready' && !activity.rows.length && <div className={styles.state}><strong>No practice activity yet.</strong><p>Start with a reviewed problem and return here after your first recorded run or submission.</p><Link href="/problems" className={styles.retry}>Browse coding problems <ArrowRight size={15} aria-hidden="true" /></Link></div>}
            {activity.state === 'ready' && activity.rows.length > 0 && (
              <ul className={styles.activityList}>
                {activity.rows.map(job => (
                  <li key={job.id}>
                    <Link className={styles.activityRow} href={'/practice/history?job='+job.id}>
                      <div>
                        <strong>{job.kind === 'RUN' ? 'Sample run' : 'Submission'} · {job.language}</strong>
                        <time dateTime={job.createdAt}>{new Date(job.createdAt).toLocaleString()}</time>
                      </div>
                      <span className={styles.result}>{practiceLabel(job)}</span>
                      <ChevronRight aria-hidden="true" size={18} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/practice/history" className={styles.panelLink}>Open full practice history <ArrowRight size={17} aria-hidden="true" /></Link>
          </section>

          <section className={styles.panel} aria-labelledby="hub-plan">
            <div className={styles.panelHeading}>
              <div><span className="cf-eyebrow">Choose your next step</span><h2 id="hub-plan">Build the habit</h2></div>
              <Target size={23} aria-hidden="true" />
            </div>
            <p className={styles.panelLead}>Choose a real study session. Core practice remains free for students.</p>
            <div className={styles.pathList}>
              {paths.map(({ icon:Icon, href, title, text }) => (
                <Link key={href} href={href} className={styles.path}>
                  <span className={styles.pathIcon}><Icon size={20} aria-hidden="true" /></span>
                  <span><strong>{title}</strong><small>{text}</small></span>
                  <ChevronRight size={18} aria-hidden="true" />
                </Link>
              ))}
            </div>
            <p className={styles.dailyNote}>Automated daily challenges and tracked streaks are not yet available. You can choose your own practice session today.</p>
          </section>
        </div>
      </div>
    </div>
  )
}
