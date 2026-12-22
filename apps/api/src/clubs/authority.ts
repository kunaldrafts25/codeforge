/** Scope-only authority foundation; do not treat it as session auth or a DB access layer.
 * Inputs are fresh, server-read records, never client-provided role or membership claims.
 * No legacy global role or User.organization field confers club authority.
 */
export type ClubRole = 'OWNER' | 'ORGANIZER' | 'SETTER' | 'REVIEWER' | 'MODERATOR' | 'PARTICIPANT'
export type ClubAction =
  | 'readClub'
  | 'manageMemberships'
  | 'createContest'
  | 'readContestDraft'
  | 'editContestDraft'
  | 'createContent'
  | 'readContentDraft'
  | 'editContentDraft'
  | 'reviewContent'
  | 'reviewContest'
  | 'publishApproved'
  | 'moderateContest'
  | 'registerContest'
  | 'readParticipantContest'

type Principal = { userId: string; verified: boolean; banned: boolean }
type ClubRecord = { id: string; status: string }
type MembershipRecord = {
  clubId: string
  userId: string
  role: string
  state: string
  joinedAt: Date | null
  revokedAt: Date | null
}

type Scope = {
  /** The actual persisted owner, or the server-validated club on a create operation. */
  ownerClubId: string | null
  /** Author(s) must be loaded from the exact version/manifest, not accepted from request JSON. */
  authorIds?: readonly string[]
}

const rolePermissions: Readonly<Record<ClubRole, readonly ClubAction[]>> = {
  OWNER: ['readClub', 'manageMemberships', 'createContest', 'readContestDraft', 'editContestDraft',
    'createContent', 'readContentDraft', 'editContentDraft', 'publishApproved', 'moderateContest'],
  ORGANIZER: ['readClub', 'createContest', 'readContestDraft', 'editContestDraft', 'publishApproved', 'moderateContest'],
  SETTER: ['readClub', 'createContent', 'readContentDraft', 'editContentDraft'],
  REVIEWER: ['readClub', 'readContestDraft', 'readContentDraft', 'reviewContent', 'reviewContest'],
  MODERATOR: ['readClub', 'readContestDraft', 'moderateContest'],
  PARTICIPANT: ['readClub', 'registerContest', 'readParticipantContest'],
}

/** Scope/role permission only. Every caller must additionally enforce lifecycle, eligibility,
 * exact immutable approval, quotas, deadline, and data projection in the same transaction
 * as its action. This foundation is not wired to legacy APIs and cannot publish content.
 */
export function authorizeClubAction(input: {
  principal: Principal | null
  club: ClubRecord | null
  membership: MembershipRecord | null
  scope: Scope | null
  action: ClubAction
  at: Date
}): boolean {
  const { principal, club, membership, scope, action, at } = input
  if (!principal || principal.verified !== true || principal.banned !== false || !principal.userId ||
      !club || club.status !== 'ACTIVE' || !club.id ||
      !membership || membership.clubId !== club.id || membership.userId !== principal.userId ||
      membership.state !== 'ACTIVE' || !(membership.joinedAt instanceof Date) ||
      !Number.isFinite(membership.joinedAt.getTime()) || !(at instanceof Date) ||
      !Number.isFinite(at.getTime()) || membership.joinedAt.getTime() > at.getTime() ||
      membership.revokedAt !== null ||
      !scope || scope.ownerClubId !== club.id) return false
  // Reject unknown/inherited/prototype role keys as well as unsupported actions.
  if (!Object.prototype.hasOwnProperty.call(rolePermissions, membership.role)) return false
  if (!rolePermissions[membership.role as ClubRole].includes(action)) return false
  if (action === 'reviewContent' || action === 'reviewContest') {
    const authors = scope.authorIds
    if (!Array.isArray(authors) || authors.length === 0 || authors.some(
      author => typeof author !== 'string' || author.length === 0 || author === principal.userId
    )) return false
  }
  if ((action === 'editContentDraft' || action === 'readContentDraft') && membership.role === 'SETTER') {
    // Setters read/edit their own draft only; the owner role has club-scoped administration.
    if (scope.authorIds?.length !== 1 || scope.authorIds[0] !== principal.userId) return false
  }
  return true
}

/** Legacy public discovery must never expose drafts or not-yet-supported club-owned rows. */
export function legacyPublicContestListing() {
  return { isPublic: true, status: { not: 'DRAFT' as const }, ownerClubId: null }
}

/** Pure embargo precondition for the future scoped contest authoring path.
 * Not wired into legacy manifests: existing synthetic rated fixtures deliberately reuse public
 * practice packages and require an explicit migration. Unknown provenance fails closed.
 */
export function isEmbargoEligible(input: {
  publishedEver: boolean | null
  privateReviewApproved: boolean
  sameClub: boolean
  provenance: 'fresh-private' | 'public-practice' | 'unknown'
}): boolean {
  return input.publishedEver === false && input.privateReviewApproved === true &&
    input.sameClub === true && input.provenance === 'fresh-private'
}

/** Legacy public discovery and admission have no club membership context.
 * Treat missing ownership and draft state as private, not as legacy content.
 */
export function isLegacyPublicContest(contest: {
  ownerClubId: string | null
  isPublic: boolean
  status: string
} | null): boolean {
  return contest !== null && contest.ownerClubId === null &&
    contest.isPublic === true && ['SCHEDULED', 'RUNNING', 'ENDED', 'FINALIZED', 'CANCELLED'].includes(contest.status)
}

export function legacyPublicProblem() {
  return { ownerClubId: null, isPublic: true, status: 'PUBLISHED' as const }
}
