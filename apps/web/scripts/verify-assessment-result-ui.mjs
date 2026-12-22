/** Real local Next assessment result UI, all private data and API replies synthetic. */
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
const base=new URL('http://127.0.0.1:18920')
const api=new URL('http://127.0.0.1:18921/api')
const id='20000000-0000-4000-8000-000000000001'
const path=`/aptitude/attempts/${id}/result`
const account={id:'10000000-0000-4000-8000-000000000001',email:'fixture@example.invalid',username:'fixture_result',displayName:'Fixture learner',avatarUrl:null,role:'USER',rating:1500,maxRating:1500,problemsSolved:0,contestsCount:0,emailVerified:true}
const result={title:'Reviewed assessment fixture',rawScore:-0.5,maxScore:4,submittedAt:'2027-01-01T10:00:00.000Z',responses:[
  {questionId:'q1',outcome:'CORRECT',pointsAwarded:1},
  {questionId:'q2',outcome:'INCORRECT',pointsAwarded:-1.5},
  {questionId:'q3',outcome:'UNANSWERED',pointsAwarded:0},
  {questionId:'q4',outcome:'UNAVAILABLE',pointsAwarded:0,answerPayload:'PRIVATE_FIXTURE_NOT_DISPLAYED'}
]}
let viewer=null,mode='active',reads=0
let markSeen,unblock,markDone
const seen=new Promise(r=>{markSeen=r})
const hold=new Promise(r=>{unblock=r})
const done=new Promise(r=>{markDone=r})
const browser=await chromium.launch({headless:true})
const context=await browser.newContext({viewport:{width:1440,height:900},colorScheme:'light',reducedMotion:'reduce'})
const page=await context.newPage()
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
try{
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),method=req.method()
    if(url.origin===base.origin&&method==='GET')return route.continue()
    if(url.origin!==api.origin)return route.abort('blockedbyclient')
    const headers={'access-control-allow-origin':base.origin,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,x-csrf-token','content-type':'application/json'}
    if(method==='OPTIONS')return route.fulfill({status:204,headers})
    let data,status=200,delayed=false
    if(method==='POST'&&url.pathname==='/api/auth/logout'){viewer=null;data={ok:true}}
    else if(method==='GET'&&url.pathname==='/api/auth/csrf')data={csrfToken:'synthetic'}
    else if(method==='GET'&&url.pathname==='/api/auth/me'){data=viewer?{user:viewer}:{error:{code:'UNAUTHORIZED'}};status=viewer?200:401}
    else if(method==='GET'&&url.pathname===`/api/quiz/attempts/${id}/result`){
      assert(viewer,'Guest cannot request private assessment result')
      reads++
      if(mode==='active'){status=409;data={error:{code:'ATTEMPT_ACTIVE'}}}
      else if(mode==='missing'){status=404;data={error:{code:'ATTEMPT_NOT_FOUND'}}}
      else if(mode==='error'){status=503;data={error:{code:'UNAVAILABLE'}}}
      else if(mode==='malformed')data={...result,submittedAt:null}
      else if(mode==='delayed'){delayed=true;data={...result,title:'OBSOLETE_PRIVATE_RESULT'}}
      else data=result
    }else{status=404;data={error:{code:'NOT_FOUND'}}}
    if(delayed){markSeen();await hold}
    try{return await route.fulfill({status,headers,body:JSON.stringify(data)})}catch(error){if(!delayed)throw error}finally{if(delayed)markDone()}
  })
  const visit=async()=>{const r=await page.goto(new URL(path,base).href,{waitUntil:'domcontentloaded'});assert(r?.ok())}
  await visit()
  await expect(page.getByText('Sign in to view your private result.')).toBeVisible()
  assert.equal(reads,0)
  viewer=account
  await visit()
  await expect(page.getByRole('heading',{name:'Your attempt is still active'})).toBeVisible()
  await expect(page.getByRole('link',{name:'Return to attempt'})).toHaveAttribute('href',`/aptitude/attempts/${id}`)
  mode='missing';await visit()
  await expect(page.getByRole('heading',{name:'Result not found'})).toBeVisible()
  mode='error';await visit()
  await expect(page.getByRole('alert').filter({hasText:'could not be verified'})).toBeVisible()
  mode='malformed';await page.getByRole('button',{name:'Retry result'}).click()
  await expect(page.getByRole('heading',{name:'Could not load your result'})).toBeVisible()
  mode='ready';await page.getByRole('button',{name:'Retry result'}).click()
  await expect(page.getByRole('heading',{name:result.title})).toBeVisible()
  await expect(page.getByText('Score: -0.5 / 4',{exact:true})).toBeVisible()
  for(const text of ['Correct','Incorrect','Unanswered','Result detail unavailable'])await expect(page.getByText(text,{exact:true}).first()).toBeVisible()
  await expect(page.getByText('-1.5 points',{exact:true})).toBeVisible()
  await expect(page.getByText('PRIVATE_FIXTURE_NOT_DISPLAYED',{exact:true})).toHaveCount(0)
  await expect(page.getByText('A calibrated percentile is not available for this test.')).toBeVisible()
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:844})
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'Result layout clips viewport')
    await expect(page.getByText('Score: -0.5 / 4',{exact:true})).toBeVisible()
  }
  let reached=false
  for(let i=0;i<30;i++){
    await page.keyboard.press('Tab')
    if(await page.getByRole('link',{name:'Browse assessments'}).evaluate(el=>document.activeElement===el)){reached=true;break}
  }
  assert(reached,'Next assessment action not keyboard reachable')
  mode='error';await visit()
  await expect(page.getByRole('button',{name:'Retry result'})).toBeVisible()
  mode='delayed';await page.getByRole('button',{name:'Retry result'}).click()
  await seen
  // The result layout check deliberately leaves the viewport at 320px.
  // Use the actual mobile menu, not a hidden desktop sign-out control.
  await page.getByRole('button',{name:'Open navigation',exact:true}).click()
  await expect(page.getByRole('button',{name:'Close navigation',exact:true})).toHaveAttribute('aria-expanded','true')
  await page.getByRole('button',{name:'Sign out',exact:true}).click()
  await expect(page.getByText('Sign in to view your private result.')).toBeVisible()
  unblock();await done
  await expect(page.getByText('OBSOLETE_PRIVATE_RESULT',{exact:true})).toHaveCount(0)
  await expect(page.getByText('Score: -0.5 / 4',{exact:true})).toHaveCount(0)
  assert.deepEqual(errors,[])
  console.log('PASS: local private assessment result, guest no read, active/missing/error/malformed, recorded negative score/outcomes, mobile/keyboard and obsolete owner rejection.')
}finally{unblock();await context.close();await browser.close()}
