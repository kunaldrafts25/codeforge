import { describe, expect, it } from 'vitest'
import { isLegacyPublicContest, legacyPublicContestListing, legacyPublicProblem } from './authority.js'

describe('legacy public visibility', () => {
  it('requires null club ownership and published non-draft state', () => {
    const visible = { ownerClubId: null, isPublic: true, status: 'SCHEDULED' }
    expect(isLegacyPublicContest(visible)).toBe(true)
    expect(isLegacyPublicContest({ ...visible, ownerClubId: 'private-club' })).toBe(false)
    expect(isLegacyPublicContest({ ...visible, isPublic: false })).toBe(false)
    expect(isLegacyPublicContest({ ...visible, status: 'DRAFT' })).toBe(false)
    expect(isLegacyPublicContest({ ...visible, status: 'UNKNOWN' })).toBe(false)
    expect(isLegacyPublicContest(null)).toBe(false)
    expect(legacyPublicContestListing()).toEqual({ ownerClubId: null, isPublic: true, status: { not: 'DRAFT' } })
    expect(legacyPublicProblem()).toEqual({ ownerClubId: null, isPublic: true, status: 'PUBLISHED' })
  })
})
