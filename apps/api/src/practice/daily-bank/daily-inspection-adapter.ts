import { assertContestVersionValidated } from '../../contests/validation.js'
import { canonical, hash } from '../package.js'

/** Existing package/reference validator, deliberately separate from isolation authority.
 * This adapter is not an authorization verifier and never certifies a runtime.
 * No production caller, scheduler or API route is installed.
 */
export const dailyInspectionValidation = Object.freeze({
  canonical,
  hash,
  validateVersion: assertContestVersionValidated,
})
