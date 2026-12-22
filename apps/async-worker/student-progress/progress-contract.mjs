import { createHash } from 'node:crypto';

export const PROGRESS_POLICY = 'codeforge-personal-progress-v1';
export const POINTS = Object.freeze({ PRACTICE: 10, OBJECTIVE_QUIZ: 5 });
const MAX_RECEIPTS = 10000;
const MAX_DAYS = 3660;
const DAY = 86_400_000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function fail(name) { throw new TypeError('Invalid progress snapshot: ' + name); }
// This is an internal value-object boundary for trusted persisted data. Never pass
// request body values to it or treat these structural checks as authorization.
function shape(obj, keys, name) {
  if (!obj || Object.getPrototypeOf(obj) !== Object.prototype) fail(name);
  const own = Reflect.ownKeys(obj);
  if (own.length !== keys.length || keys.some(k => !Object.hasOwn(obj, k))) fail(name);
  for (const key of own) {
    const d = Object.getOwnPropertyDescriptor(obj, key);
    if (!d.enumerable || !Object.hasOwn(d, 'value')) fail(name);
  }
}
function id(value, name) { if (typeof value !== 'string' || !uuid.test(value) || value === '00000000-0000-0000-0000-000000000000') fail(name); }
function timestamp(value, name) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) fail(name);
  const result = Date.parse(value);
  if (!Number.isFinite(result) || result < 0 || new Date(result).toISOString() !== value) fail(name);
  return result;
}
function calendar(value, name) {
  if (typeof value !== 'string') fail(name);
  return timestamp(value + 'T00:00:00.000Z', name);
}
function boundedArray(value, max, name) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value)!==Array.prototype || value.length > max || Reflect.ownKeys(value).length !== value.length+1) fail(name);
  for (let i=0;i<value.length;i++) {
    const d=Object.getOwnPropertyDescriptor(value, String(i));
    if (!d || !Object.hasOwn(d,'value')) fail(name);
  }
}
function kind(value) { if (typeof value !== 'string' || !Object.hasOwn(POINTS, value)) fail('activity kind'); }
function compare(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
function key(r) { return r.kind + ':' + r.canonicalActivityId; }
function date(ms) { return new Date(ms).toISOString().slice(0,10); }
function receipt(r, subjectId, asOf) {
  shape(r, ['subjectId','attemptId','canonicalActivityId','immutableVersionId','kind',
    'revision','status','attemptCompletedAt','recordedAt'], 'receipt fields');
  for (const n of ['subjectId','attemptId','canonicalActivityId','immutableVersionId']) id(r[n],n);
  if (r.subjectId !== subjectId) fail('mixed subject');
  kind(r.kind);
  const valid = r.kind === 'PRACTICE' ? ['ACCEPTED','NOT_QUALIFIED','REVOKED'] : ['COMPLETED','NOT_QUALIFIED','REVOKED'];
  if (!valid.includes(r.status)) fail('status/kind');
  if (!Number.isSafeInteger(r.revision) || r.revision < 1 || r.revision > 1_000_000) fail('revision');
  const completed = timestamp(r.attemptCompletedAt,'attemptCompletedAt');
  const recorded = timestamp(r.recordedAt,'recordedAt');
  if (completed > recorded || recorded > asOf) fail('receipt chronological bounds');
  return { ...r, completed, recorded };
}
function sameIdentity(a,b) {
  return ['subjectId','attemptId','canonicalActivityId','immutableVersionId','kind','attemptCompletedAt'].every(k=>a[k]===b[k]);
}
function exactReceipt(a,b) { return sameIdentity(a,b) && a.revision===b.revision && a.status===b.status && a.recordedAt===b.recordedAt; }
function challenge(c, asOf) {
  shape(c,['day','challengeId','kind','canonicalActivityId','immutableVersionId','publishedAt'], 'schedule fields');
  id(c.challengeId,'challengeId'); id(c.canonicalActivityId,'canonicalActivityId'); id(c.immutableVersionId,'immutableVersionId'); kind(c.kind);
  const day = calendar(c.day,'schedule day');
  // The assignment was published before or at the opening of its UTC day.
  const published = timestamp(c.publishedAt,'publishedAt');
  if (published > day || published > asOf || day > asOf) fail('schedule chronological bounds');
  return c;
}
// Rebuild from an authorization-verified, complete snapshot for exactly one
// subject. The versioned policy owns weights. No mutable award ledger is written.
export function projectProgress(snapshot) {
  shape(snapshot,['subjectId','asOf','receipts','dailyAssignments'],'snapshot');
  id(snapshot.subjectId,'subjectId');
  const asOf=timestamp(snapshot.asOf,'asOf');
  boundedArray(snapshot.receipts,MAX_RECEIPTS,'receipts');
  boundedArray(snapshot.dailyAssignments,MAX_DAYS,'dailyAssignments');
  const groups = new Map();
  for (const raw of snapshot.receipts) {
    const r=receipt(raw,snapshot.subjectId,asOf);
    let revisions=groups.get(r.attemptId);
    if (!revisions) { revisions=new Map(); groups.set(r.attemptId,revisions); }
    const previous=revisions.get(r.revision);
    if (previous && !exactReceipt(previous,r)) fail('conflicting revision');
    if (!previous) revisions.set(r.revision,r);
  }
  const qualified=[];
  for (const revisions of groups.values()) {
    const ordered=[...revisions.values()].sort((a,b)=>a.revision-b.revision);
    const first=ordered[0];
    if(first.revision!==1) fail('incomplete revision history');
    for (let i=1;i<ordered.length;i++) {
      const r=ordered[i], before=ordered[i-1];
      if (!sameIdentity(first,r) || r.revision!==before.revision+1 || r.recorded<before.recorded) fail('inconsistent revision history');
    }
    const latest=ordered.at(-1);
    if (latest.status==='ACCEPTED' || latest.status==='COMPLETED') qualified.push(latest);
  }
  qualified.sort((a,b)=>a.completed-b.completed || compare(a.attemptId,b.attemptId));
  const earned=new Map();
  for (const r of qualified) if (!earned.has(key(r))) earned.set(key(r),r);
  let practiceSolved=0,objectiveQuizzesCompleted=0;
  const days=new Set();
  for (const r of earned.values()) {
    if (r.kind==='PRACTICE') practiceSolved++; else objectiveQuizzesCompleted++;
    days.add(date(r.completed));
  }
  // One assignment per global UTC day and canonical activity; future versions
  // must be independently adjudicated before their receipts enter this module.
  const schedules=new Map(), challengeIds=new Set(), scheduledActivities=new Set();
  for (const raw of snapshot.dailyAssignments) {
    const c=challenge(raw,asOf);
    if (schedules.has(c.day) || challengeIds.has(c.challengeId) || scheduledActivities.has(key(c))) fail('duplicate schedule day/id/activity');
    schedules.set(c.day,c); challengeIds.add(c.challengeId); scheduledActivities.add(key(c));
  }
  const daily=[];
  for(const [day,c] of schedules) {
    const first=earned.get(key(c));
    if (first && date(first.completed)===day && first.immutableVersionId===c.immutableVersionId) daily.push(day);
  }
  daily.sort(compare);
  const earnedDays=[...days].sort(compare);
  let longest=0, streak=0, last=null;
  for(const d of earnedDays) {
    const ms=calendar(d,'earned day');
    streak=last!==null && ms-last===DAY ? streak+1 : 1;
    longest=Math.max(longest,streak);
    last=ms;
  }
  const today=date(asOf), midnight=calendar(today,'today');
  const current=last!==null && midnight-last<=DAY ? streak : 0;
  const result={
    policy:PROGRESS_POLICY, timeZone:'UTC', asOf:snapshot.asOf,
    points:practiceSolved*POINTS.PRACTICE+objectiveQuizzesCompleted*POINTS.OBJECTIVE_QUIZ,
    practiceSolved, objectiveQuizzesCompleted, activeDays:earnedDays.length,
    currentStreak:current,longestStreak:longest,
    dailyChallengesCompleted:daily.length,dailyChallengeDays:daily,
    latestActivityDay:earnedDays.at(-1)??null,
    // Explicitly independent: no rating/ranking award or inference here.
    contestRating:'AUTHORITATIVE_CONTEST_LEDGER_ONLY',
  };
  // Stable checksum for reconciliation, not authorization or a signature.
  return Object.freeze({...result,dailyChallengeDays:Object.freeze(daily),projectionDigest:createHash('sha256').update(JSON.stringify(result)).digest('hex')});
}
