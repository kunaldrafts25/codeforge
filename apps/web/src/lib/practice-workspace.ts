export type PracticeJob = {
  id:string; versionId:string; kind:'RUN'|'SUBMIT'; language:string; source?:string
  state:string; verdict:string|null; createdAt:string; startedAt:string|null; finishedAt:string|null
  diagnostics?:string
  result?:{ passed:number; total:number; timeMs:number|null; memoryKb:number|null }
  samples?:{ stdout:string; stderr:string; outcome:string }[]
}
export const practiceJobId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function obj(v:unknown):Record<string,unknown>|undefined {
  return v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:undefined
}
const token=/^[A-Z][A-Z0-9_]{0,63}$/
const timestamp=(v:unknown):v is string=>typeof v==='string'&&v.length<=40&&Number.isFinite(Date.parse(v))
const optionalTimestamp=(v:unknown):v is string|null=>v===null||timestamp(v)
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
const measurement=(v:unknown):v is number|null=>v===null||(typeof v==='number'&&Number.isFinite(v)&&v>=0)

/** Current editor projection only; older revisions remain accessible through the owner-scoped history route. */
export function readCurrentJob(value:unknown,id:string,versionId:string):PracticeJob {
  const row=obj(value)
  if(!row||!practiceJobId.test(id)||!practiceJobId.test(versionId)||row.id!==id||row.versionId!==versionId||
      (row.kind!=='RUN'&&row.kind!=='SUBMIT')||typeof row.language!=='string'||
      typeof row.state!=='string'||!token.test(row.state)||
      (row.verdict!==null&&(typeof row.verdict!=='string'||!token.test(row.verdict)))||
      !timestamp(row.createdAt)||!optionalTimestamp(row.startedAt)||!optionalTimestamp(row.finishedAt)||
      (row.source!==undefined&&typeof row.source!=='string')||
      (row.diagnostics!==undefined&&typeof row.diagnostics!=='string'))throw new Error('Current revision result unavailable')
  const result=obj(row.result)
  if(row.result!==undefined&&row.result!==null&&(!result||!count(result.passed)||!count(result.total)||
      result.passed>result.total||!measurement(result.timeMs)||!measurement(result.memoryKb)))throw new Error('Result metrics unavailable')
  let samples:PracticeJob['samples']
  // The server only exposes public run output. Never render submitted-case
  // outputs, even if an unexpected response includes a samples field.
  if(row.kind==='RUN'&&row.samples!==undefined){
    if(!Array.isArray(row.samples)||row.samples.length>100)throw new Error('Run output unavailable')
    samples=row.samples.map(raw=>{
      const s=obj(raw)
      if(!s||typeof s.stdout!=='string'||typeof s.stderr!=='string'||typeof s.outcome!=='string'||!token.test(s.outcome))throw new Error('Run output unavailable')
      return {stdout:s.stdout,stderr:s.stderr,outcome:s.outcome}
    })
  }
  return {id,versionId,kind:row.kind,language:row.language,state:row.state,verdict:row.verdict,createdAt:row.createdAt,
    startedAt:row.startedAt,finishedAt:row.finishedAt,
    ...(typeof row.source==='string'?{source:row.source}:{}),
    ...(typeof row.diagnostics==='string'?{diagnostics:row.diagnostics}:{}),
    ...(result?{result:{passed:result.passed as number,total:result.total as number,timeMs:result.timeMs as number|null,memoryKb:result.memoryKb as number|null}}:{}),
    ...(samples?{samples}:{})}
}
export function practiceResultLabel(job:PracticeJob):string {
  return job.kind==='SUBMIT'?'Judged submission':job.verdict==='RUN_COMPLETE'?'Custom input run · not scored':'Practice run · not scored'
}
export function showPassedChecks(job:PracticeJob):boolean {
  return Boolean(job.result&&(job.kind==='SUBMIT'||job.verdict!=='RUN_COMPLETE'))
}
export function activePracticeJob(job:PracticeJob):boolean {
  return ['QUEUED','COMPILING','RUNNING'].includes(job.state)
}
