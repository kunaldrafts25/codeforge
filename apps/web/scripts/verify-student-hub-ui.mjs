/**
 * Actual Next student hub smoke: all API replies synthetic and intercepted;
 * no real accounts, auth providers, data stores, screenshots, or artifact uploads.
 */
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'

const base = new URL('http://127.0.0.1:18920')
const api = new URL('http://127.0.0.1:18921/api')
const fixture = {
  id:'10000000-0000-4000-8000-000000000001', email:'hub-fixture@example.invalid',
  username:'hub_fixture', displayName:'Fixture learner', avatarUrl:null,
  role:'USER', rating:1524, maxRating:1600, problemsSolved:7, contestsCount:2, emailVerified:true,
}
const row = { id:'20000000-0000-4000-8000-000000000001',kind:'RUN',language:'python',
  state:'TERMINAL',verdict:'ACCEPTED',createdAt:'2026-01-01T12:00:00.000Z',
  source:'private-marker-not-for-hub',privateResult:'private-marker-not-for-hub' }
let account=fixture, mode='delayed', historyReads=0
let release, seen
const pending = new Promise(resolve => { release=resolve })
const requested = new Promise(resolve => { seen=resolve })
const browser = await chromium.launch({ headless:true })
const context = await browser.newContext({ viewport:{width:1440,height:900},colorScheme:'light' })
const page = await context.newPage()
const errors=[]
page.on('pageerror',error=>errors.push(error.message))

try {
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url())
    if(url.origin===base.origin&&req.method()==='GET') return route.continue()
    if(url.origin!==api.origin) return route.abort('blockedbyclient')
    const headers={'access-control-allow-origin':base.origin,'access-control-allow-credentials':'true',
      'access-control-allow-methods':'GET,OPTIONS','access-control-allow-headers':'content-type','content-type':'application/json'}
    if(req.method()==='OPTIONS') return route.fulfill({status:204,headers})
    if(req.method()!=='GET') return route.abort('blockedbyclient')
    let data,status=200
    switch(url.pathname){
      case '/api/auth/csrf': data={csrfToken:'synthetic-local-only'};break
      case '/api/auth/me': data=account?{user:account}:{message:'Synthetic guest'};status=account?200:401;break
      case '/api/practice/history':
        assert(account)
        assert.equal(url.searchParams.get('page'),'1')
        assert.equal(url.searchParams.get('limit'),'5')
        historyReads++
        if(mode==='delayed'){seen();await pending}
        if(mode==='error'){status=503;data={message:'Synthetic unavailable'}}
        else if(mode==='empty') data={page:1,rows:[],total:0,totalPages:0}
        else if(mode==='malformed') data={page:1,rows:[{...row,id:'../private'}],total:1,totalPages:1}
        else data={page:1,rows:[row],total:1,totalPages:1}
        break
      default: status=404;data={message:'No fixture for route'}
    }
    return route.fulfill({status,headers,body:JSON.stringify(data)})
  })
  async function visit(){
    const response=await page.goto(new URL('/profile',base).href,{waitUntil:'domcontentloaded',timeout:30_000})
    assert(response?.ok())
  }
  async function waitForRequest(){
    let timer
    try {await Promise.race([requested,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Synthetic history request timed out')),15000)})])}
    finally {clearTimeout(timer)}
  }
  async function layout(){
    assert(await page.evaluate(()=>{
      const width=document.documentElement.clientWidth
      const elements=[...document.querySelectorAll('main h1, main h2, main dt, main dd, main a, main button')]
      return document.documentElement.scrollWidth<=width&&elements.every(el=>{
        const rect=el.getBoundingClientRect()
        return !rect.width||!rect.height||(rect.left>=-1&&rect.right<=width+1)
      })
    }),'Student hub element clips viewport')
  }
  async function primaryContrast(){
    const ratio=await page.getByRole('link',{name:'Continue coding'}).evaluate(el=>{
      const s=getComputedStyle(el)
      function lum(v){const c=v.match(/[\d.]+/g)?.slice(0,3).map(Number);if(!c||c.length!==3)return null
        const rgb=c.map(x=>{let n=x/255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4})
        return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]}
      const a=lum(s.color),b=lum(s.backgroundColor)
      return a===null||b===null?0:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)
    })
    assert(ratio>=4.5,'Primary action contrast below 4.5:1')
  }
  await visit()
  await expect(page.getByRole('heading',{name:'Fixture learner',exact:true})).toBeVisible()
  await waitForRequest()
  await expect(page.getByText('Loading recent practice…',{exact:true})).toBeVisible()
  const totals=page.locator('dl dd')
  await expect(totals).toHaveCount(4)
  assert.deepEqual(await totals.evaluateAll(nodes=>nodes.map(node=>node.firstChild?.textContent)),['7','2','1524','1600'])
  await expect(page.getByText('Automated daily challenges and tracked streaks are not yet available.',{exact:false})).toBeVisible()
  await expect(page.getByRole('link',{name:'Continue coding'})).toHaveAttribute('href','/problems')
  await expect(page.getByRole('link',{name:'View practice history',exact:true})).toHaveAttribute('href','/practice/history')
  release()
  const recent=page.getByRole('link',{name:/Sample run · python/})
  await expect(recent).toBeVisible()
  await expect(recent).toHaveAttribute('href','/practice/history?job='+row.id)
  await expect(recent).toContainText('Accepted')
  await expect(page.getByText('private-marker-not-for-hub',{exact:false})).toHaveCount(0)
  await layout()
  await primaryContrast()
  // Reach the hero action using keyboard-only navigation, not a pointer.
  const primary=page.getByRole('link',{name:'Continue coding'})
  let focusReached=false
  for(let i=0;i<24;i++){
    await page.keyboard.press('Tab')
    if(await primary.evaluate(el=>document.activeElement===el)){focusReached=true;break}
  }
  assert(focusReached,'Primary action not keyboard reachable')
  assert(await primary.evaluate(el=>getComputedStyle(el).outlineStyle!=='none'),'Primary action has no visible focus outline')
  await page.getByRole('button',{name:'Dark theme'}).click()
  await expect(page.locator('html')).toHaveClass(/\bdark\b/)
  await primaryContrast()
  await layout()
  for(const width of [390,320]){
    await page.setViewportSize({width,height:844})
    await layout()
    await expect(primary).toBeVisible()
    await expect(recent).toBeVisible()
  }
  await page.setViewportSize({width:1440,height:900})
  mode='error'
  await visit()
  await expect(page.getByRole('alert').filter({hasText:'Recent practice is unavailable right now.'})).toBeVisible()
  await expect(recent).toHaveCount(0)
  mode='empty'
  await page.getByRole('button',{name:'Retry recent practice'}).click()
  await expect(page.getByText('No practice activity yet.',{exact:true})).toBeVisible()
  await expect(recent).toHaveCount(0)
  mode='malformed'
  await visit()
  await expect(page.getByRole('alert').filter({hasText:'Recent practice is unavailable right now.'})).toBeVisible()
  await expect(page.getByText('No practice activity yet.',{exact:true})).toHaveCount(0)
  const reads=historyReads
  account=null
  await visit()
  await expect(page.getByRole('heading',{name:'Welcome Back'})).toBeVisible()
  await expect(page.getByText('Fixture learner',{exact:true})).toHaveCount(0)
  assert.equal(historyReads,reads,'Guest must not request private history')
  assert.deepEqual(errors,[])
  console.log('PASS: actual local student hub authenticated totals, private summary/deep link, no fake streaks, loading/error/retry/empty/malformed, guest privacy, desktop/mobile, light/dark contrast and keyboard focus.')
} finally {
  release()
  await context.close()
  await browser.close()
}
