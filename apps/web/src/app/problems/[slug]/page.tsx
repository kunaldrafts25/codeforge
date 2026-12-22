'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import {
  Admin, PRACTICE_LANGUAGES, PRACTICE_RUNTIME_MEMORY_ALLOWANCE_KB, type PracticeSignature,
} from '@codeforge/shared'
import dynamic from 'next/dynamic'
import { ArrowLeft, ArrowRight, BookOpen, CheckCircle2, Clock3, Code2, LockKeyhole } from 'lucide-react'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useJudgeCapability } from '@/lib/useStudyResource'
import { activePracticeJob, practiceJobId, practiceResultLabel, readCurrentJob, showPassedChecks, type PracticeJob } from '@/lib/practice-workspace'
import styles from './workspace.module.css'

type Viewer = NonNullable<ReturnType<typeof useAuth>['user']>
type Language = (typeof PRACTICE_LANGUAGES)[number]
type Problem = {
  id:string; versionId?:string; title:string; statementMd:string; constraints:string
  inputFormat:string; outputFormat:string; languages:Language[]
  mode:string; signature:PracticeSignature|null
  samples:{input:string;output:string;explanation:string|null}[]
  starters:Partial<Record<string,string>>; hints:string[]; editorial:string
  limits?:{timeMs:number;memoryKb:number;outputKb:number}
}
const Markdown = dynamic(() => import('@codeforge/ui').then(m=>m.Markdown),{ssr:false})
const defaultCode:Record<string,string>={
  cpp:'#include <iostream>\nint main() {\n  return 0;\n}\n',
  python:'# Read stdin and write stdout.\n',
  java:'public class Main {\n  public static void main(String[] args) {\n  }\n}\n',
  javascript:'// Read stdin and write stdout.\n',
}

export default function ProblemPage() {
  const { slug }=useParams()
  const { user, loading }=useAuth()
  if(loading)return <div className={styles.wrap}><p className={styles.state} role="status">Checking your account…</p></div>
  if(typeof slug!=='string')return <div className={styles.wrap}><p className={styles.state} role="alert">Problem is unavailable.</p></div>
  // Private draft/result state belongs to one account and problem route.
  return <Workspace key={slug+':'+(user?.id??'guest')} slug={slug} user={user} />
}

function Workspace({slug,user}:{slug:string;user:Viewer|null}) {
  const ownerId=user?.id
  const judge=useJudgeCapability()
  const [problem,setProblem]=useState<Problem|null>(null)
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [retry,setRetry]=useState(0)
  const [language,setLanguage]=useState<Language>('cpp')
  const [code,setCode]=useState('')
  const [codeReady,setCodeReady]=useState(false)
  const [loadedDraftKey,setLoadedDraftKey]=useState<string|null>(null)
  const [loadedLanguageKey,setLoadedLanguageKey]=useState<string|null>(null)
  const [draftNotice,setDraftNotice]=useState('')
  const [customInput,setCustomInput]=useState('')
  const [notice,setNotice]=useState('')
  const [busy,setBusy]=useState(false)
  const [cancelBusy,setCancelBusy]=useState(false)
  const [selectedId,setSelectedId]=useState<string|null>(null)
  const [job,setJob]=useState<PracticeJob|null>(null)
  const [jobLoading,setJobLoading]=useState(false)
  const [jobError,setJobError]=useState('')
  const pending=useRef<{fingerprint:string;key:string}|null>(null)
  const submitting=useRef(false)
  const mounted=useRef(false)
  const jobSerial=useRef(0)
  const read=useRef<{id:string;controller:AbortController;serial:number}|null>(null)
  const selection=useRef<string|null>(null)
  const draftKey=user&&problem?`codeforge:practice:${user.id}:${problem.id}:${language}`:null
  const languageKey=user&&problem?`codeforge:practice:${user.id}:${problem.id}:language`:null
  const executionEnabled=judge.resource.state==='ready'&&judge.resource.data.enabled
  const starter=useCallback(()=>{
    if(problem?.starters[language])return problem.starters[language]!
    if(problem?.mode==='FUNCTIONAL'&&problem.signature)return Admin.generateStarter(problem.signature,language)
    return defaultCode[language]??''
  },[problem,language])

  useEffect(()=>{
    mounted.current=true
    return ()=>{mounted.current=false;read.current?.controller.abort();jobSerial.current++}
  },[])

  useEffect(()=>{
    const controller=new AbortController()
    setLoading(true);setError('')
    void (async()=>{
      try{
        let p:Problem
        try{p=(await api.get<Problem>(`/practice/problems/${slug}`,{signal:controller.signal})).data}
        catch(e){
          if(controller.signal.aborted)return
          if((e as {response?:{status?:number}}).response?.status!==404)throw e
          const legacy=(await api.get(`/problems/${slug}`,{signal:controller.signal})).data
          p={...legacy,mode:legacy.judgeMode,signature:null,languages:[...PRACTICE_LANGUAGES],starters:{},hints:[],editorial:''}
        }
        if(controller.signal.aborted)return
        if(!p||!practiceJobId.test(p.id)||(p.versionId!==undefined&&(typeof p.versionId!=='string'||!practiceJobId.test(p.versionId)))||
            typeof p.title!=='string'||typeof p.statementMd!=='string'||
            !Array.isArray(p.languages)||!p.languages.length||!p.languages.every(l=>PRACTICE_LANGUAGES.includes(l))||
            !Array.isArray(p.samples)||!Array.isArray(p.hints)||!p.starters)throw new Error('Invalid problem projection')
        setProblem(p);setCodeReady(false);setLanguage(p.languages[0]??'cpp')
      }catch{
        if(!controller.signal.aborted){setProblem(null);setError('Problem or sample data is unavailable. Please try again.')}
      }finally{if(!controller.signal.aborted)setLoading(false)}
    })()
    return ()=>controller.abort()
  },[slug,retry])

  useEffect(()=>{
    if(!problem)return
    setCodeReady(false)
    try{
      const saved=languageKey?localStorage.getItem(languageKey):null
      if(saved&&problem.languages.includes(saved as Language))setLanguage(saved as Language)
    }catch{setDraftNotice('Browser storage is unavailable. Copy your code before leaving.')}
    setLoadedLanguageKey(languageKey)
  },[languageKey,problem])
  useEffect(()=>{
    if(!problem||loadedLanguageKey!==languageKey)return
    setLoadedDraftKey(null)
    try{
      const saved=draftKey?localStorage.getItem(draftKey):null
      setCode(saved??starter())
      setDraftNotice(draftKey?'Drafts are saved in this browser for your account, problem and language.':'Sign in to preserve your draft in this browser.')
    }catch{
      setCode(starter());setDraftNotice('Browser storage is unavailable. Copy your code before leaving.')
    }
    setLoadedDraftKey(draftKey);setCodeReady(true)
  },[draftKey,starter,problem,loadedLanguageKey,languageKey])
  useEffect(()=>{
    if(!codeReady||!draftKey||loadedDraftKey!==draftKey||loadedLanguageKey!==languageKey)return
    try{localStorage.setItem(draftKey,code)}
    catch{setDraftNotice('Draft could not be saved. Copy your code before leaving.')}
  },[code,codeReady,draftKey,loadedDraftKey,loadedLanguageKey,languageKey])

  const openJob=useCallback(async(id:string):Promise<boolean>=>{
    const version=problem?.versionId
    if(!mounted.current||!ownerId||!version||!practiceJobId.test(id))return false
    read.current?.controller.abort()
    const controller=new AbortController(), serial=++jobSerial.current
    read.current={id,controller,serial}
    if(selection.current!==id)setJob(null)
    selection.current=id;setSelectedId(id);setJobError('');setJobLoading(true)
    try{
      const response=await api.get<unknown>(`/practice/jobs/${id}`,{signal:controller.signal})
      if(!mounted.current||controller.signal.aborted||jobSerial.current!==serial)return false
      const parsed=readCurrentJob(response.data,id,version)
      setJob(parsed)
      const url=new URL(window.location.href);url.searchParams.set('job',id);window.history.replaceState(null,'',url)
      return true
    }catch{
      if(mounted.current&&!controller.signal.aborted&&jobSerial.current===serial){
        setJob(null);setJobError('This result is unavailable for the current problem revision. Refresh it or open your private history.')
      }
      return false
    }finally{
      if(read.current?.serial===serial)read.current=null
      if(mounted.current&&jobSerial.current===serial)setJobLoading(false)
    }
  },[problem?.versionId,ownerId])

  useEffect(()=>{
    if(!ownerId||!problem)return
    const id=new URL(window.location.href).searchParams.get('job')
    if(id&&practiceJobId.test(id)){
      if(problem.versionId)void openJob(id)
      else setJobError('This problem has no published executable revision. Historical results remain in your private history.')
    }
  },[ownerId,problem,openJob])

  async function send(kind:'sample'|'custom'|'submit'){
    if(!problem?.versionId||!user||!executionEnabled||!codeReady||!code.length||submitting.current)return
    const body={problemId:problem.id,versionId:problem.versionId,language,code,...(kind==='custom'?{input:customInput}:{})}
    const fingerprint=JSON.stringify([kind,body])
    if(pending.current?.fingerprint!==fingerprint)pending.current={fingerprint,key:crypto.randomUUID()}
    submitting.current=true;setBusy(true);setNotice('Sending job…')
    // The previous result is not the result of the newly requested action.
    read.current?.controller.abort();jobSerial.current++;read.current=null;selection.current=null
    setSelectedId(null);setJob(null);setJobError('');setJobLoading(false)
    try{
      const response=await api.post(kind==='submit'?'/practice/submit':'/practice/runs',{...body,idempotencyKey:pending.current.key})
      const id=response.data?.id
      if(typeof id!=='string'||!practiceJobId.test(id))throw new Error('Job admission not confirmed')
      pending.current=null
      if(!mounted.current)return
      // The server acknowledged the id. Preserve it for reload/recovery even
      // when the following owner-scoped status read temporarily fails.
      const url=new URL(window.location.href);url.searchParams.set('job',id);window.history.replaceState(null,'',url)
      const opened=await openJob(id)
      if(mounted.current)setNotice(opened?'Job saved. Latest status is below.':'Job admitted. Status could not be loaded; refresh the job or open history.')
    }catch(e){
      if(mounted.current)setNotice((e as {response?:{data?:{error?:{message?:string}}}}).response?.data?.error?.message??'Request interrupted. Retry the same action to recover the same job.')
    }finally{submitting.current=false;if(mounted.current)setBusy(false)}
  }

  const jobId=job?.id, jobState=job?.state
  useEffect(()=>{
    if(!jobId||!jobState||!['QUEUED','COMPILING','RUNNING'].includes(jobState))return
    let requests=0
    const timer=setInterval(()=>{
      if(read.current?.id===jobId)return
      if(++requests>30){clearInterval(timer);setNotice('Automatic updates paused. Refresh the job to check its server status.');return}
      void openJob(jobId)
    },2000)
    return ()=>clearInterval(timer)
  },[jobId,jobState,openJob])
  async function cancelJob(){
    if(!job||cancelBusy||!activePracticeJob(job))return
    const id=job.id;setCancelBusy(true)
    try{await api.post(`/practice/jobs/${id}/cancel`,{});if(mounted.current&&selection.current===id)await openJob(id)}
    catch{if(mounted.current&&selection.current===id)setNotice('Cancellation could not be confirmed. Refresh the job.')}
    finally{if(mounted.current)setCancelBusy(false)}
  }

  if(loading)return <div className={styles.wrap}><p className={styles.state} role="status">Loading problem…</p></div>
  if(!problem)return <div className={styles.wrap}><div className={styles.state}><p role="alert">{error}</p>
    <button type="button" className={styles.textAction} onClick={()=>setRetry(n=>n+1)}>Retry problem</button><Link href="/problems" className={styles.textAction}>Back to problems</Link></div></div>
  const disabled=!executionEnabled||!problem.versionId||!user||busy||!codeReady||!code.length
  return (
    <div className={styles.shell}>
      <div className={styles.wrap}>
        <Link href="/problems" className={styles.back}><ArrowLeft size={17} aria-hidden="true"/> Problem catalog</Link>
        <header className={styles.header}>
          <div><span className={styles.kicker}>Coding practice</span><h1>{problem.title}</h1>
            <p>{problem.versionId?'Published problem revision':'Legacy statement · no executable published revision'}</p></div>
          <Link href="/practice/history" className={styles.headerLink}>Your practice history <ArrowRight size={17} aria-hidden="true"/></Link>
        </header>
        <div className={styles.capability}>
          {judge.resource.state==='loading'?<p role="status">Checking execution availability…</p>
          :judge.resource.state==='error'?<><p role="alert">Judge availability could not be checked. You can still read and draft.</p><button type="button" className={styles.textAction} onClick={judge.retry}>Retry availability</button></>
          :<p role="status">{judge.resource.data.reason??(executionEnabled?'Execution available. The server checks each request.':'Execution unavailable. You can still prepare a draft.')}</p>}
          {!problem.versionId&&<p>Run and submit require a published executable revision.</p>}
        </div>
        <div className={styles.workspace}>
          <section aria-labelledby="statement-title" className={styles.statement}>
            <div className={styles.panelHead}><BookOpen size={20} aria-hidden="true"/><h2 id="statement-title">Problem statement</h2></div>
            <Markdown md={problem.statementMd}/>
            <section className={styles.section}><h3>Constraints</h3><Markdown md={problem.constraints}/></section>
            <section className={styles.section}><h3>Input format</h3><Markdown md={problem.inputFormat}/><h3>Output format</h3><Markdown md={problem.outputFormat}/></section>
            <section className={styles.section} aria-labelledby="examples-title">
              <h3 id="examples-title">Public examples</h3>
              {problem.samples.length===0&&<p>No public samples are available.</p>}
              {problem.samples.map((sample,i)=><div key={i} className={styles.example}>
                <h4>Sample {i+1}</h4>
                <div className={styles.exampleGrid}><div><span>Input</span><pre>{sample.input}</pre></div>
                <div><span>Expected output</span><pre>{sample.output}</pre></div></div>
                {sample.explanation&&<Markdown md={sample.explanation}/>}
              </div>)}
            </section>
            {(problem.hints.length>0||problem.editorial)&&<section className={styles.section}><h3>Review your approach</h3>
              {problem.hints.map((hint,i)=><details key={i}><summary>Hint {i+1}</summary><Markdown md={hint}/></details>)}
              {problem.editorial&&<details><summary>Editorial</summary><Markdown md={problem.editorial}/></details>}
            </section>}
          </section>
          <div className={styles.editorColumn}>
            <section aria-labelledby="editor-title" className={styles.editor}>
              <div className={styles.panelHead}><Code2 size={21} aria-hidden="true"/><h2 id="editor-title">Your code draft</h2></div>
              <div className={styles.editorMeta}>
                <label>Language<select aria-label="Language" value={language} onChange={e=>{
                  setCodeReady(false);setLoadedDraftKey(null);setLanguage(e.target.value as Language)
                  try{if(languageKey)localStorage.setItem(languageKey,e.target.value)}
                  catch{setDraftNotice('Language could not be saved. Copy your code before leaving.')}
                }}>{problem.languages.map(l=><option key={l} value={l}>{l}</option>)}</select></label>
                {problem.limits&&<span><Clock3 size={15} aria-hidden="true"/> {problem.limits.timeMs} ms per case</span>}
              </div>
              <label className={styles.codeLabel}>Code<textarea aria-label="Code" spellCheck={false} value={code} disabled={!codeReady}
                onChange={e=>setCode(e.target.value)} maxLength={65536}/></label>
              <div className={styles.draftLine}><p role="status">{draftNotice||'Preparing your draft…'}</p>
                <button type="button" className={styles.secondary} disabled={!codeReady} onClick={()=>{if(window.confirm('Replace this draft with starter code?'))setCode(starter())}}>Reset to starter</button></div>
              {problem.limits&&<details className={styles.limits}><summary>Execution resource limits</summary>
                <p>Measured sandbox memory limit: {problem.limits.memoryKb+PRACTICE_RUNTIME_MEMORY_ALLOWANCE_KB[language]} KiB (includes {PRACTICE_RUNTIME_MEMORY_ALLOWANCE_KB[language]} KiB runtime allowance). Memory verdicts use measured consumption; allocation exceptions below this limit are runtime errors.</p>
              </details>}
              <label className={styles.inputLabel}>Custom input<textarea aria-label="Custom input" maxLength={65536} value={customInput} onChange={e=>setCustomInput(e.target.value)}/></label>
              <p className={styles.help}>{problem.mode==='FUNCTIONAL'?'Use an ordered JSON argument array matching the published function signature.':'Provide stdin for a custom run.'} A custom run is not a scored submission.</p>
              <div className={styles.actions}>
                <button type="button" disabled={disabled} onClick={()=>void send('sample')} className={styles.secondary}>Run sample</button>
                <button type="button" disabled={disabled} onClick={()=>void send('custom')} className={styles.secondary}>Run custom input</button>
                <button type="button" disabled={disabled} onClick={()=>void send('submit')} className={styles.primary}>Submit</button>
              </div>
              <p className={styles.help}>Run checks public samples or your input. Submit sends your solution for judging against the published revision’s tests.</p>
              {!user&&<Link href="/login" className={styles.textAction}><LockKeyhole size={15} aria-hidden="true"/> Sign in to run or submit</Link>}
              {!executionEnabled&&<p className={styles.help}>Run and submit will open after isolated execution is verified.</p>}
            </section>
            <section aria-labelledby="result-title" className={styles.result}>
              <div className={styles.panelHead}><CheckCircle2 size={20} aria-hidden="true"/><h2 id="result-title">Execution result</h2></div>
              {notice&&<p role="status" className={styles.feedback}>{notice}</p>}
              {jobLoading&&<p role="status">Checking server job status…</p>}
              {jobError&&<div className={styles.feedback}><p role="alert">{jobError}</p>{selectedId&&<button type="button" className={styles.textAction} onClick={()=>void openJob(selectedId)}>Retry selected job</button>}</div>}
              {!job&&!jobLoading&&!jobError&&<p className={styles.help}>A run or judged submission result will appear here after the server admits a job.</p>}
              {job&&<article className={styles.job}>
                <span className={styles.resultKind}>{practiceResultLabel(job)}</span>
                <h3>Server status: {job.verdict??job.state}</h3>
                <p>{job.language} · {new Date(job.createdAt).toLocaleString()}</p>
                <p>{job.startedAt?'Execution started.':activePracticeJob(job)?'Waiting for execution.':'No execution start recorded.'}</p>
                {job.startedAt&&<p>Queue wait: {Math.max(0,new Date(job.startedAt).getTime()-new Date(job.createdAt).getTime())} ms</p>}
                {job.result&&<div className={styles.measurements}>
                  {showPassedChecks(job)&&<p>Passed {job.result.passed}/{job.result.total} {job.kind==='RUN'?'run checks':'judged checks'}.</p>}
                  <p>Execution CPU: {job.result.timeMs??'unavailable'} ms · Sandbox peak memory: {job.result.memoryKb??'unavailable'} KiB.</p>
                </div>}
                {job.diagnostics&&<div><h4>Compiler diagnostics</h4><pre aria-label="Compiler diagnostics">{job.diagnostics}</pre></div>}
                {job.samples?.map((sample,i)=><div key={i} className={styles.output}>
                  <h4>Run output {i+1} · {sample.outcome}</h4>
                  <p>Standard output</p><pre aria-label="Standard output">{sample.stdout}</pre>
                  {sample.stderr&&<><p>Standard error</p><pre aria-label="Standard error">{sample.stderr}</pre></>}
                </div>)}
                <div className={styles.actions}>
                  {activePracticeJob(job)&&<button type="button" className={styles.secondary} disabled={cancelBusy} onClick={()=>void cancelJob()}>Cancel job</button>}
                  <button type="button" className={styles.secondary} onClick={()=>void openJob(job.id)}>Refresh job</button>
                </div>
                {job.source!==undefined&&<details><summary>Source for this job</summary><pre>{job.source}</pre></details>}
              </article>}
              <Link href="/practice/history" className={styles.textAction}>View private practice history <ArrowRight size={16} aria-hidden="true"/></Link>
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}
