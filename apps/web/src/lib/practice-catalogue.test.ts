import {describe,it,expect} from 'vitest'
import {catalogueParams,emptyFilters,parseCatalogue,recordedAcceptance} from './practice-catalogue'
const row={id:'10000000-0000-4000-8000-000000000001',slug:'fixture-problem',title:'Fixture problem',difficultyBand:'easy',rating:1200,tags:['arrays'],totalAccepted:1,totalSubmissions:3,acceptanceRate:33.3}
const response={problems:[row],total:21,page:1,totalPages:2}
describe('published catalogue projection',()=>{
  it('preserves real page counts and only supplies actual chosen filters',()=>{
    expect(catalogueParams({...emptyFilters,search:' sum ',tag:' arrays '},2)).toEqual({page:2,limit:20,difficulty:'all',search:'sum',tag:'arrays'})
    expect(parseCatalogue(response,1).problems).toEqual([row])
    expect(recordedAcceptance(row)).toBe('33% accepted')
    expect(recordedAcceptance({...row,totalAccepted:0,totalSubmissions:0})).toBe('No recorded submissions')
  })
  it('rejects mismatched page, malformed rows and impossible counts rather than displaying empty',()=>{
    for(const data of [{...response,page:2},{...response,totalPages:9},{...response,problems:[row,row]},
      {...response,problems:[{...row,slug:'../private'}]},{...response,problems:[{...row,totalAccepted:4}]}])
      expect(()=>parseCatalogue(data,1)).toThrow()
  })
})
