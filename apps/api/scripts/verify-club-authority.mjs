// Dependency-free contract test. Node >=22: node --experimental-strip-types apps/api/scripts/verify-club-authority.mjs
// Node 20 in normal workspace: pnpm --filter @codeforge/api exec tsx scripts/verify-club-authority.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { authorizeClubAction, legacyPublicContestListing, isEmbargoEligible } from '../src/clubs/authority.ts'

const now = new Date('2026-12-22T00:00:00Z')
const joinedAt = new Date('2026-12-01T00:00:00Z')
function context(role, action, overrides = {}) {
  const base = {
    principal: { userId: 'user-a', verified: true, banned: false },
    club: { id: 'club-a', status: 'ACTIVE' },
    membership: { clubId: 'club-a', userId: 'user-a', role, state: 'ACTIVE', joinedAt, revokedAt: null },
    scope: { ownerClubId: 'club-a', authorIds: ['user-b'] },
    action,
    at: now,
  }
  return { ...base, ...overrides }
}

test('club owner can manage club and organizer may schedule approved work, neither reviews', () => {
  assert.equal(authorizeClubAction(context('OWNER', 'manageMemberships')), true)
  assert.equal(authorizeClubAction(context('OWNER', 'createContest')), true)
  assert.equal(authorizeClubAction(context('ORGANIZER', 'publishApproved')), true)
  for (const role of ['ORGANIZER','SETTER','REVIEWER','MODERATOR','PARTICIPANT']) {
    assert.equal(authorizeClubAction(context(role, 'manageMemberships')), false)
  }
  for (const role of ['OWNER','ORGANIZER','SETTER','MODERATOR','PARTICIPANT']) {
    assert.equal(authorizeClubAction(context(role, 'reviewContent')), false)
    assert.equal(authorizeClubAction(context(role, 'reviewContest')), false)
  }
})
test('setters only read/edit their own draft; no reviewer or organizer shortcut', () => {
  assert.equal(authorizeClubAction(context('SETTER', 'createContent')), true)
  for (const action of ['readContentDraft','editContentDraft']) {
    assert.equal(authorizeClubAction(context('SETTER', action)), false)
    assert.equal(authorizeClubAction(context('SETTER', action, {scope:{ownerClubId:'club-a',authorIds:['user-a']}})), true)
    assert.equal(authorizeClubAction(context('SETTER', action, {scope:{ownerClubId:'club-a'}})), false)
  }
  assert.equal(authorizeClubAction(context('SETTER', 'createContest')), false)
  assert.equal(authorizeClubAction(context('REVIEWER', 'editContentDraft')), false)
  assert.equal(authorizeClubAction(context('ORGANIZER', 'readContentDraft')), false)
})
test('reviewer must be distinct from every persisted author and cannot publish', () => {
  for (const action of ['reviewContent','reviewContest']) {
    assert.equal(authorizeClubAction(context('REVIEWER', action)), true)
    for (const authorIds of [undefined,[],['user-a'],['user-b','user-a'],[''],[null]]) {
      assert.equal(authorizeClubAction(context('REVIEWER',action,{scope:{ownerClubId:'club-a',authorIds}})),false)
    }
  }
  assert.equal(authorizeClubAction(context('REVIEWER', 'publishApproved')), false)
})
test('participant scope is candidate-only; moderator cannot publish or review', () => {
  const allowed = new Set(['readClub','registerContest','readParticipantContest'])
  for (const action of ['readClub','registerContest','readParticipantContest','manageMemberships',
    'createContest','readContestDraft','editContestDraft','createContent','readContentDraft',
    'editContentDraft','reviewContent','reviewContest','publishApproved','moderateContest']) {
    assert.equal(authorizeClubAction(context('PARTICIPANT',action)),allowed.has(action))
  }
  assert.equal(authorizeClubAction(context('MODERATOR','moderateContest')),true)
  assert.equal(authorizeClubAction(context('MODERATOR','publishApproved')),false)
})
test('unknown user, club, membership, legacy scope, or foreign club is always denied', () => {
  const base=context('OWNER','manageMemberships')
  for (const override of [
    {principal:null}, {club:null}, {membership:null}, {scope:null},
    {scope:{ownerClubId:null}}, {scope:{ownerClubId:'club-b'}},
    {club:{id:'club-b',status:'ACTIVE'}},
    {membership:{...base.membership,clubId:'club-b'}},
    {membership:{...base.membership,userId:'user-b'}},
    {principal:{...base.principal,userId:'user-b'}},
  ]) assert.equal(authorizeClubAction({...base,...override}),false)
})
test('revocation, invitation, disabled/archived club and unverified/banned user fail closed', () => {
  const base=context('OWNER','manageMemberships')
  for (const override of [
    {principal:{...base.principal,verified:false}},
    {principal:{...base.principal,banned:true}},
    {club:{...base.club,status:'DISABLED'}}, {club:{...base.club,status:'ARCHIVED'}},
    {membership:{...base.membership,state:'INVITED',joinedAt:null}},
    {membership:{...base.membership,state:'REVOKED',revokedAt:now}},
    {membership:{...base.membership,state:'ACTIVE',revokedAt:now}},
    {membership:{...base.membership,joinedAt:null}},
    {membership:{...base.membership,joinedAt:new Date('invalid')}},
    {membership:{...base.membership,joinedAt:new Date('2027-01-01T00:00:00Z')}},
    {at:new Date('invalid')},
  ]) assert.equal(authorizeClubAction({...base,...override}),false)
})
test('global ADMIN/SUPER_ADMIN and prototype/unknown role/action cannot bypass club scope', () => {
  for (const role of ['SUPER_ADMIN','ADMIN','__proto__','constructor','UNKNOWN']) {
    assert.equal(authorizeClubAction(context(role,'manageMemberships')),false)
  }
  assert.equal(authorizeClubAction(context('OWNER','unknownAction')),false)
  assert.equal(authorizeClubAction(context('OWNER','manageMemberships',{
    principal:{userId:'user-a',verified:true,banned:false,role:'SUPER_ADMIN',organization:'club-b'},
    membership:null,
  })),false)
})
test('legacy discovery filters draft and scoped contests before projection', () => {
  assert.deepEqual(legacyPublicContestListing(),{isPublic:true,status:{not:'DRAFT'},ownerClubId:null})
})
test('future embargo policy rejects public, unknown, unreviewed, and foreign material', () => {
  const good={publishedEver:false,privateReviewApproved:true,sameClub:true,provenance:'fresh-private'}
  assert.equal(isEmbargoEligible(good),true)
  for (const override of [
    {publishedEver:true},{publishedEver:null},{privateReviewApproved:false},
    {sameClub:false},{provenance:'public-practice'},{provenance:'unknown'},
  ]) assert.equal(isEmbargoEligible({...good,...override}),false)
})
