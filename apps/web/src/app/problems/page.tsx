'use client'

import {useEffect,useRef,useState} from 'react'
import Link from 'next/link'
import {ArrowRight,BookOpen,ChevronLeft,ChevronRight,Code2,Search} from 'lucide-react'
import {api} from '@/lib/api'
import {useJudgeCapability} from '@/lib/useStudyResource'
import {createDetailReadGate} from '@/lib/contest-detail-read'
import {catalogueParams,emptyFilters,parseCatalogue,recordedAcceptance,type CatalogueFilters,type CataloguePage} from '@/lib/practice-catalogue'
import styles from './catalogue.module.css'

type State={scope:string;kind:'loading'}|{scope:string;kind:'error'}|{scope:string;kind:'ready';data:CataloguePage}
const difficulties=['all','easy','medium','hard','expert'] as const

export default function ProblemsPage(){
  const [draft,setDraft]=useState<CatalogueFilters>(emptyFilters)
  const [filters,setFilters]=useState<CatalogueFilters>(emptyFilters)
  const [page,setPage]=useState(1)
  const [retry,setRetry]=useState(0)
  const scope=JSON.stringify([filters,page,retry])
  const gate=useRef(createDetailReadGate()).current
  const [state,setState]=useState<State>({scope,kind:'loading'})
  const visible:State=state.scope===scope?state:{scope,kind:'loading'}
  const {resource:capability,retry:retryCapability}=useJudgeCapability()
  useEffect(()=>{
    const release=gate.mount(scope)
    setState({scope,kind:'loading'})
    void gate.read(scope,false,async read=>{
      try{
        const response=await api.get('/problems',{params:catalogueParams(filters,page),signal:read.signal,timeout:8000})
        if(read.current())setState({scope,kind:'ready',data:parseCatalogue(response.data,page)})
      }catch{
        if(read.current())setState({scope,kind:'error'})
      }
    })
    return release
  },[filters,page,scope,gate])

  const applied=filters.search||filters.tag||filters.difficulty!=='all'
  const changeFilters=(next:CatalogueFilters)=>{
    setFilters({search:next.search.trim(),tag:next.tag.trim(),difficulty:next.difficulty})
    setPage(1)
    setRetry(n=>n+1)
  }
  return <div className={styles.shell}><div className={styles.wrap}>
    <header className={styles.hero}>
      <div><span className={styles.kicker}><Code2 size={16} aria-hidden="true"/> Coding practice</span><h1>Problems</h1>
        <p>Pick a published problem for your next study session. Work through the statement, check examples, then submit when judging is available.</p>
      </div>
      <Link className={styles.history} href="/practice/history">Your practice history <ArrowRight size={17} aria-hidden="true"/></Link>
    </header>
    <section className={styles.capability} aria-label="Execution availability">
      <span className={styles.capIcon}><BookOpen size={19} aria-hidden="true"/></span>
      <div><strong>{capability.state==='loading'?'Checking judge availability…':capability.state==='error'?'Judge availability could not be checked.':capability.data.enabled?'Judge available':'Judge currently unavailable'}</strong>
        <p>{capability.state==='ready'?(capability.data.reason||'The server checks each execution request.'): 'Published problem statements remain browsable independently.'}</p></div>
      {capability.state==='error'&&<button type="button" className={styles.secondary} onClick={retryCapability}>Retry availability</button>}
    </section>
    <section aria-labelledby="catalogue-heading" className={styles.catalogue}>
      <div className={styles.sectionHead}><div><span className="cf-eyebrow">Choose your own practice</span><h2 id="catalogue-heading">Published problem catalogue</h2></div><p>Acceptance reflects recorded submissions, not your personal progress.</p></div>
      <form className={styles.filters} onSubmit={e=>{e.preventDefault();changeFilters(draft)}}>
        <label>Search problems<div className={styles.search}><Search size={16} aria-hidden="true"/><input aria-label="Search problems" maxLength={128} value={draft.search} placeholder="Problem title" onChange={e=>setDraft({...draft,search:e.target.value})}/></div></label>
        <label>Difficulty<select aria-label="Difficulty" value={draft.difficulty} onChange={e=>setDraft({...draft,difficulty:e.target.value as CatalogueFilters['difficulty']})}>
          {difficulties.map(d=><option key={d} value={d}>{d.charAt(0).toUpperCase()+d.slice(1)}</option>)}</select></label>
        <label>Filter by tag<input aria-label="Filter by tag" maxLength={64} placeholder="e.g. arrays" value={draft.tag} onChange={e=>setDraft({...draft,tag:e.target.value})}/></label>
        <button type="submit" className={styles.primary}>Apply filters</button>
      </form>
      {applied&&<div className={styles.applied}><span>Applied: {[filters.search&&'Title: '+filters.search,filters.difficulty!=='all'&&'Difficulty: '+filters.difficulty,filters.tag&&'Tag: '+filters.tag].filter(Boolean).join(' · ')}</span>
        <button type="button" className={styles.secondary} onClick={()=>{setDraft(emptyFilters);changeFilters(emptyFilters)}}>Clear filters</button></div>}
      {visible.kind==='loading'?<p role="status" className={styles.state}>Loading published problems…</p>:
        visible.kind==='error'?<div className={styles.state}><p role="alert">The problem catalogue could not be verified. No results are shown.</p><button type="button" className={styles.primary} onClick={()=>setRetry(n=>n+1)}>Retry catalogue</button></div>:
        <>
          <p role="status" className={styles.count}>{visible.data.total} published {visible.data.total===1?'problem':'problems'} matching your filters</p>
          {visible.data.problems.length===0?<div className={styles.state}><strong>{visible.data.total===0?'No matching published problems.':'This page is no longer available.'}</strong><p>{visible.data.total===0?'Try a different title, difficulty or tag.':'Return to the first page to refresh the catalogue.'}</p>{visible.data.total>0&&<button type="button" className={styles.secondary} onClick={()=>setPage(1)}>Return to page one</button>}</div>:
            <ul className={styles.list}>{visible.data.problems.map(problem=><li key={problem.id}><Link className={styles.row} href={`/problems/${problem.slug}`}>
              <div><h3>{problem.title}</h3><div className={styles.tags}><span className={styles.band}>{problem.difficultyBand}</span>{problem.tags.slice(0,3).map((tag,index)=><span key={index}>{tag}</span>)}</div></div>
              <div className={styles.acceptance}><strong>{recordedAcceptance(problem)}</strong><span>{problem.totalSubmissions} recorded {problem.totalSubmissions===1?'submission':'submissions'}</span></div>
              <ChevronRight size={18} aria-hidden="true"/>
            </Link></li>)}</ul>}
          {visible.data.totalPages>1&&<nav aria-label="Problem catalogue pages" className={styles.pagination}>
            <button type="button" className={styles.secondary} disabled={page<=1} onClick={()=>setPage(p=>Math.max(1,p-1))}><ChevronLeft size={16} aria-hidden="true"/>Previous</button>
            <span>Page {visible.data.page} of {visible.data.totalPages}</span>
            <button type="button" className={styles.secondary} disabled={page>=visible.data.totalPages} onClick={()=>setPage(p=>p+1)}>Next<ChevronRight size={16} aria-hidden="true"/></button>
          </nav>}
        </>}
      <p className={styles.note}>Use your private practice history to review your recorded runs and submissions. Daily challenges and tracked streaks are not yet available.</p>
    </section>
  </div></div>
}
