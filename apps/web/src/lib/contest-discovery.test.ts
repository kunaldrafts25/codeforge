import { describe,expect,it } from 'vitest'
import { parseContestList,parseContestSummary,isUtcInstant,contestCategory,scheduleDuration,schedulePhase,registrationState,canRequestWithdrawal,registrationErrorMessage,utcDate } from './contest-discovery'
const c={id:'20000000-0000-4000-8000-000000000001',slug:'fixture-contest',title:'Fixture contest',description:null,
  status:'SCHEDULED',startTime:'2026-01-01T10:00:00.000Z',endTime:'2026-01-01T11:30:00.000Z',registrationOpensAt:'2026-01-01T08:00:00.000Z',
  registrationClosesAt:'2026-01-01T09:45:00.000Z',freezeAt:null,capacity:20,participantCount:3,isRated:true,isRegistered:false}
const before=Date.parse('2026-01-01T07:00:00Z'),open=Date.parse('2026-01-01T09:00:00Z'),closed=Date.parse('2026-01-01T09:45:00Z')
describe('published contest discovery',()=>{
  it('projects only actual public directory values and rejects private/malformed or duplicate input',()=>{
    const list=parseContestList([{...c,private:'marker',divisionMax:1500}]);expect(list).toEqual([c]);expect(contestCategory(list[0]!)).toBe('upcoming')
    expect(parseContestList([])).toEqual([])
    for(const v of [null,[{...c,status:'DRAFT'}],[{...c,ownerClubId:'private'}],[{...c,endTime:c.startTime}],[c,c]])expect(()=>parseContestList(v)).toThrow()
  })
  it('uses explicit UTC schedule and actual duration, not an invented countdown',()=>{
    const summary=parseContestSummary(c)
    expect(utcDate(c.startTime)).toMatch(/10:00.*UTC/)
    expect(isUtcInstant('1')).toBe(false)
    expect(isUtcInstant('2027-02-30T09:00:00.000Z')).toBe(false)
    expect(scheduleDuration(summary)).toBe('1h 30m')
    expect(schedulePhase({...summary,status:'CANCELLED'},open)).toBe('ended')
    expect(schedulePhase(summary,Date.parse(c.endTime))).toBe('ended')
  })
  it('distinguishes registration conditions without claiming server approval or changing authority',()=>{
    const s=parseContestSummary(c)
    expect(registrationState(s,before,{emailVerified:true})).toBe('not-open')
    expect(registrationState(s,open,null)).toBe('sign-in')
    expect(registrationState(s,open,{emailVerified:false})).toBe('verify')
    expect(registrationState(s,open,{emailVerified:true})).toBe('check')
    expect(registrationState({...s,participantCount:20},open,{emailVerified:true})).toBe('capacity')
    expect(registrationState(s,closed,{emailVerified:true})).toBe('closed')
    expect(registrationState({...s,isRegistered:true},closed,{emailVerified:true})).toBe('registered')
    expect(canRequestWithdrawal({...s,isRegistered:true},open)).toBe(true)
    expect(canRequestWithdrawal({...s,isRegistered:true},closed)).toBe(false)
    expect(registrationErrorMessage('INELIGIBLE_RATING')).toContain('rating')
    expect(registrationErrorMessage('unknown')).not.toContain('registered')
  })
})
