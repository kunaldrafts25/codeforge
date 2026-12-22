'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { api } from '@/lib/api'
import { isAxiosError } from 'axios'
import { beginStandings, boundedRetrySeconds, emptyStandings, finishStandings,
  parseStandings, problemCell, visibleStandings } from '@/lib/contest-standings'
import { cn } from '@/lib/utils'
import { createDetailReadGate } from '@/lib/contest-detail-read'
import { useAuth } from '@/lib/auth'
import { parseContestSummary, isUtcInstant, registrationState, registrationErrorMessage, canRequestWithdrawal, schedulePhase, statusLabel, utcDate, type ContestSummary } from '@/lib/contest-discovery'
import styles from '../contest.module.css'
import { Admin, type PracticeSignature } from '@codeforge/shared'
import {
  Trophy,
  ShieldCheck,
  CheckCircle2,
  Send,
  Flag,
  RotateCcw,
} from 'lucide-react'

interface ContestProblem {
  label: string
  problemId: string
  slug: string
  title: string
  points: number
  statementMd?: string
  inputFormat?: string
  outputFormat?: string
  constraints?: string
  samples?: Array<{ input: string; output: string; explanation?: string | null }>
  mode?: 'STDIO' | 'FUNCTIONAL'
  signature?: PracticeSignature | null
  starters?: Record<string, string>
  languages?: string[]
  solved?: boolean
}

type Contest = ContestSummary & { serverTime: string; problems: ContestProblem[] }

export default function ContestDetailPage() {
  const { slug } = useParams()
  const { user, loading } = useAuth()
  if (loading) return <div className={styles.wrap}><p className={styles.state} role="status">Loading contest details…</p></div>
  if (typeof slug !== 'string') return <div className={styles.wrap}><p className={styles.state} role="alert">Contest not found.</p></div>
  // No previous participant's private problem state survives an account or
  // contest change. Server authorization remains the authority.
  return <ContestDetail key={slug+':'+(user?.id??'guest')} />
}

function ContestDetail() {
  const { slug } = useParams()
  const { user, loading: authLoading } = useAuth()
  const selectedLabel = useRef<string | null>(null)
  const loadedIdentity = useRef('')
  const pendingAdmission = useRef<{ content: string; key: string } | null>(null)
  const [contest, setContest] = useState<Contest | null>(null)
  const standingsScope = typeof slug === 'string' ? slug + ':' + (authLoading ? 'loading' : user?.id ?? 'guest') : ''
  const [standings, setStandings] = useState(() => emptyStandings(''))
  const standingsSerial = useRef(0)
  const standingsInFlight = useRef<{ scope: string; requestId: number } | null>(null)
  const standingsCooldown = useRef<{ scope: string; until: number } | null>(null)
  const board = visibleStandings(standings, standingsScope)
  const leaderboardData = board.data
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<'problems' | 'standings' | 'disputes'>('problems')
  const [selectedProblem, setSelectedProblem] = useState<ContestProblem | null>(null)
  const [detailError, setDetailError] = useState('')
  const [serverNow, setServerNow] = useState(0)
  const serverAnchor = useRef({ epoch:0, monotonic:0 })
  const detailGate = useRef(createDetailReadGate()).current
  const detailScope = typeof slug === 'string' ? slug + ':' + (user?.id ?? 'guest') : ''
  const [detailRetryAt, setDetailRetryAt] = useState<number | null>(null)
  const ownerId = user?.id
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [actionNotice, setActionNotice] = useState('')

  // Submission state
  const [code, setCode] = useState('')
  const [language, setLanguage] = useState('cpp')
  const [submitting, setSubmitting] = useState(false)
  const [lastSubmissionVerdict, setLastSubmissionVerdict] = useState<string | null>(null)
  const [lastSubmissionId, setLastSubmissionId] = useState<string | null>(null)

  // Dispute state
  const [disputeReason, setDisputeReason] = useState('')
  const [disputeProblemLabel, setDisputeProblemLabel] = useState('A')
  const [showDisputeModal, setShowDisputeModal] = useState(false)

  const draftKey = useCallback(
    (problem: ContestProblem, lang: string) =>
      ownerId ? `codeforge:contest-draft:${ownerId}:${slug}:${problem.problemId}:${lang}` : null,
    [slug, ownerId]
  )
  const saveDraft = (value: string) => {
    setCode(value)
    if (!selectedProblem) return
    const key = draftKey(selectedProblem, language)
    if (key) {
      try {
        localStorage.setItem(key, value)
      } catch {
        /* Storage may be disabled. */
      }
    }
  }
  const openProblem = useCallback(
    (problem: ContestProblem, requestedLanguage: string) => {
      const supported = problem.languages ?? []
      const nextLanguage = supported.includes(requestedLanguage)
        ? requestedLanguage
        : (supported[0] ?? 'python')
      selectedLabel.current = problem.label
      setSelectedProblem(problem)
      setLanguage(nextLanguage)
      let initial = problem.starters?.[nextLanguage] ?? ''
      if (!initial && problem.mode === 'FUNCTIONAL' && problem.signature) {
        initial = Admin.generateStarter(problem.signature, nextLanguage)
      }
      const key = draftKey(problem, nextLanguage)
      if (key) {
        try {
          initial = localStorage.getItem(key) ?? initial
        } catch {
          /* Storage may be disabled. */
        }
      }
      setCode(initial)
      setLastSubmissionVerdict(null)
    },
    [draftKey]
  )

  const fetchContest = useCallback((replace = false) => {
    if (authLoading || typeof slug !== 'string') return Promise.resolve()
    return detailGate.read(detailScope, replace, async read => {
      try {
        const res = await api.get(`/contests/${slug}`, { signal: read.signal })
        if (!read.current()) return
        const summary = parseContestSummary(res.data)
        if (summary.slug !== slug || !isUtcInstant(res.data.serverTime) || !Array.isArray(res.data.problems)) throw new Error('Contest details unavailable')
        const nextContest: Contest = { ...summary, serverTime:res.data.serverTime, problems:res.data.problems }
        const epoch = Date.parse(nextContest.serverTime)
        serverAnchor.current = { epoch, monotonic:performance.now() }
        setServerNow(epoch)
        setContest(nextContest)
        setDetailError('')
        setDetailRetryAt(null)
        const identity = detailScope
        if (nextContest.problems?.length) {
          if (loadedIdentity.current !== identity || !selectedLabel.current) {
            loadedIdentity.current = identity
            openProblem(nextContest.problems[0]!, 'cpp')
          } else {
            const updated = nextContest.problems.find(p => p.label === selectedLabel.current)
            if (updated) setSelectedProblem(updated)
          }
        }
      } catch (err) {
        if (!read.current()) return
        const statusCode = isAxiosError(err) ? err.response?.status : undefined
        const seconds = statusCode === 429 && isAxiosError(err)
          ? boundedRetrySeconds(err.response?.headers['retry-after']) : null
        setDetailRetryAt(seconds === null ? null : Date.now() + seconds * 1000)
        setDetailError(statusCode === 404 ? 'Contest not found.' : statusCode === 429
          ? 'Contest details are temporarily rate limited. Try again when available.'
          : 'Contest details could not be verified. Try again.')
      } finally {
        if (read.current()) setLoading(false)
      }
    })
  }, [slug, authLoading, detailScope, openProblem, detailGate])

  useEffect(() => {
    if (detailRetryAt === null) return
    const timer = setTimeout(() => setDetailRetryAt(null), Math.max(0, detailRetryAt-Date.now()))
    return () => clearTimeout(timer)
  }, [detailRetryAt])

  const fetchStandings = useCallback(async () => {
    if (authLoading || typeof slug !== 'string' || !standingsScope) return
    if (standingsInFlight.current?.scope === standingsScope) return
    if (standingsCooldown.current?.scope === standingsScope &&
        standingsCooldown.current.until > Date.now()) return
    const requestId = ++standingsSerial.current
    standingsInFlight.current = { scope: standingsScope, requestId }
    setStandings(previous => beginStandings(previous, standingsScope, requestId))
    try {
      const res = await api.get(`/contests/${slug}/leaderboard`)
      const parsed = parseStandings(res.data, slug)
      if (!parsed) {
        setStandings(previous => finishStandings(previous, standingsScope, requestId, {
          kind: 'error', message: 'Standings response could not be verified. Try again.',
          retainPrevious: false, retryAt: null,
        }))
        return
      }
      setStandings(previous => finishStandings(previous, standingsScope, requestId, {
        kind: 'ready', data: parsed,
      }))
    } catch (err) {
      const statusCode = isAxiosError(err) ? err.response?.status : undefined
      const seconds = statusCode === 429 && isAxiosError(err)
        ? boundedRetrySeconds(err.response?.headers['retry-after']) : null
      const retryAt = seconds === null ? null : Date.now() + seconds * 1000
      // A late response from another contest or session must not replace the
      // current board or start a cooldown for its new identity.
      if (retryAt !== null && standingsInFlight.current?.requestId === requestId)
        standingsCooldown.current = { scope: standingsScope, until: retryAt }
      setStandings(previous => finishStandings(previous, standingsScope, requestId, {
        kind: 'error',
        message: statusCode === 429
          ? 'Standings requests are temporarily limited. Try again when available.'
          : 'Standings are unavailable. Try again.',
        retainPrevious: statusCode === undefined || statusCode === 429 || statusCode >= 500,
        retryAt,
      }))
    } finally {
      if (standingsInFlight.current?.requestId === requestId) standingsInFlight.current = null
    }
  }, [slug, authLoading, standingsScope])

  useEffect(() => {
    if (board.retryAt === null) return
    const retryAt = board.retryAt
    const timer = setTimeout(() => {
      setStandings(previous =>
        previous.scope === standingsScope && previous.retryAt === retryAt
          ? { ...previous, retryAt: null } : previous
      )
    }, Math.max(0, retryAt - Date.now()))
    return () => clearTimeout(timer)
  }, [board.retryAt, standingsScope])

  useEffect(() => {
    const release = detailGate.mount(detailScope)
    void fetchContest()
    return release
  }, [fetchContest, detailGate, detailScope])

  useEffect(() => {
    if (activeTab === 'standings') {
      void fetchStandings()
      const interval = setInterval(() => void fetchStandings(), 15000)
      return () => clearInterval(interval)
    }
  }, [activeTab, fetchStandings])

  useEffect(() => {
    if (!contest) return
    // Use elapsed monotonic time from the actual server clock snapshot only
    // for UI guidance; the server still decides admission and deadlines.
    const timer = setInterval(() => {
      const anchor = serverAnchor.current
      setServerNow(anchor.epoch + Math.max(0, performance.now() - anchor.monotonic))
    }, 1000)
    return () => clearInterval(timer)
  }, [contest])

  const handleRegister = async () => {
    setActionError('')
    setActionNotice('')
    setBusy(true)
    try {
      const response = await api.post(`/contests/${slug}/register`)
      if (response.data?.ok !== true || response.data?.status !== 'REGISTERED') throw new Error('Registration not confirmed')
      setActionNotice('Successfully registered for contest!')
      await fetchContest(true)
    } catch (err) {
      setActionError(registrationErrorMessage(isAxiosError(err) ? err.response?.data?.error?.code : undefined))
    } finally {
      setBusy(false)
    }
  }

  const handleWithdraw = async () => {
    if (!confirm('Are you sure you want to withdraw from this contest?')) return
    setActionError('')
    setActionNotice('')
    setBusy(true)
    try {
      const response = await api.post(`/contests/${slug}/withdraw`)
      if (response.data?.ok !== true || response.data?.status !== 'WITHDRAWN') throw new Error('Withdrawal not confirmed')
      setActionNotice('Successfully withdrawn from contest')
      await fetchContest(true)
    } catch (err) {
      setActionError(registrationErrorMessage(isAxiosError(err) ? err.response?.data?.error?.code : undefined))
    } finally {
      setBusy(false)
    }
  }

  const handleSubmitCode = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedProblem || !code.trim()) return
    setActionError('')
    setActionNotice('')
    setSubmitting(true)
    setLastSubmissionVerdict('SUBMITTING...')
    try {
      const content = JSON.stringify([slug, selectedProblem.label, language, code])
      if (pendingAdmission.current?.content !== content)
        pendingAdmission.current = { content, key: crypto.randomUUID() }
      const res = await api.post(`/contests/${slug}/submit`, {
        problemLabel: selectedProblem.label,
        language,
        code,
        idempotencyKey: pendingAdmission.current.key,
      })
      pendingAdmission.current = null
      const subId = res.data.id || res.data.submissionId
      setLastSubmissionId(subId)
      setLastSubmissionVerdict(res.data.state ?? 'QUEUED')
      setActionNotice(
        `Submission accepted into judge queue (ID: ${subId ? subId.slice(0, 8) : ''}...)`
      )

      // Poll submission status from contest submissions endpoint
      let attempts = 0
      const poll = setInterval(async () => {
        attempts++
        try {
          const subRes = await api.get(`/contests/${slug}/submissions`)
          const matching = Array.isArray(subRes.data)
            ? subRes.data.find((s: any) => s.id === subId)
            : null
          if (matching) {
            if (['TERMINAL', 'FINISHED', 'DEAD_LETTER'].includes(matching.state)) {
              setLastSubmissionVerdict(matching.verdict || matching.state)
              clearInterval(poll)
              setSubmitting(false)
              await fetchContest(true)
              if (activeTab === 'standings') await fetchStandings()
            } else {
              setLastSubmissionVerdict(matching.state)
            }
          }
        } catch {
          // ignore poll error
        }
        if (attempts > 40) {
          clearInterval(poll)
          setSubmitting(false)
        }
      }, 1500)
    } catch (err: any) {
      setActionError(err?.response?.data?.message ?? 'Submission rejected')
      setLastSubmissionVerdict('ERROR')
      setSubmitting(false)
    }
  }

  const handleFileDispute = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!disputeReason.trim()) return
    setActionError('')
    setActionNotice('')
    setBusy(true)
    try {
      const desc = disputeReason.trim()
      await api.post(`/contests/${slug}/disputes`, {
        type: 'STATEMENT_AMBIGUITY',
        description: desc.length >= 10 ? desc : `${desc} - contest problem objection`,
      })
      setActionNotice('Contest dispute filed successfully! Contest staff will review it.')
      setShowDisputeModal(false)
      setDisputeReason('')
    } catch (err: any) {
      setActionError(err?.response?.data?.message ?? 'Failed to file dispute')
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <div className={styles.wrap}><p className={styles.state} role="status">Loading contest details…</p></div>
  if (detailError || !contest) return (
    <div className={styles.wrap}><div className={styles.state}>
      <p role="alert">{detailError || 'Contest details could not be verified.'}</p>
      <button type="button" className={styles.textAction} disabled={detailRetryAt !== null} onClick={()=>{setLoading(true);void fetchContest()}}>Retry contest details</button>
      <Link href="/contests" className={styles.textAction}>Back to contest schedule</Link>
    </div></div>
  )

  const status = schedulePhase(contest, serverNow)
  const registration = registrationState(contest, serverNow, user)
  const isSealed = status === 'upcoming' && contest.problems.length === 0

  return (
    <div className={styles.detailWrap}>
      <Link href="/contests" className={styles.back}>← Contest schedule</Link>
      {actionError && (
        <div className={styles.feedback} role="alert"><span>{actionError}</span><button type="button" onClick={()=>setActionError('')}>Dismiss</button></div>
      )}
      {actionNotice && (
        <div className={styles.feedback} role="status"><span>{actionNotice}</span><button type="button" onClick={()=>setActionNotice('')}>Dismiss</button></div>
      )}
      <header className={styles.detailHeader}>
        <div className={styles.detailCopy}>
          <span className={styles.kicker}>Global contest · {statusLabel[contest.status]}</span>
          <h1>{contest.title}</h1>
          <p>{contest.description||'Published competitive programming event.'}</p>
          <div className={styles.detailTags}><span>{contest.isRated?'Rated contest':'Unrated contest'}</span><span>{contest.participantCount} / {contest.capacity} registered</span></div>
        </div>
        <section className={styles.entry} aria-labelledby="entry-title">
          <span className={styles.kicker}>Your entry</span><h2 id="entry-title">Registration</h2>
          {registration==='registered'?(
            <><p className={styles.registered}><CheckCircle2 size={18} aria-hidden="true"/> Registered</p>
              {canRequestWithdrawal(contest,serverNow)?<button type="button" onClick={handleWithdraw} disabled={busy} className={styles.heroSecondary}>Withdraw</button>:<p>Withdrawal is not currently available.</p>}</>
          ):registration==='closed'?<p>Registration is closed.</p>
          :registration==='not-open'?<p>Registration has not opened yet.</p>
          :registration==='sign-in'?<Link className={styles.heroPrimary} href="/login">Sign in to register</Link>
          :registration==='verify'?<p>Verify your email before registering for contests.</p>
          :registration==='capacity'?<p>Listed capacity is reached. Refresh to check availability.</p>
          :<button type="button" onClick={handleRegister} disabled={busy} className={styles.heroPrimary}>{busy?'Registering...':'Register for Contest'}</button>}
          <p className={styles.entryNote}>Verified account, capacity and applicable rating division are checked by the server at registration. No entry is guaranteed before confirmation.</p>
        </section>
      </header>
      <section className={styles.schedule} aria-label="Published contest schedule">
        <div><span>Contest starts</span><strong>{utcDate(contest.startTime)}</strong></div>
        <div><span>Contest ends</span><strong>{utcDate(contest.endTime)}</strong></div>
        <div><span>Registration opens</span><strong>{contest.registrationOpensAt?utcDate(contest.registrationOpensAt):'Not published'}</strong></div>
        <div><span>Registration closes</span><strong>{contest.registrationClosesAt?utcDate(contest.registrationClosesAt):'Not published'}</strong></div>
        <div><span>Scoreboard freeze</span><strong>{contest.freezeAt?utcDate(contest.freezeAt):'Not scheduled'}</strong></div>
        <div><span>Server snapshot</span><strong>{utcDate(contest.serverTime)}</strong><button className={styles.refreshDetails} type="button" disabled={busy} onClick={()=>void fetchContest()}>Refresh details</button></div>
      </section>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
        <div className="flex gap-2">
          <button
            onClick={() => setActiveTab('problems')}
            aria-pressed={activeTab === 'problems'}
            className={cn(
              'px-4 py-2 rounded-lg text-sm font-semibold transition-colors',
              activeTab === 'problems'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted'
            )}
          >
            Problems ({contest.problems.length})
          </button>
          <button
            onClick={() => setActiveTab('standings')}
            aria-pressed={activeTab === 'standings'}
            className={cn(
              'px-4 py-2 rounded-lg text-sm font-semibold transition-colors flex items-center gap-1.5',
              activeTab === 'standings'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted'
            )}
          >
            <Trophy className="w-4 h-4" /> Standings
          </button>
        </div>

        {contest.isRegistered && (
          <button
            onClick={() => setShowDisputeModal(true)}
            className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border"
          >
            <Flag className="w-3.5 h-3.5" /> File Contest Dispute
          </button>
        )}
      </div>

      {/* Problems Tab */}
      {activeTab === 'problems' && (
        <div>
          {isSealed ? (
            <div className="bg-card border border-border rounded-2xl p-12 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-bold">Problems are Sealed</h2>
              <p className="text-muted-foreground text-sm max-w-md mx-auto">
                Problem statements are not released before the scheduled start. The server controls access for eligible registered competitors. Refresh details after {utcDate(contest.startTime)}.
              </p>
              <button type="button" onClick={()=>void fetchContest()} className={styles.textAction}>Refresh details</button>
            </div>
          ) : contest.problems.length === 0 ? (
            <div className="bg-card border border-border rounded-2xl p-12 text-center text-muted-foreground">
              No problems have been released for this contest.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Problem selector */}
              <div className="lg:col-span-4 space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
                  Problems
                </h3>
                {contest.problems.map(problem => {
                  const isSelected = selectedProblem?.label === problem.label
                  return (
                    <button
                      key={problem.label}
                      onClick={() => {
                        openProblem(problem, language)
                      }}
                      className={cn(
                        'w-full text-left p-3.5 rounded-xl border flex items-center justify-between transition-all',
                        isSelected
                          ? 'border-primary bg-primary/10 shadow-sm'
                          : 'border-border bg-card hover:bg-muted/50'
                      )}
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-8 h-8 rounded-lg bg-primary/20 text-primary font-bold flex items-center justify-center text-sm">
                          {problem.label}
                        </span>
                        <div>
                          <div className="font-semibold text-sm">{problem.title}</div>
                          <div className="text-xs text-muted-foreground font-mono">
                            {problem.points} points
                          </div>
                        </div>
                      </div>
                      {problem.solved && (
                        <span className="text-xs text-green-600 font-semibold flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Solved
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>

              {/* Problem Workspace */}
              <div className="lg:col-span-8 space-y-6">
                {selectedProblem && (
                  <div className="bg-card border border-border rounded-2xl p-6 space-y-6 shadow-sm">
                    <div className="border-b border-border pb-4 flex items-center justify-between">
                      <div>
                        <div className="text-xs font-bold text-primary uppercase tracking-wider">
                          Problem {selectedProblem.label}
                        </div>
                        <h2 className="text-2xl font-bold">{selectedProblem.title}</h2>
                      </div>
                      <div className="text-sm font-mono bg-muted px-3 py-1 rounded-lg">
                        {selectedProblem.points} pts
                      </div>
                    </div>

                    {/* Statement */}
                    {selectedProblem.statementMd && (
                      <div className="prose dark:prose-invert max-w-none text-sm space-y-4">
                        <div className="whitespace-pre-wrap font-sans text-foreground/90 leading-relaxed">
                          {selectedProblem.statementMd}
                        </div>
                        {selectedProblem.inputFormat && (
                          <div>
                            <h4 className="font-bold text-xs uppercase tracking-wider text-muted-foreground mb-1">
                              Input Format
                            </h4>
                            <p className="whitespace-pre-wrap">{selectedProblem.inputFormat}</p>
                          </div>
                        )}
                        {selectedProblem.outputFormat && (
                          <div>
                            <h4 className="font-bold text-xs uppercase tracking-wider text-muted-foreground mb-1">
                              Output Format
                            </h4>
                            <p className="whitespace-pre-wrap">{selectedProblem.outputFormat}</p>
                          </div>
                        )}
                        {selectedProblem.constraints && (
                          <div>
                            <h4 className="font-bold text-xs uppercase tracking-wider text-muted-foreground mb-1">
                              Constraints
                            </h4>
                            <p className="whitespace-pre-wrap font-mono text-xs">
                              {selectedProblem.constraints}
                            </p>
                          </div>
                        )}
                        {selectedProblem.samples && selectedProblem.samples.length > 0 && (
                          <div className="space-y-3 pt-2">
                            <h4 className="font-bold text-xs uppercase tracking-wider text-muted-foreground">
                              Sample Test Cases
                            </h4>
                            {selectedProblem.samples.map((s, idx) => (
                              <div
                                key={idx}
                                className="grid grid-cols-2 gap-3 text-xs font-mono bg-muted/40 p-3 rounded-lg border border-border"
                              >
                                <div>
                                  <div className="text-muted-foreground text-[10px] uppercase font-bold mb-1">
                                    Input
                                  </div>
                                  <pre className="whitespace-pre-wrap">{s.input}</pre>
                                </div>
                                <div>
                                  <div className="text-muted-foreground text-[10px] uppercase font-bold mb-1">
                                    Output
                                  </div>
                                  <pre className="whitespace-pre-wrap">{s.output}</pre>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {selectedProblem.mode === 'FUNCTIONAL' && selectedProblem.signature && (
                      <div className="rounded border border-border p-3 text-sm">
                        <p>
                          Implement <code>{selectedProblem.signature.name}</code> using the provided
                          method signature. The judge supplies JSON arguments; return the result.
                        </p>
                        <pre className="mt-2 whitespace-pre-wrap break-words text-xs">
                          {JSON.stringify(selectedProblem.signature, null, 2)}
                        </pre>
                      </div>
                    )}
                    {/* Code Editor and Submit */}
                    <form
                      onSubmit={handleSubmitCode}
                      className="space-y-4 pt-4 border-t border-border"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <label className="text-xs font-semibold uppercase text-muted-foreground">
                            Language
                          </label>
                          <select
                            value={language}
                            onChange={e => openProblem(selectedProblem, e.target.value)}
                            className="text-xs rounded-lg border border-border bg-background p-1.5 font-medium"
                          >
                            {(selectedProblem.languages ?? []).map(lang => (
                              <option key={lang} value={lang}>
                                {(
                                  {
                                    cpp: 'C++',
                                    python: 'Python',
                                    java: 'Java',
                                    javascript: 'JavaScript',
                                  } as Record<string, string>
                                )[lang] ?? lang}
                              </option>
                            ))}
                          </select>
                        </div>

                        {lastSubmissionVerdict && (
                          <div className="flex items-center gap-2 text-xs">
                            <span className="text-muted-foreground">Verdict:</span>
                            <span
                              className={cn(
                                'font-mono font-bold px-2 py-0.5 rounded',
                                lastSubmissionVerdict === 'ACCEPTED'
                                  ? 'bg-green-500/20 text-green-600 dark:text-green-400'
                                  : lastSubmissionVerdict === 'QUEUED' ||
                                      lastSubmissionVerdict === 'RUNNING'
                                    ? 'bg-blue-500/20 text-blue-600'
                                    : 'bg-red-500/20 text-red-600 dark:text-red-400'
                              )}
                            >
                              {lastSubmissionVerdict}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="relative">
                        <textarea
                          rows={12}
                          required
                          value={code}
                          onChange={e => saveDraft(e.target.value)}
                          placeholder="// Write your solution here..."
                          className="w-full font-mono text-xs p-4 rounded-xl border border-border bg-muted/20 text-foreground focus:outline-none focus:ring-1 focus:ring-primary leading-relaxed"
                        />
                      </div>

                      <div className="flex items-center justify-between">
                        <p className="text-xs text-muted-foreground">
                          {status === 'running'
                            ? 'Penalty applies for incorrect submissions on solved problems (+20 min).'
                            : 'Contest is not currently running.'}
                        </p>
                        <button
                          type="submit"
                          disabled={submitting || status !== 'running' || !contest.isRegistered}
                          className="px-6 py-2 rounded-xl bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-all flex items-center gap-2 shadow-sm disabled:opacity-50"
                        >
                          <Send className="w-4 h-4" />
                          {submitting ? 'Evaluating...' : 'Submit Code'}
                        </button>
                      </div>
                    </form>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Standings Tab */}
      {activeTab === 'standings' && (
        <div className="space-y-4">
          {board.status === 'error' && leaderboardData && (
            <div role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-foreground">
              {board.error} Showing the last successful snapshot, not current standings.
            </div>
          )}
          {board.status === 'loading' && leaderboardData && (
            <p role="status" className="text-sm text-muted-foreground">Refreshing standings; showing the last successful snapshot.</p>
          )}
          {leaderboardData?.isFrozen && (
            <div className="p-4 rounded-xl bg-amber-500/15 border border-amber-500 text-amber-700 dark:text-amber-400 text-sm font-medium flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 flex-shrink-0" />
              <span>
                {board.status === 'error' || board.status === 'loading' ? 'Last successful scoreboard was frozen as of' : 'Scoreboard is frozen as of'}{' '}
                {leaderboardData.frozenAt
                  ? new Date(leaderboardData.frozenAt).toLocaleTimeString()
                  : 'freeze time'}
                . Submissions during the freeze period appear as pending (?) and will be revealed
                after finalization.
              </span>
            </div>
          )}

          <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-border flex items-center justify-between text-xs text-muted-foreground">
              <span>
                As of:{' '}
                {leaderboardData?.asOfTime
                  ? new Date(leaderboardData.asOfTime).toLocaleTimeString()
                  : 'No successful snapshot'}
              </span>
              <button
                type="button"
                onClick={() => void fetchStandings()}
                disabled={board.status === 'loading' || board.retryAt !== null}
                className="flex items-center gap-1 hover:text-foreground text-xs disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Refresh Standings
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs font-semibold text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 text-left w-16">#</th>
                    <th className="px-4 py-3 text-left">Competitor</th>
                    <th className="px-4 py-3 text-center">Score</th>
                    <th className="px-4 py-3 text-center">Penalty</th>
                    {contest.problems.map(p => (
                      <th key={p.label} className="px-4 py-3 text-center font-bold">
                        {p.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border font-sans">
                  {!leaderboardData ? (
                    <tr>
                      <td colSpan={4 + contest.problems.length} className="px-4 py-12 text-center text-muted-foreground">
                        {board.status === 'error'
                          ? <span role="alert">{board.error}</span>
                          : <span role="status">Loading standings...</span>}
                      </td>
                    </tr>
                  ) : leaderboardData.entries.length === 0 ? (
                    <tr>
                      <td colSpan={4 + contest.problems.length} className="px-4 py-12 text-center text-muted-foreground">
                        {board.status === 'ready' ? 'No competitors on the scoreboard yet.' : 'Last successful snapshot contained no competitors.'}
                      </td>
                    </tr>
                  ) : (
                    leaderboardData.entries.map(entry => (
                      <tr key={entry.userId} className="hover:bg-muted/30 transition-colors">
                        <td className="px-4 py-3 font-mono font-bold text-xs">
                          {entry.rank === 1
                            ? '🥇 1'
                            : entry.rank === 2
                              ? '🥈 2'
                              : entry.rank === 3
                                ? '🥉 3'
                                : entry.rank}
                        </td>
                        <td className="px-4 py-3 font-medium">
                          {entry.displayName ?? entry.username}
                        </td>
                        <td className="px-4 py-3 text-center font-mono font-bold text-primary">
                          {entry.score}
                        </td>
                        <td className="px-4 py-3 text-center font-mono text-xs text-muted-foreground">
                          {entry.penalty}
                        </td>
                        {contest.problems.map(p => {
                          const cell = problemCell(entry.problemResults[p.label])
                          return (
                            <td key={p.label} className="px-3 py-3 text-center font-mono text-xs font-semibold">
                              {cell.mark !== '-' && (
                                <div className={cell.kind === 'solved' ? 'text-green-600 dark:text-green-400' : 'text-red-500'}>
                                  {cell.mark}
                                </div>
                              )}
                              {cell.mark === '-' && !cell.pending && <span className="text-muted-foreground">-</span>}
                              {cell.solveTimeMinutes !== null && (
                                <div className="text-[10px] text-muted-foreground font-mono">{cell.solveTimeMinutes}m</div>
                              )}
                              {cell.pending && (
                                <span aria-label="Pending frozen submission" className="inline-block px-2 py-0.5 rounded bg-amber-500/20 text-amber-600">?</span>
                              )}
                            </td>
                          )
                        })}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Dispute Modal */}
      {showDisputeModal && (
        <div className="fixed inset-0 bg-background/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleFileDispute}
            className="bg-card border border-border rounded-2xl p-6 max-w-lg w-full space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-lg font-bold">File Contest Dispute</h3>
              <button
                type="button"
                onClick={() => setShowDisputeModal(false)}
                className="text-muted-foreground hover:text-foreground text-sm"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Submit a formal dispute regarding a problem specification or submission verdict.
              Contest organizers review disputes before final rating settlement.
            </p>

            <div>
              <label className="text-xs font-semibold block mb-1">Problem Label</label>
              <select
                value={disputeProblemLabel}
                onChange={e => setDisputeProblemLabel(e.target.value)}
                className="w-full text-sm rounded-lg border border-border bg-background p-2"
              >
                {contest.problems.map(p => (
                  <option key={p.label} value={p.label}>
                    Problem {p.label}: {p.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold block mb-1">Reason / Explanation</label>
              <textarea
                rows={4}
                required
                value={disputeReason}
                onChange={e => setDisputeReason(e.target.value)}
                placeholder="Explain the discrepancy or test case issue..."
                className="w-full text-sm rounded-lg border border-border bg-background p-2.5"
              />
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowDisputeModal(false)}
                className="px-4 py-2 border border-border text-sm rounded-lg hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2 bg-primary text-primary-foreground font-semibold text-sm rounded-lg hover:bg-primary/90 disabled:opacity-50"
              >
                {busy ? 'Submitting...' : 'Submit Dispute'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
