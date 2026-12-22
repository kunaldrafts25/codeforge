'use client'

import { useEffect, useState, useRef } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, ArrowRight, BookOpen, LockKeyhole } from 'lucide-react'
import { isAxiosError } from 'axios'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { quizOutcomeLabel } from '@/lib/quiz-result'
import { parseReviewedResult, resultBreakdown, type ReviewedResult } from '@/lib/reviewed-result'
import { createDetailReadGate } from '@/lib/contest-detail-read'
import styles from './result.module.css'

type State = {kind:'loading'}|{kind:'active'}|{kind:'missing'}|{kind:'error'}|{kind:'ready';result:ReviewedResult}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i

export default function ResultPage() {
  const { id } = useParams<{ id: string }>()
  const { user, loading } = useAuth()
  return <div className={styles.shell}><div className={styles.wrap}>
    <Link href="/aptitude" className={styles.back}><ArrowLeft size={16} aria-hidden="true"/>All tests</Link>
    {loading ? <p className={styles.state} role="status">Checking your session…</p> :
      typeof id !== 'string' || !uuid.test(id) ? <p className={styles.state} role="alert">Result not found.</p> :
      !user ? <section className={styles.state}><h1>Your assessment result</h1><p>Sign in to view your private result.</p><Link href="/login" className={styles.primary}>Sign in <ArrowRight size={16} aria-hidden="true"/></Link></section> :
      <PrivateResult key={user.id+':'+id} id={id} ownerId={user.id}/>}
  </div></div>
}

function PrivateResult({ id, ownerId }: { id:string; ownerId:string }) {
  const [state, setState] = useState<State>({kind:'loading'})
  const [retry, setRetry] = useState(0)
  const gate = useRef(createDetailReadGate()).current
  const scope = ownerId + ':' + id
  useEffect(() => {
    const release = gate.mount(scope)
    setState({kind:'loading'})
    void gate.read(scope, false, async read => {
      try {
        const response = await api.get(`/quiz/attempts/${id}/result`, {signal:read.signal})
        if (!read.current()) return
        setState({kind:'ready',result:parseReviewedResult(response.data)})
      } catch (error) {
        if (!read.current()) return
        const status = isAxiosError(error) ? error.response?.status : undefined
        const code = isAxiosError(error) ? error.response?.data?.error?.code : undefined
        setState({kind:status===409 && code==='ATTEMPT_ACTIVE'?'active':status===404?'missing':'error'})
      }
    })
    return release
  }, [gate,scope,id,retry])

  if(state.kind==='loading') return <p className={styles.state} role="status">Loading your assessment result…</p>
  if(state.kind==='active') return <section className={styles.state}><h1>Your attempt is still active</h1><p>Results are available after submission or expiry. Your server deadline has not changed.</p><Link href={`/aptitude/attempts/${id}`} className={styles.primary}>Return to attempt <ArrowRight size={16} aria-hidden="true"/></Link></section>
  if(state.kind==='missing') return <section className={styles.state}><h1>Result not found</h1><p role="alert">This result is not available to your account.</p></section>
  if(state.kind==='error') return <section className={styles.state}><h1>Could not load your result</h1><p role="alert">The result could not be verified. Your score has not been inferred.</p><button type="button" className={styles.primary} onClick={()=>setRetry(n=>n+1)}>Retry result</button></section>
  const result=state.result
  return <>
    <header className={styles.hero}>
      <div>
        <span className={styles.kicker}><LockKeyhole size={14} aria-hidden="true"/> Private assessment result</span>
        <h1>{result.title}</h1>
        <p>Submitted <time dateTime={result.submittedAt}>{new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',dateStyle:'medium',timeStyle:'short'}).format(new Date(result.submittedAt))} UTC</time></p>
      </div>
      <div className={styles.score}>
        <span>Recorded score</span>
        <p>{result.rawScore===null?'Score unavailable':`Score: ${result.rawScore} / ${result.maxScore}`}</p>
        <small>A calibrated percentile is not available for this test.</small>
      </div>
    </header>
    <section className={styles.section} aria-labelledby="outcomes-heading">
      <div className={styles.sectionHead}><h2 id="outcomes-heading">Understand your result</h2><p>{result.responses.length} recorded {result.responses.length===1?'response':'responses'}</p></div>
      <dl className={styles.breakdown}>{resultBreakdown(result).map(row=><div key={row.outcome}><dt>{row.label}</dt><dd>{row.count}</dd></div>)}</dl>
      <p className={styles.note}>Counts describe the server’s recorded outcomes; points may differ because the assessment’s scoring rules apply.</p>
    </section>
    <section className={styles.section} aria-labelledby="response-heading">
      <div className={styles.sectionHead}><h2 id="response-heading">Question-by-question</h2><p>In assessment order</p></div>
      {result.responses.length===0?<p role="status" className={styles.state}>No response details are available.</p>:<ol className={styles.responses}>{result.responses.map((r,index)=><li key={r.questionId}>
        <span className={styles.number}>Question {index+1}</span>
        <span className={styles.outcome}>{quizOutcomeLabel(r.outcome)}</span>
        <span className={styles.points}>{r.pointsAwarded} {Math.abs(r.pointsAwarded)===1?'point':'points'}</span>
      </li>)}</ol>}
    </section>
    <footer className={styles.next}><div><BookOpen size={22} aria-hidden="true"/><div><h2>Ready for another assessment?</h2><p>Choose a reviewed test when you are ready.</p></div></div><Link href="/aptitude" className={styles.primary}>Browse assessments <ArrowRight size={16} aria-hidden="true"/></Link></footer>
  </>
}
