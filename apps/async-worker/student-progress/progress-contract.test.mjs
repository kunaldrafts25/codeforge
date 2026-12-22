import test from 'node:test';
import assert from 'node:assert/strict';
import {projectProgress} from './progress-contract.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const subjectId=id(1);
const day=(d,h='12')=>'2026-12-'+String(d).padStart(2,'0')+'T'+h+':00:00.000Z';
const r=(n,canonical,kind='PRACTICE',d=18,more={})=>({subjectId,attemptId:id(n),
 canonicalActivityId:id(canonical),immutableVersionId:id(canonical+1000),kind,
 revision:1,status:kind==='PRACTICE'?'ACCEPTED':'COMPLETED',attemptCompletedAt:day(d),recordedAt:day(d),...more});
const c=(n,canonical,kind='PRACTICE',d=18,more={})=>({challengeId:id(n),canonicalActivityId:id(canonical),
 immutableVersionId:id(canonical+1000),kind,day:day(d).slice(0,10),publishedAt:day(d-1),...more});
const p=(receipts=[],dailyAssignments=[],asOf=day(22))=>projectProgress({subjectId,asOf,receipts,dailyAssignments});
test('empty history has truthful zero values and no inferred contest rating',()=>{
 const x=p(); assert.equal(x.points,0);assert.equal(x.practiceSolved,0);assert.equal(x.objectiveQuizzesCompleted,0);
 assert.equal(x.currentStreak,0);assert.equal(x.longestStreak,0);assert.equal(x.latestActivityDay,null);
 assert.equal(x.contestRating,'AUTHORITATIVE_CONTEST_LEDGER_ONLY');
});
test('once per canonical activity across versions and retries',()=>{
 const a=r(10,100),b=r(11,100,'PRACTICE',19,{immutableVersionId:id(9999)}),q=r(12,101,'OBJECTIVE_QUIZ',19);
 const x=p([a,b,a,q]);assert.equal(x.points,15);assert.equal(x.practiceSolved,1);assert.equal(x.objectiveQuizzesCompleted,1);
 assert.equal(x.activeDays,2);assert.equal(x.longestStreak,2);assert.equal(x.currentStreak,0);
 assert.deepEqual(x,p([q,b,a])); assert.equal(x.projectionDigest.length,64);
});
test('distinct qualified activity kinds and nonqualified cases',()=>{
 const x=p([r(10,100),r(11,100,'OBJECTIVE_QUIZ'),r(12,102,'PRACTICE',20,{status:'NOT_QUALIFIED'}),r(13,103,'OBJECTIVE_QUIZ',21,{status:'NOT_QUALIFIED'})]);
 assert.equal(x.points,15);
});
test('rejudge correction revokes original, fallback independently earns on actual date',()=>{
 const a=r(10,100),rev={...a,revision:2,status:'REVOKED',recordedAt:day(21)},b=r(11,100,'PRACTICE',20);
 const x=p([rev,b,a]);assert.equal(x.points,10);assert.equal(x.latestActivityDay,'2026-12-20');assert.equal(x.activeDays,1);
 assert.equal(p([a,rev]).points,0);assert.equal(p([a,rev,b], [c(77,100)]).dailyChallengesCompleted,0);
});
test('late acceptance uses authoritative original completion timestamps',()=>{
 const a=r(10,100,'PRACTICE',20,{status:'NOT_QUALIFIED'}),re={...a,revision:2,status:'ACCEPTED',recordedAt:day(22)};
 const x=p([re,a],[c(77,100,'PRACTICE',20)]);assert.equal(x.points,10);assert.equal(x.latestActivityDay,'2026-12-20');
 assert.deepEqual(x.dailyChallengeDays,['2026-12-20']);
});
test('schedule version and UTC date match, no daily point multiplier',()=>{
 const a=r(10,100,'PRACTICE',20),b=r(11,101,'OBJECTIVE_QUIZ',21),d=r(12,102,'PRACTICE',22);
 const x=p([a,b,d],[c(77,100,'PRACTICE',20),c(78,101,'OBJECTIVE_QUIZ',21,{immutableVersionId:id(9999)}),c(79,102,'PRACTICE',21-2)]);
 assert.deepEqual(x.dailyChallengeDays,['2026-12-20']);assert.equal(x.points,25);assert.equal(x.currentStreak,3);assert.equal(x.longestStreak,3);
});
test('streak UTC boundary across month, no penalty or backfill from repeated task',()=>{
 const t='2026-11-30T23:59:59.999Z',u='2026-12-01T00:00:00.000Z';
 const a=r(10,100,'PRACTICE',20,{attemptCompletedAt:t,recordedAt:t}),b=r(11,101,'PRACTICE',20,{attemptCompletedAt:u,recordedAt:u});
 const x=p([a,b],[],'2026-12-02T12:00:00.000Z');
 assert.equal(x.currentStreak,2);assert.equal(x.longestStreak,2);
 const y=p([a,b,r(12,100,'PRACTICE',21)]);assert.equal(y.points,x.points);assert.equal(y.currentStreak,0);assert.equal(y.longestStreak,2);
});
test('conflicting duplicates, wrong identity, missing revision, clock regressions fail closed',()=>{
 const a=r(10,100),rev={...a,revision:2,status:'REVOKED',recordedAt:day(21)};
 for(const rows of [[a,{...a,status:'NOT_QUALIFIED'}],[rev],[a,{...rev,revision:3}],[a,{...rev,canonicalActivityId:id(200)}],[a,{...rev,recordedAt:day(17)}],
 [a,{...rev,attemptCompletedAt:day(19)}],[a,{...rev,subjectId:id(2)}]]) assert.throws(()=>p(rows),TypeError);
});
test('malformed/draft/client/future and wrong-kind metadata rejected',()=>{
 const a=r(10,100);
 for(const mutations of [{kind:['PRACTICE']},{kind:'DRAFT_ONLY'},{status:'DRAFT_ONLY'},{status:'COMPLETED'},
 {recordedAt:day(23)},{attemptCompletedAt:'2026-02-30T00:00:00.000Z'}, {attemptCompletedAt:'2026-12-18T00:00:00+05:30'},
 {attemptId:'x'},{revision:1.5},{revision:0},{points:10000},{clientTimestamp:day(18)}]) assert.throws(()=>p([{...a,...mutations}]),TypeError);
 assert.throws(()=>p([r(10,100,'OBJECTIVE_QUIZ',18,{status:'ACCEPTED'})]),TypeError);
 assert.throws(()=>p([],[],day(32)),TypeError);
});
test('daily schedule requires unique published verified-series shape',()=>{
 const a=c(77,100);
 for(const cs of [[a,a],[a,c(78,101)],[a,c(77,101,'PRACTICE',19)],[a,c(78,100,'PRACTICE',19)],
 [c(77,100,'PRACTICE',23)],[{...a,publishedAt:day(18)}],[{...a,day:'2026-02-30'}],[{...a,status:'DRAFT_ONLY'}]]) assert.throws(()=>p([],cs),TypeError);
});
test('receipt shape rejects getters/array holes/prototype/symbols and count bound',()=>{
 const a=r(10,100);
 assert.throws(()=>p([Object.assign(Object.create({}),a)]),TypeError);
 assert.throws(()=>p([{...a,get status(){throw new Error('must not run');}}]),TypeError);
 assert.throws(()=>p(new Array(1)),TypeError);
 assert.throws(()=>p(new Array(10001).fill(a)),TypeError);
 assert.throws(()=>p([a],new Array(3661).fill(c(77,100))),TypeError);
 const rows=[a];rows[Symbol('a')]=1;assert.throws(()=>p(rows),TypeError);
});
test('reordering deterministic under many duplicates and equal times',()=>{
 const rows=[];for(let i=0;i<125;i++){rows.push(r(300+i,500+i));rows.push(r(600+i,500+i));}
 const x=p(rows);assert.equal(x.points,1250);assert.deepEqual(x,p(rows.slice().reverse()));
 assert.equal(Object.isFrozen(x),true);assert.equal(Object.isFrozen(x.dailyChallengeDays),true);
});
