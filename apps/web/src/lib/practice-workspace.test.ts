import { describe,expect,it } from 'vitest'
import { readCurrentJob, practiceResultLabel, showPassedChecks, activePracticeJob } from './practice-workspace'
const id='20000000-0000-4000-8000-000000000001', version='30000000-0000-4000-8000-000000000001'
const run={id,versionId:version,kind:'RUN',language:'python',state:'TERMINAL',verdict:'ACCEPTED',
  createdAt:'2026-01-01T12:00:00.000Z',startedAt:'2026-01-01T12:00:01.000Z',finishedAt:'2026-01-01T12:00:02.000Z',
  result:{passed:1,total:1,timeMs:5,memoryKb:100},samples:[{stdout:'3',stderr:'',outcome:'ACCEPTED'}]}
describe('current revision practice result',()=>{
  it('distinguishes run and custom completion from a judged submission without awarding a solve',()=>{
    const r=readCurrentJob(run,id,version);expect(practiceResultLabel(r)).toBe('Practice run · not scored');expect(showPassedChecks(r)).toBe(true)
    const custom=readCurrentJob({...run,verdict:'RUN_COMPLETE'},id,version);expect(practiceResultLabel(custom)).toBe('Custom input run · not scored');expect(showPassedChecks(custom)).toBe(false)
    const judged=readCurrentJob({...run,kind:'SUBMIT',samples:[{stdout:'private-marker',stderr:'',outcome:'ACCEPTED'}]},id,version)
    expect(practiceResultLabel(judged)).toBe('Judged submission');expect(showPassedChecks(judged)).toBe(true);expect(judged.samples).toBeUndefined();expect(JSON.stringify(judged)).not.toContain('private-marker')
  })
  it('rejects another job or revision and distinguishes pending or malformed data',()=>{
    expect(()=>readCurrentJob(run,'20000000-0000-4000-8000-000000000002',version)).toThrow()
    expect(()=>readCurrentJob(run,id,'30000000-0000-4000-8000-000000000002')).toThrow()
    expect(()=>readCurrentJob({...run,result:{...run.result,passed:2}},id,version)).toThrow()
    const pending=readCurrentJob({...run,state:'QUEUED',verdict:null,startedAt:null,finishedAt:null,result:null,samples:[]},id,version)
    expect(activePracticeJob(pending)).toBe(true);expect(pending.result).toBeUndefined();expect(showPassedChecks(pending)).toBe(false)
  })
})
