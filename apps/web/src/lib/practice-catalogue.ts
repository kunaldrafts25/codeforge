import { ProblemListResponse } from '@codeforge/shared'

export type CataloguePage = ReturnType<typeof ProblemListResponse.parse>
export type CatalogueFilters = { search:string; tag:string; difficulty:'all'|'easy'|'medium'|'hard'|'expert' }
export const emptyFilters: CatalogueFilters = {search:'',tag:'',difficulty:'all'}

export function catalogueParams(filters:CatalogueFilters,page:number) {
  return { page, limit:20, difficulty:filters.difficulty,
    ...(filters.search.trim()?{search:filters.search.trim()}:{}),
    ...(filters.tag.trim()?{tag:filters.tag.trim()}:{}) }
}
export function parseCatalogue(value:unknown, requestedPage:number):CataloguePage {
  const data=ProblemListResponse.parse(value)
  if(data.page!==requestedPage || data.total<0 || data.totalPages!==Math.max(1,Math.ceil(data.total/20)) ||
      data.problems.length>20 || data.problems.length>data.total || (data.page>data.totalPages && data.problems.length>0))
    throw new Error('Catalogue page unavailable')
  const ids=new Set<string>(),slugs=new Set<string>()
  for(const row of data.problems){
    if(ids.has(row.id)||slugs.has(row.slug)||! /^[a-z0-9-]{1,128}$/.test(row.slug)||!row.title.trim() ||
        row.totalAccepted<0||row.totalSubmissions<0||row.totalAccepted>row.totalSubmissions||
        !Number.isFinite(row.acceptanceRate)||row.acceptanceRate<0||row.acceptanceRate>100)
      throw new Error('Catalogue projection unavailable')
    ids.add(row.id);slugs.add(row.slug)
  }
  return data
}

export function recordedAcceptance(row:CataloguePage['problems'][number]):string {
  return row.totalSubmissions===0?'No recorded submissions':`${Math.round(row.totalAccepted/row.totalSubmissions*100)}% accepted`
}
