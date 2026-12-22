/** Actual local published coding catalogue with synthetic public API only. */
import assert from 'node:assert/strict'
import {chromium,expect} from '@playwright/test'
const base=new URL('http://127.0.0.1:18920'), api=new URL('http://127.0.0.1:18921/api')
const row={id:'10000000-0000-4000-8000-000000000001',slug:'fixture-sum',title:'Fixture sum',difficultyBand:'easy',rating:1200,tags:['arrays'],totalAccepted:1,totalSubmissions:3,acceptanceRate:33.3}
const other={...row,id:'10000000-0000-4000-8000-000000000002',slug:'fixture-next',title:'Fixture next',difficultyBand:'medium',totalAccepted:0,totalSubmissions:0,acceptanceRate:0}
let mode='error',cap=false,markSeen,release,markDone
const seen=new Promise(r=>{markSeen=r}),hold=new Promise(r=>{release=r}),done=new Promise(r=>{markDone=r})
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:900},colorScheme:'light'})
const page=await context.newPage()
const errors=[];page.on('pageerror',e=>errors.push(e.message))
try{
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),method=req.method()
    if(url.origin===base.origin&&method==='GET')return route.continue()
    if(url.origin!==api.origin)return route.abort('blockedbyclient')
    const headers={'access-control-allow-origin':base.origin,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,OPTIONS','access-control-allow-headers':'content-type','content-type':'application/json'}
    if(method==='OPTIONS')return route.fulfill({status:204,headers})
    assert.equal(method,'GET')
    let status=200,data,delayed=false
    if(url.pathname==='/api/auth/csrf')data={csrfToken:'synthetic'}
    else if(url.pathname==='/api/auth/me'){status=401;data={error:{code:'UNAUTHORIZED'}}}
    else if(url.pathname==='/api/practice/capabilities'){
      if(!cap){status=503;data={error:{code:'UNAVAILABLE'}}}else data={enabled:false,reason:'Synthetic judge disabled'}
    }else if(url.pathname==='/api/problems'){
      const p=Number(url.searchParams.get('page'))
      assert.equal(url.searchParams.get('limit'),'20')
      assert(['all','easy','medium','hard','expert'].includes(url.searchParams.get('difficulty')))
      const search=url.searchParams.get('search')
      if(mode==='error'){status=503;data={error:{code:'UNAVAILABLE'}}}
      else if(mode==='malformed')data={problems:[{...row,slug:'../private'}],total:1,page:p,totalPages:1}
      else if(search==='slow'){delayed=true;data={problems:[{...row,title:'OBSOLETE_QUERY_RESULT'}],total:1,page:p,totalPages:1}}
      else if(search==='none')data={problems:[],total:0,page:p,totalPages:1}
      else if(search==='next'){
        assert.equal(url.searchParams.get('difficulty'),'medium');assert.equal(url.searchParams.get('tag'),'arrays')
        data={problems:[other],total:1,page:p,totalPages:1}
      }else data={problems:[p===1?row:other],total:21,page:p,totalPages:2}
    }else{status=404;data={error:{code:'NOT_FOUND'}}}
    if(delayed){markSeen();await hold}
    try{return await route.fulfill({status,headers,body:JSON.stringify(data)})}catch(error){if(!delayed)throw error}finally{if(delayed)markDone()}
  })
  const response=await page.goto(new URL('/problems',base).href,{waitUntil:'domcontentloaded'});assert(response?.ok())
  await expect(page.getByRole('alert').filter({hasText:'could not be verified'})).toBeVisible()
  await expect(page.getByText('Judge availability could not be checked.',{exact:true})).toBeVisible()
  cap=true;await page.getByRole('button',{name:'Retry availability'}).click()
  await expect(page.getByText('Judge currently unavailable',{exact:true})).toBeVisible()
  mode='malformed';await page.getByRole('button',{name:'Retry catalogue'}).click()
  await expect(page.getByRole('alert').filter({hasText:'could not be verified'})).toBeVisible()
  mode='ready';await page.getByRole('button',{name:'Retry catalogue'}).click()
  const link=page.getByRole('link').filter({has:page.getByRole('heading',{name:'Fixture sum'})})
  await expect(link).toHaveAttribute('href','/problems/fixture-sum')
  await expect(link).toContainText('33% accepted')
  await expect(link).toContainText('3 recorded submissions')
  await expect(page.getByText('Page 1 of 2')).toBeVisible()
  await page.getByRole('button',{name:'Next',exact:true}).click()
  await expect(page.getByText('Page 2 of 2')).toBeVisible()
  await expect(page.getByText('No recorded submissions',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Previous',exact:true}).click()
  await expect(link).toBeVisible()
  const search=page.getByRole('textbox',{name:'Search problems'})
  await search.fill('slow')
  await page.getByRole('button',{name:'Apply filters'}).click();await seen
  await expect(link).toHaveCount(0)
  await search.fill('next')
  await page.getByRole('combobox',{name:'Difficulty'}).selectOption('medium')
  await page.getByRole('textbox',{name:'Filter by tag'}).fill('arrays')
  await page.getByRole('button',{name:'Apply filters'}).click()
  await expect(page.getByRole('heading',{name:'Fixture next'})).toBeVisible()
  release();await done
  await expect(page.getByText('OBSOLETE_QUERY_RESULT',{exact:true})).toHaveCount(0)
  await search.fill('none')
  await page.getByRole('button',{name:'Apply filters'}).click()
  await expect(page.getByText('No matching published problems.')).toBeVisible()
  await page.getByRole('button',{name:'Clear filters'}).click()
  await expect(link).toBeVisible()
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:844})
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'Catalogue clips viewport')
    await expect(link).toBeVisible()
  }
  let reached=false
  for(let i=0;i<30;i++){
    await page.keyboard.press('Tab')
    if(await link.evaluate(el=>document.activeElement===el)){reached=true;break}
  }
  assert(reached,'Published problem link not keyboard reachable')
  assert.deepEqual(errors,[])
  console.log('PASS: local published practice catalogue, independent capability, malformed/error/empty, real query/pagination, aggregate acceptance, stale response rejection, keyboard/mobile.')
}finally{release();await context.close();await browser.close()}
