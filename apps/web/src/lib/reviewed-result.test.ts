import { describe, expect, it } from 'vitest'
import { parseReviewedResult, resultBreakdown } from './reviewed-result'

const fixture = {title:'Reviewed assessment',rawScore:-0.5,maxScore:4,submittedAt:'2027-01-01T10:00:00.000Z',
  responses:[{questionId:'a',outcome:'CORRECT',pointsAwarded:1},{questionId:'b',outcome:'INCORRECT',pointsAwarded:-1.5},
    {questionId:'c',outcome:'UNANSWERED',pointsAwarded:0},{questionId:'d',outcome:'future',pointsAwarded:0,answerPayload:'private'}]}
describe('reviewed assessment result projection',()=>{
  it('preserves server score including negative marks and counts exact outcomes without answer payload',()=>{
    const result=parseReviewedResult(fixture)
    expect(result.rawScore).toBe(-0.5)
    expect(result.responses[1]?.pointsAwarded).toBe(-1.5)
    expect(result.responses[3]).toEqual({questionId:'d',outcome:'UNAVAILABLE',pointsAwarded:0})
    expect(resultBreakdown(result).map(r=>r.count)).toEqual([1,1,1,1])
  })
  it('distinguishes incomplete legacy score and rejects malformed or duplicate records',()=>{
    expect(parseReviewedResult({...fixture,rawScore:null}).rawScore).toBeNull()
    for(const raw of [{...fixture,rawScore:'0'},{...fixture,submittedAt:null},{...fixture,responses:[fixture.responses[0],fixture.responses[0]]},
        {...fixture,responses:[{questionId:'x',pointsAwarded:null}]}])
      expect(()=>parseReviewedResult(raw)).toThrow()
  })
})
