'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, CalendarDays, Clock3, ShieldCheck, Users } from 'lucide-react'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { contestCategory, parseContestList, scheduleDuration, statusLabel, utcDate, type ContestSummary } from '@/lib/contest-discovery'
import styles from './contest.module.css'

type Category = 'running' | 'upcoming' | 'past'
type Resource = { state:'loading' } | { state:'error' } | { state:'ready'; rows:ContestSummary[] }
const tabs:{ key:Category; label:string }[]=[{key:'running',label:'Live Now'},{key:'upcoming',label:'Upcoming'},{key:'past',label:'Past'}]

export default function ContestsPage() {
  const { user, loading }=useAuth()
  if(loading) return <div className={styles.shell}><div className={styles.wrap}><p className={styles.state} role="status">Checking account…</p></div></div>
  return <ContestDirectory key={user?.id??'guest'} />
}

function ContestDirectory() {
  const [resource,setResource]=useState<Resource>({state:'loading'})
  const [tab,setTab]=useState<Category>('running')
  const [attempt,setAttempt]=useState(0)
  useEffect(()=>{
    const controller=new AbortController()
    setResource({state:'loading'})
    void api.get('/contests',{signal:controller.signal})
      .then(response=>{if(!controller.signal.aborted)setResource({state:'ready',rows:parseContestList(response.data)})})
      .catch(()=>{if(!controller.signal.aborted)setResource({state:'error'})})
    return ()=>controller.abort()
  },[attempt])
  const rows=resource.state==='ready'?resource.rows:[]
  const filtered=rows.filter(c=>contestCategory(c)===tab).sort((a,b)=>tab==='past'
    ? Date.parse(b.startTime)-Date.parse(a.startTime):Date.parse(a.startTime)-Date.parse(b.startTime))
  return (
    <div className={styles.shell}>
      <div className={styles.wrap}>
        <header className={styles.hero}>
          <div><span className={styles.kicker}>Competition calendar</span><h1>Make your practice count.</h1>
            <p>Find published global contests, understand the schedule and check entry requirements before competing.</p>
          </div>
          <div className={styles.heroNote}><ShieldCheck size={25} aria-hidden="true"/><strong>Fair competition</strong><span>Server-recorded results. Registration and eligibility checked by the contest service.</span></div>
        </header>
        <section aria-labelledby="directory-title" className={styles.directory}>
          <div className={styles.sectionHeading}><div><span className="cf-eyebrow">Global events</span><h2 id="directory-title">Competitive Contests</h2></div>
            <p>Times shown in UTC · Club-specific contests are not available in this directory.</p>
          </div>
          <div className={styles.filters} role="group" aria-label="Contest schedule filter">
            {tabs.map(({key,label})=><button type="button" key={key} aria-pressed={tab===key} onClick={()=>setTab(key)}>
              {label}{resource.state==='ready'&&<span aria-hidden="true">{rows.filter(c=>contestCategory(c)===key).length}</span>}
            </button>)}
            {resource.state==='ready'&&<button type="button" className={styles.refresh} onClick={()=>setAttempt(n=>n+1)}>Refresh schedule</button>}
          </div>
          {resource.state==='loading'&&<p className={styles.state} role="status">Loading contests…</p>}
          {resource.state==='error'&&<div className={styles.state}><p role="alert">Contest availability could not be loaded. Try again.</p><button type="button" className={styles.textAction} onClick={()=>setAttempt(n=>n+1)}>Retry contests</button></div>}
          {resource.state==='ready'&&!filtered.length&&<div className={styles.state}>
            <h3>No {tab==='running'?'live':tab} contests currently.</h3>
            <p>{tab==='running'?'Check the upcoming schedule to plan your next event.':'Check another schedule category or refresh for new published events.'}</p>
            {tab==='running'&&rows.some(c=>contestCategory(c)==='upcoming')&&<button type="button" className={styles.textAction} onClick={()=>setTab('upcoming')}>View upcoming contests <ArrowRight size={16} aria-hidden="true"/></button>}
          </div>}
          {resource.state==='ready'&&filtered.length>0&&<ul className={styles.events}>
            {filtered.map(c=><li key={c.id}>
              <Link href={'/contests/'+c.slug} className={styles.event}>
                <div className={styles.dateBlock}><CalendarDays size={21} aria-hidden="true"/><span>{utcDate(c.startTime)}</span></div>
                <div className={styles.eventCopy}>
                  <div className={styles.tags}><span>{statusLabel[c.status]}</span><span>{c.isRated?'Rated':'Unrated'}</span>{c.isRegistered&&<span>Registered</span>}</div>
                  <h3>{c.title}</h3>{c.description&&<p>{c.description}</p>}
                  <div className={styles.eventMeta}><span><Clock3 size={15} aria-hidden="true"/> {scheduleDuration(c)}</span><span><Users size={15} aria-hidden="true"/> {c.participantCount} / {c.capacity} registered</span>{c.freezeAt&&<span><ShieldCheck size={15} aria-hidden="true"/> Scoreboard freeze scheduled</span>}</div>
                </div>
                <span className={styles.eventAction}>Contest details <ArrowRight size={18} aria-hidden="true"/></span>
              </Link>
            </li>)}
          </ul>}
        </section>
      </div>
    </div>
  )
}
