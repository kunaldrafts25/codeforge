import { describe, expect, it } from 'vitest'
import { accountTotal, parseRecentPractice, practiceLabel } from './student-hub'

const row = { id:'20000000-0000-4000-8000-000000000001',kind:'RUN',language:'python',state:'TERMINAL',
  verdict:'ACCEPTED',createdAt:'2026-01-01T12:00:00.000Z' }
describe('student hub verified account and activity data', () => {
  it('projects only the permitted bounded practice summary and preserves sample-run distinction', () => {
    const recent = parseRecentPractice({page:1,rows:[{...row,source:'private synthetic marker',privateResult:'private detail'}]})
    expect(recent).toEqual([row])
    expect(practiceLabel(recent[0]!)).toBe('Accepted')
    expect(recent[0]!.kind).toBe('RUN')
    expect(JSON.stringify(recent)).not.toContain('private')
    expect(practiceLabel({...recent[0]!,state:'QUEUED',verdict:null})).toBe('Queued')
  })
  it('distinguishes genuine empty from malformed/unverified summary', () => {
    expect(parseRecentPractice({page:1,rows:[]})).toEqual([])
    for (const response of [null,{page:2,rows:[row]},{page:1,rows:[row,row]},
      {page:1,rows:[{...row,kind:'CONTEST'}]},{page:1,rows:[{...row,createdAt:'invalid'}]},
      {page:1,rows:[{...row,id:'../private'}]}, {page:1,rows:Array(6).fill(row)}])
      expect(()=>parseRecentPractice(response)).toThrow()
  })
  it('never invents score or rank totals', () => {
    expect(accountTotal(0)).toBe('0')
    expect(accountTotal(1500)).toBe('1500')
    for (const value of [null,undefined,-1,1.5,'2',NaN,Infinity]) expect(accountTotal(value)).toBe('Unavailable')
  })
})
