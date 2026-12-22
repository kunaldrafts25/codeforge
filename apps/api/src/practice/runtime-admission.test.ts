import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { validRuntimeCertificate } from './runtime-admission.js'

const now = new Date('2026-12-22T10:00:00Z')
const ago = (ms: number) => new Date(now.getTime()-ms)
const sha = (value: string) => createHash('sha256').update(value).digest('hex')
const policy = {
  image: 'sha256:' + sha('image'),
  runtimeHash: '88a87d5d6d06160d4c144f51f95ec6dd6fe0fc6b02697eb877876683c5b57a91',
  supervisorHash: '3d65a10fc142a500f3d01b91eec6234f4f85041e32914eac149995c68c829a29', harnessHash: '0abe437751202203f2f11b0c700177830fa69d5d393506762d7272d5012b8bee', checkerHash: 'e734506dc12395d3722314a7d5e12d3bae74b15f82279a3f0a9151a85ff0506b',
  versions: 'g++ 12.2.0\nPython 3.11.2\njavac 17.0.21.1\nv22.20.0\n',
  version: 'p2-resident-memory-heap-headroom-typed-checkers-names-2',
}
const selfHash = (p: object) => sha(JSON.stringify(Object.fromEntries(Object.entries(p).sort(([a],[b]) => a<b?-1:a>b?1:0))))
const certificate = (p: object = policy) => ({ id:'worker_'+'a'.repeat(32), policy:p, policyHash:selfHash(p),
  evidenceHash:sha('synthetic test evidence marker'), verifiedAt:ago(60_000), heartbeatAt:ago(1000), expiresAt:ago(-44_000) })
describe('judge runtime admission certificate', () => {
  it('preserves valid verified worker policy and fresh rolling heartbeat', () => {
    expect(validRuntimeCertificate(certificate(),now)).toBe(true)
  })
  it.each([undefined,null,[],{}, {policy:{runtimeHash:policy.runtimeHash}}])('rejects malformed rows', value => {
    expect(validRuntimeCertificate(value,now)).toBe(false)
  })
  it('rejects self-hashed but invalid policy schema, mutable images, unknown runsc/version', () => {
    for(const p of [
      {...policy,extra:true}, {...policy,image:'latest'}, {...policy,runtimeHash:sha('wrong')},
      {...policy,version:'unknown'}, {...policy,versions:'bogus'}, {...policy,harnessHash:'oops'},
      {...policy,checkerHash:null}, {...policy,supervisorHash:[]},
    ]) expect(validRuntimeCertificate(certificate(p),now)).toBe(false)
  })
  it('rejects old or near-prefix Java versions even with a valid self-hash', () => {
    for(const java of ['17.0.20.1','17.0.21','17.0.21.10','17.0.21.1-modified']) {
      expect(validRuntimeCertificate(certificate({...policy,versions:policy.versions.replace('javac 17.0.21.1','javac '+java)}),now)).toBe(false)
    }
  })
  it('rejects incorrect policy digest and missing evidence marker', () => {
    expect(validRuntimeCertificate({...certificate(),policyHash:sha('other')},now)).toBe(false)
    expect(validRuntimeCertificate({...certificate(),evidenceHash:''},now)).toBe(false)
    expect(validRuntimeCertificate({...certificate(),id:'unverified'},now)).toBe(false)
  })
  it('rejects stale, invalid, future or artificially extended timestamps', () => {
    for(const patch of [
      {heartbeatAt:ago(45000),expiresAt:now}, {heartbeatAt:ago(50000),expiresAt:ago(-1000)},
      {expiresAt:ago(-90000)}, {verifiedAt:ago(-20000)},
      {heartbeatAt:ago(-5001),expiresAt:ago(-50001)}, {heartbeatAt:new Date(NaN)},
      {expiresAt:now.toISOString()},
    ]) expect(validRuntimeCertificate({...certificate(),...patch},now)).toBe(false)
  })
})
