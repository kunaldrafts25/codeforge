import { createHash } from 'node:crypto'

// This is schema/freshness verification of a trusted worker's DB advertisement,
// not a signed remote attestation. The worker must run verifyBoundary before
// writing it; database writers remain part of the trusted computing boundary.
const runtimeVersion = 'p2-resident-memory-heap-headroom-typed-checkers-names-2'
const pinnedRunsc = '88a87d5d6d06160d4c144f51f95ec6dd6fe0fc6b02697eb877876683c5b57a91'
// Exact accepted source digests, derived from this campus commit's executor, harness and checker.
// A reviewed change to any one must deliberately update this admission allowlist.
const pinnedSupervisor = '3d65a10fc142a500f3d01b91eec6234f4f85041e32914eac149995c68c829a29'
const pinnedHarness = '0abe437751202203f2f11b0c700177830fa69d5d393506762d7272d5012b8bee'
const pinnedChecker = 'e734506dc12395d3722314a7d5e12d3bae74b15f82279a3f0a9151a85ff0506b'
const digest = /^[a-f0-9]{64}$/
const imageDigest = /^sha256:[a-f0-9]{64}$/
const workerId = /^worker_[a-f0-9]{32}$/
const ttlMs = 45_000
const skewMs = 5_000
const keys = [
  'checkerHash', 'harnessHash', 'image', 'runtimeHash', 'supervisorHash', 'version', 'versions',
].sort()

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function sha256(value: unknown): value is string {
  return typeof value === 'string' && digest.test(value)
}
function time(value: unknown): number {
  return value instanceof Date ? value.getTime() : NaN
}

export function validRuntimeCertificate(value: unknown, now: Date): boolean {
  if (!object(value) || typeof value.id !== 'string' || !workerId.test(value.id) ||
      !sha256(value.policyHash) || !sha256(value.evidenceHash) || !object(value.policy)) return false
  const policy = value.policy
  const actualKeys = Object.keys(policy).sort()
  if (actualKeys.length !== keys.length || actualKeys.some((key, i) => key !== keys[i]) ||
      typeof policy.image !== 'string' || !imageDigest.test(policy.image) ||
      policy.runtimeHash !== pinnedRunsc || policy.version !== runtimeVersion ||
      policy.supervisorHash !== pinnedSupervisor || policy.harnessHash !== pinnedHarness ||
      policy.checkerHash !== pinnedChecker ||
      typeof policy.versions !== 'string' || policy.versions.length > 4096 ||
      !['12.2.0', 'Python 3.11.2', 'v22.20.0'].every(v =>
        (policy.versions as string).includes(v)) ||
      !/(?:^|\s)javac 17\.0\.21\.1(?:\s|$)/.test(policy.versions)) return false
  // All policy fields have been checked as strings. This is the same canonical
  // sorted serialization used by the verified worker when hashing its policy.
  const canonical = JSON.stringify(Object.fromEntries(keys.map(key => [key, policy[key]])))
  const expected = createHash('sha256').update(canonical).digest('hex')
  if (expected !== value.policyHash) return false
  const n = now instanceof Date ? now.getTime() : NaN
  const verified = time(value.verifiedAt), heartbeat = time(value.heartbeatAt), expires = time(value.expiresAt)
  if (![n, verified, heartbeat, expires].every(Number.isFinite)) return false
  return verified <= heartbeat && heartbeat <= n + skewMs &&
    heartbeat > n - ttlMs && expires > n && expires === heartbeat + ttlMs
}
