import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const { find } = vi.hoisted(() => ({find:vi.fn()}))
vi.mock('@codeforge/db', () => ({prisma:{practiceJudgeRuntime:{findFirst:find}}}))
import { executionAvailability, canonical, hash } from './package.js'
const policy = {
  image:'sha256:'+'a'.repeat(64),
  runtimeHash:'88a87d5d6d06160d4c144f51f95ec6dd6fe0fc6b02697eb877876683c5b57a91',
  supervisorHash:'3d65a10fc142a500f3d01b91eec6234f4f85041e32914eac149995c68c829a29',harnessHash:'0abe437751202203f2f11b0c700177830fa69d5d393506762d7272d5012b8bee',checkerHash:'e734506dc12395d3722314a7d5e12d3bae74b15f82279a3f0a9151a85ff0506b',
  versions:'12.2.0 Python 3.11.2 javac 17.0.20.1 v22.20.0',
  version:'p2-resident-memory-heap-headroom-typed-checkers-names-2',
}
describe('execution admission with mocked persistence, no judge process',()=>{
 beforeEach(()=>{vi.stubEnv('FORGE_PRACTICE_ENABLED','1');find.mockReset()})
 afterEach(()=>vi.unstubAllEnvs())
 it('does not query worker records when feature flag is off',async()=>{
  vi.stubEnv('FORGE_PRACTICE_ENABLED','0')
  expect(await executionAvailability()).toMatchObject({enabled:false,code:'JUDGE_UNAVAILABLE'})
  expect(find).not.toHaveBeenCalled()
 })
 it('fails closed on database failure or no advertised worker',async()=>{
  find.mockRejectedValueOnce(new Error('synthetic DB unavailable')).mockResolvedValueOnce(null)
  expect((await executionAvailability()).enabled).toBe(false)
  expect((await executionAvailability()).enabled).toBe(false)
 })
 it('rejects a self-hashed malformed runtime, accepts the exact trusted fresh worker shape',async()=>{
  const t=new Date()
  const malformed={image:'latest'}
  const row={id:'worker_'+'a'.repeat(32),verifiedAt:t,heartbeatAt:t,expiresAt:new Date(t.getTime()+45000),evidenceHash:'e'.repeat(64)}
  find.mockResolvedValueOnce({...row,policy:malformed,policyHash:hash(canonical(malformed))})
  expect((await executionAvailability()).enabled).toBe(false)
  find.mockResolvedValueOnce({...row,policy,policyHash:hash(canonical(policy))})
  expect(await executionAvailability()).toMatchObject({enabled:true,code:'JUDGE_READY',policy})
 })
})
