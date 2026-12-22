import { afterEach, describe, expect, it, vi } from 'vitest'
import { engineName } from './transport.js'

describe('fixed judge engine identity (no Docker commands)', () => {
  afterEach(() => vi.unstubAllEnvs())
  it.each(['codeforge-p2-engine', 'codeforge-p2-engine-abc012'])('accepts only approved disposable names', name => {
    vi.stubEnv('FORGE_JUDGE_ENGINE', name)
    expect(engineName()).toBe(name)
  })
  it.each(['', 'host', 'codeforge-p2-engine-', 'codeforge-p2-engine-ABC', 'codeforge-p2-engine-abc.xyz',
    'codeforge-p2-engine-abc/def', 'codeforge-p2-engine-'+'a'.repeat(65), '--privileged', 'codeforge-p2-engine-a b'])(
    'rejects nonapproved identities before any execution', name => {
      vi.stubEnv('FORGE_JUDGE_ENGINE', name)
      expect(() => engineName()).toThrow('Disposable judge engine identity required')
    }
  )
})
