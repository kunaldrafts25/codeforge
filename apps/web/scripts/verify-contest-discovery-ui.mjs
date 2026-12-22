/** Actual local Next contest directory/entry UX; all API data/action replies synthetic. */
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
const base=new URL('http://127.0.0.1:18920')
const api=new URL('http://127.0.0.1:18921/api')
const scheduled={id:'20000000-0000-4000-8000-000000000001',slug:'fixture-contest',title:'Fixture winter challenge',
  description:'A reviewed synthetic contest description.',status:'SCHEDULED',startTime:'2027-01-01T10:00:00.000Z',
  endTime:'2027-01-01T11:30:00.000Z',registrationOpensAt:'2027-01-01T08:00:00.000Z',
  registrationClosesAt:'2027-01-01T09:45:00.000Z',freezeAt:'2027-01-01T11:00:00.000Z',
  isRated:true,capacity:20,participantCount:3,isRegistered:false}
const learner={id:'10000000-0000-4000-8000-000000000001',email:'contest-fixture@example.invalid',username:'contest_fixture',
  displayName:'Fixture learner',avatarUrl:null,role:'USER',rating:1500,maxRating:1500,problemsSolved:0,contestsCount:0,emailVerified:true}
let account=null,mode='error',detailMode='open',registered=false,denyRegistration=true,actions=0,detailReads=0,held=null
function delayRead(){let seen,release,done;return {seen:new Promise(r=>{seen=r}),release:new Promise(r=>{release=r}),done:new Promise(r=>{done=r}),markSeen:()=>seen(),unblock:()=>release(),markDone:()=>done()}}
const gates=[]
const browser=await chromium.launch({headless:true})
const context=await browser.newContext({viewport:{width:1440,height:900},colorScheme:'light',reducedMotion:'reduce'})
const page=await context.newPage()
const errors=[]
page.on('pageerror',err=>errors.push(err.message))
try{
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url())
    if(url.origin===base.origin&&req.method()==='GET')return route.continue()
    if(url.origin!==api.origin)return route.abort('blockedbyclient')
    const headers={'access-control-allow-origin':base.origin,'access-control-allow-credentials':'true',
      'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,x-csrf-token','content-type':'application/json'}
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers})
    let data,status=200,gate
    if(req.method()==='POST'&&url.pathname==='/api/auth/logout'){account=null;data={ok:true}}
    else if(req.method()==='POST'){
      assert(account?.emailVerified,'Synthetic action requires verified fixture account')
      assert(detailMode==='open','Unexpected action outside synthetic open state')
      actions++
      if(url.pathname==='/api/contests/fixture-contest/register'){
        if(denyRegistration){status=403;data={error:{code:'INELIGIBLE_RATING',message:'Synthetic eligibility denial'}}}
        else{registered=true;data={ok:true,status:'REGISTERED',registeredAt:'2027-01-01T09:00:00.000Z'}}
      }else if(url.pathname==='/api/contests/fixture-contest/withdraw'){
        registered=false;data={ok:true,status:'WITHDRAWN'}
      }else throw new Error('Unexpected synthetic action')
    }else if(req.method()!=='GET')return route.abort('blockedbyclient')
    else switch(url.pathname){
      case '/api/auth/csrf':data={csrfToken:'synthetic-local-only'};break
      case '/api/auth/me':data=account?{user:account}:{message:'Synthetic guest'};status=account?200:401;break
      case '/api/contests':
        if(mode==='error'){status=503;data={message:'Synthetic unavailable'}}
        else if(mode==='empty')data=[]
        else if(mode==='malformed')data=[{...scheduled,ownerClubId:'synthetic-private-club'}]
        else data=[scheduled]
        break
      case '/api/contests/fixture-contest':
        detailReads++
        if(held&&account?.id===learner.id){gate=held;data={...scheduled,title:'Obsolete private fixture',isRegistered:true,problems:[],serverTime:'2027-01-01T09:00:00.000Z'}}
        else if(detailMode==='throttled'){status=429;headers['retry-after']='2';headers['access-control-expose-headers']='Retry-After';data={message:'Synthetic rate limit'}}
        else if(detailMode==='error'){status=503;data={message:'Synthetic unavailable'}}
        else if(detailMode==='not-found'){status=404;data={message:'Synthetic absent'}}
        else data={...scheduled,isRegistered:registered,problems:[],
          serverTime:detailMode==='closed'?'2027-01-01T09:50:00.000Z':'2027-01-01T09:00:00.000Z',
          ...(detailMode==='full'?{participantCount:20}:{}),
          ...(detailMode==='cancelled'?{status:'CANCELLED'}:{})}
        break
      default:status=404;data={message:'No fixture for route'}
    }
    if(gate){gate.markSeen();await gate.release}
    try{return await route.fulfill({status,headers,body:JSON.stringify(data)})}catch(error){if(!gate)throw error}finally{gate?.markDone()}
  })
  const visit=async path=>{const r=await page.goto(new URL(path,base).href,{waitUntil:'domcontentloaded',timeout:30000});assert(r?.ok())}
  async function layout(){
    assert(await page.evaluate(()=>{
      const width=document.documentElement.clientWidth
      return document.documentElement.scrollWidth<=width&&[...document.querySelectorAll('main h1, main h2, main h3, main a, main button, main strong')].every(el=>{
        const b=el.getBoundingClientRect();return !b.width||!b.height||b.left>=-1&&b.right<=width+1
      })
    }),'Contest UI clips viewport')
  }
  await visit('/contests')
  await expect(page.getByRole('alert').filter({hasText:'Contest availability could not be loaded'})).toBeVisible()
  mode='empty'
  await page.getByRole('button',{name:'Retry contests'}).click()
  await expect(page.getByText('No live contests currently.')).toBeVisible()
  mode='malformed'
  await page.getByRole('button',{name:'Refresh schedule'}).click()
  await expect(page.getByRole('alert').filter({hasText:'Contest availability could not be loaded'})).toBeVisible()
  await expect(page.getByText('Fixture winter challenge',{exact:true})).toHaveCount(0)
  mode='ready'
  await page.getByRole('button',{name:'Retry contests'}).click()
  await expect(page.getByRole('button',{name:'Live Now'})).toHaveAttribute('aria-pressed','true')
  await expect(page.getByText('No live contests currently.')).toBeVisible()
  await page.getByRole('button',{name:'View upcoming contests'}).click()
  await expect(page.getByRole('button',{name:'Upcoming',exact:true})).toHaveAttribute('aria-pressed','true')
  const card=page.getByRole('link').filter({has:page.getByRole('heading',{name:scheduled.title,exact:true})})
  await expect(card).toHaveAttribute('href','/contests/fixture-contest')
  await expect(card).toContainText('10:00 UTC')
  await expect(card).toContainText('3 / 20 registered')
  await expect(page.getByText('Club-specific contests are not available in this directory.',{exact:false})).toBeVisible()
  assert.equal(await card.evaluate(el=>getComputedStyle(el).transitionDuration),'0s')
  await layout()
  for(const width of [390,320]){await page.setViewportSize({width,height:844});await layout();await expect(card).toBeVisible()}
  await page.setViewportSize({width:1440,height:900})
  let keyboardReached=false
  for(let i=0;i<24;i++){
    await page.keyboard.press('Tab')
    if(await card.evaluate(el=>document.activeElement===el)){keyboardReached=true;break}
  }
  assert(keyboardReached,'Contest link is not keyboard reachable')
  assert(await card.evaluate(el=>getComputedStyle(el).outlineStyle!=='none'),'Contest link lacks visible keyboard focus')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading',{name:scheduled.title,exact:true})).toBeVisible()
  await expect(page.getByRole('link',{name:'Sign in to register'})).toBeVisible()
  await expect(page.getByText('Problems are Sealed',{exact:true})).toBeVisible()
  await expect(page.getByText('Registration closes',{exact:true})).toBeVisible()
  await expect(page.getByText('9:45 UTC',{exact:false})).toBeVisible()
  await expect(page.getByRole('button',{name:'Register for Contest'})).toHaveCount(0)
  account={...learner,emailVerified:false}
  await visit('/contests/fixture-contest')
  await expect(page.getByText('Verify your email before registering for contests.',{exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:'Register for Contest'})).toHaveCount(0)
  account=learner
  await visit('/contests/fixture-contest')
  const register=page.getByRole('button',{name:'Register for Contest',exact:true})
  await expect(register).toBeVisible()
  await register.click()
  await expect(page.getByRole('alert').filter({hasText:'outside this contest’s eligible division'})).toBeVisible()
  await expect(page.getByText('Successfully registered for contest!',{exact:true})).toHaveCount(0)
  denyRegistration=false
  await register.click()
  await expect(page.getByRole('status').filter({hasText:'Successfully registered for contest!'})).toBeVisible()
  await expect(page.getByText('Registered',{exact:true})).toBeVisible()
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('button',{name:'Withdraw',exact:true}).click()
  await expect(page.getByRole('status').filter({hasText:'Successfully withdrawn from contest'})).toBeVisible()
  await expect(register).toBeVisible()
  assert.equal(actions,3)
  for(const width of [390,320]){await page.setViewportSize({width,height:844});await layout();await expect(register).toBeVisible()}
  await page.setViewportSize({width:1440,height:900})
  detailMode='closed'
  await visit('/contests/fixture-contest')
  await expect(page.getByText('Registration is closed.',{exact:true})).toBeVisible()
  await expect(register).toHaveCount(0)
  detailMode='full'
  await visit('/contests/fixture-contest')
  await expect(page.getByText('Listed capacity is reached. Refresh to check availability.',{exact:true})).toBeVisible()
  await expect(register).toHaveCount(0)
  detailMode='cancelled'
  await visit('/contests/fixture-contest')
  await expect(page.getByText('Global contest · Cancelled',{exact:true})).toBeVisible()
  await expect(register).toHaveCount(0)
  detailMode='error'
  await visit('/contests/fixture-contest')
  await expect(page.getByRole('alert').filter({hasText:'Contest details could not be verified'})).toBeVisible()
  detailMode='not-found'
  await page.getByRole('button',{name:'Retry contest details'}).click()
  await expect(page.getByRole('alert').filter({hasText:'Contest not found.'})).toBeVisible()
  detailMode='throttled'
  await page.getByRole('button',{name:'Retry contest details'}).click()
  await expect(page.getByRole('alert').filter({hasText:'temporarily rate limited'})).toBeVisible()
  const retry=page.getByRole('button',{name:'Retry contest details'})
  await expect(retry).toBeDisabled()
  detailMode='open'
  await expect(retry).toBeEnabled()
  await retry.click()
  await expect(register).toBeVisible()
  const refresh=page.getByRole('button',{name:'Refresh details',exact:true}).first()
  held=delayRead();gates.push(held)
  const before=detailReads
  await refresh.click()
  await held.seen
  await refresh.click()
  await refresh.click()
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  assert.equal(detailReads,before+1,'Concurrent same-owner detail refresh must coalesce')
  await page.getByRole('button',{name:'Sign out',exact:true}).click()
  await expect(page.getByRole('link',{name:'Sign in to register'})).toBeVisible()
  held.unblock()
  await held.done
  await expect(page.getByText('Obsolete private fixture',{exact:true})).toHaveCount(0)
  await expect(page.getByRole('heading',{name:scheduled.title,exact:true})).toBeVisible()
  assert.deepEqual(errors,[])
  console.log('PASS: actual local global contest directory, explicit UTC schedule, unavailable/empty/malformed, server-confirmed synthetic registration/withdrawal, eligibility, guest/verified/capacity/closed/cancelled, mobile, keyboard, reduced motion, bounded rate-limit retry, duplicate/coalesced reads and obsolete owner rejection.')
}finally{for(const gate of gates)gate.unblock();await context.close();await browser.close()}
