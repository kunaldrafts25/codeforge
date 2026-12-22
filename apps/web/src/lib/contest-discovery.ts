export type PublishedStatus = 'SCHEDULED' | 'RUNNING' | 'ENDED' | 'FINALIZED' | 'CANCELLED'
export type ContestSummary = {
  id:string; slug:string; title:string; description:string|null; status:PublishedStatus
  startTime:string; endTime:string; registrationOpensAt:string|null; registrationClosesAt:string|null
  freezeAt:string|null; capacity:number; participantCount:number; isRated:boolean; isRegistered:boolean
}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const statuses=new Set<PublishedStatus>(['SCHEDULED','RUNNING','ENDED','FINALIZED','CANCELLED'])
function record(value:unknown):Record<string,unknown>|undefined {
  return value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:undefined
}
export function isUtcInstant(value:unknown):value is string {
  return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&
    Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value
}
function nullableDate(value:unknown):value is string|null { return value===null||isUtcInstant(value) }
function count(value:unknown):value is number { return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0 }

export function parseContestSummary(value:unknown):ContestSummary {
  const c=record(value)
  if (!c || typeof c.id!=='string'||!uuid.test(c.id)||
      typeof c.slug!=='string'||! /^[a-z0-9-]{1,128}$/.test(c.slug)||
      typeof c.title!=='string'||!c.title.trim()||c.title.length>200||
      (c.description!==null&&typeof c.description!=='string')||
      !statuses.has(c.status as PublishedStatus)||
      !isUtcInstant(c.startTime)||!isUtcInstant(c.endTime)||Date.parse(c.startTime)>=Date.parse(c.endTime)||
      !nullableDate(c.registrationOpensAt)||!nullableDate(c.registrationClosesAt)||!nullableDate(c.freezeAt)||
      !count(c.capacity)||c.capacity<1||!count(c.participantCount)||
      typeof c.isRated!=='boolean'||typeof c.isRegistered!=='boolean'||
      (c.ownerClubId!==undefined&&c.ownerClubId!==null)) throw new Error('Contest projection unavailable')
  return {id:c.id,slug:c.slug,title:c.title,description:c.description,status:c.status as PublishedStatus,
    startTime:c.startTime,endTime:c.endTime,registrationOpensAt:c.registrationOpensAt,
    registrationClosesAt:c.registrationClosesAt,freezeAt:c.freezeAt,capacity:c.capacity,
    participantCount:c.participantCount,isRated:c.isRated,isRegistered:c.isRegistered}
}
export function parseContestList(value:unknown):ContestSummary[] {
  if(!Array.isArray(value)) throw new Error('Contest directory unavailable')
  const seen=new Set<string>()
  return value.map(raw=>{
    const c=parseContestSummary(raw)
    if(seen.has(c.slug)) throw new Error('Contest directory unavailable')
    seen.add(c.slug);return c
  })
}
export function contestCategory(c:ContestSummary):'running'|'upcoming'|'past' {
  return c.status==='RUNNING'?'running':c.status==='SCHEDULED'?'upcoming':'past'
}
export const statusLabel:Record<PublishedStatus,string>={SCHEDULED:'Scheduled',RUNNING:'Running',ENDED:'Ended',FINALIZED:'Finalized',CANCELLED:'Cancelled'}
export function utcDate(value:string):string {
  return new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value))+' UTC'
}
export function scheduleDuration(c:ContestSummary):string {
  const minutes=Math.floor((Date.parse(c.endTime)-Date.parse(c.startTime))/60000)
  if(minutes===0)return 'Under 1 min'
  const hours=Math.floor(minutes/60),mins=minutes%60
  return [hours?hours+'h':'',mins?mins+'m':''].filter(Boolean).join(' ')
}
export function schedulePhase(c:ContestSummary,now:number):'upcoming'|'running'|'ended' {
  if(contestCategory(c)==='past'||now>=Date.parse(c.endTime))return 'ended'
  return now<Date.parse(c.startTime)?'upcoming':'running'
}
// Presentation guidance only; the authenticated registration endpoint rechecks
// all windows, current rating/verification, capacity, club scope and ownership.
export function registrationState(c:ContestSummary,now:number,viewer:{emailVerified:boolean}|null) {
  if(c.isRegistered) return 'registered'
  if(schedulePhase(c,now)==='ended'||(c.registrationClosesAt&&now>=Date.parse(c.registrationClosesAt)))return 'closed'
  if(c.registrationOpensAt&&now<Date.parse(c.registrationOpensAt))return 'not-open'
  if(!viewer)return 'sign-in'
  if(!viewer.emailVerified)return 'verify'
  if(c.participantCount>=c.capacity)return 'capacity'
  return 'check'
}
export function canRequestWithdrawal(c:ContestSummary,now:number):boolean {
  return c.isRegistered&&schedulePhase(c,now)==='upcoming'&&(!c.registrationClosesAt||now<Date.parse(c.registrationClosesAt))
}
export function registrationErrorMessage(code:unknown):string {
  switch(code){
    case 'EMAIL_NOT_VERIFIED':return 'Verify your email before registering for contests.'
    case 'INELIGIBLE_RATING':return 'Your account rating is outside this contest’s eligible division.'
    case 'CAPACITY_EXCEEDED':return 'The contest is full. Refresh to check for changes.'
    case 'REGISTRATION_CLOSED':return 'Registration is currently closed. Refresh to check the published schedule.'
    case 'DISQUALIFIED':return 'Your account is not eligible to register for this contest.'
    case 'CONTEST_NOT_ACTIVE':return 'This contest is not open for registration.'
    case 'WITHDRAWAL_CLOSED':return 'Withdrawal is no longer permitted because registration has closed.'
    default:return 'The request could not be confirmed. Refresh contest details before trying again.'
  }
}
