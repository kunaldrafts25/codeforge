/** Actual local Next practice editor with entirely synthetic, intercepted API receipts. */
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
const base=new URL('http://127.0.0.1:18920'),api=new URL('http://127.0.0.1:18921/api')
const accountFixture={id:'10000000-0000-4000-8000-000000000001',email:'workspace-fixture@example.invalid',username:'workspace_fixture',
  displayName:'Fixture student',avatarUrl:null,role:'USER',rating:1500,maxRating:1500,problemsSolved:0,contestsCount:0,emailVerified:true}
const problemId='20000000-0000-4000-8000-000000000001',versionId='30000000-0000-4000-8000-000000000001'
const runId='40000000-0000-4000-8000-000000000001',customId='40000000-0000-4000-8000-000000000002',submitId='40000000-0000-4000-8000-000000000003',
  oldId='40000000-0000-4000-8000-000000000004'
const problem={id:problemId,versionId,title:'Fixture integer sum',statementMd:'Add two integers.',constraints:'Integers from -100 to 100.',
  inputFormat:'Two integers.',outputFormat:'Their sum.',languages:['cpp','python'],mode:'STDIO',signature:null,
  samples:[{input:'1 2',output:'3',explanation:'The sum is three.'}],starters:{python:'# Fixture starter'},hints:['Use addition.'],editorial:'',
  limits:{timeMs:1000,memoryKb:65536,outputKb:64}}
const code='synthetic source for fixture only'
const requestKeys=[]
let account=accountFixture, capability='error',problemMode='published',firstInterrupted=true,runReads=0,postCount=0,historyReads=0,jobReads=0
const browser=await chromium.launch({headless:true})
const context=await browser.newContext({viewport:{width:1440,height:900},colorScheme:'light',reducedMotion:'reduce'})
const page=await context.newPage();const errors=[]
page.on('pageerror',err=>errors.push(err.message))
try{
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url())
    if(url.origin===base.origin&&req.method()==='GET')return route.continue()
    if(url.origin!==api.origin)return route.abort('blockedbyclient')
    const headers={'access-control-allow-origin':base.origin,'access-control-allow-credentials':'true',
      'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,x-csrf-token','content-type':'application/json'}
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers})
    let data,status=200
    if(req.method()==='POST'){
      assert(account&&capability==='ready'&&problemMode==='published')
      assert(['/api/practice/runs','/api/practice/submit'].includes(url.pathname))
      const body=req.postDataJSON()
      assert.equal(body.problemId,problemId);assert.equal(body.versionId,versionId);assert.equal(body.language,'python');assert.equal(body.code,code)
      assert.match(body.idempotencyKey,/^[0-9a-f-]{36}$/i)
      requestKeys.push(body.idempotencyKey);postCount++
      if(url.pathname.endsWith('/submit')){
        assert.equal(body.input,undefined);data={id:submitId,state:'TERMINAL',verdict:'ACCEPTED'}
      }else if(body.input!==undefined){
        assert.equal(body.input,'8 9');data={id:customId,state:'TERMINAL',verdict:'RUN_COMPLETE'}
      }else if(firstInterrupted){
        firstInterrupted=false;status=503;data={error:{code:'SYNTHETIC',message:'Synthetic transport interruption'}}
      }else data={id:runId,state:'QUEUED',verdict:null}
    }else if(req.method()!=='GET')return route.abort('blockedbyclient')
    else if(url.pathname==='/api/auth/csrf')data={csrfToken:'synthetic-local-only'}
    else if(url.pathname==='/api/auth/me'){data=account?{user:account}:{message:'Synthetic guest'};status=account?200:401}
    else if(url.pathname==='/api/practice/capabilities'){
      if(capability==='error'){status=503;data={message:'Synthetic unavailable'}}
      else data={enabled:true,reason:'Synthetic verified capability fixture'}
    }else if(url.pathname==='/api/practice/problems/fixture-sum'){
      if(problemMode==='legacy'){status=404;data={message:'No published revision'}}
      else data=problem
    }else if(url.pathname==='/api/problems/fixture-sum'){
      const {versionId:_version,languages:_languages,...legacy}=problem
      data={...legacy,judgeMode:'STDIO',title:'Fixture legacy statement'}
    }else if(url.pathname==='/api/practice/history'){historyReads++;status=404;data={message:'History belongs to dedicated route'}}
    else if(url.pathname.startsWith('/api/practice/jobs/')){
      jobReads++
      assert(account,'Guest must not request private jobs')
      const id=url.pathname.split('/').at(-1)
      assert([runId,customId,submitId,oldId].includes(id))
      const queued=id===runId&&runReads++===0
      data={id,versionId:id===oldId?'30000000-0000-4000-8000-000000000002':versionId,
        kind:id===submitId?'SUBMIT':'RUN',language:'python',source:code,state:queued?'QUEUED':'TERMINAL',
        verdict:queued?null:id===customId?'RUN_COMPLETE':'ACCEPTED',createdAt:'2027-01-01T10:00:00.000Z',
        startedAt:queued?null:'2027-01-01T10:00:01.000Z',finishedAt:queued?null:'2027-01-01T10:00:02.000Z',
        diagnostics:'',result:queued?null:{passed:1,total:1,timeMs:3,memoryKb:256},
        samples:queued?[]:[{outcome:'ACCEPTED',stdout:id===submitId?'private-marker-not-for-submission':id===customId?'17':'3',stderr:''}]}
    }else{status=404;data={message:'No fixture route'}}
    return route.fulfill({status,headers,body:JSON.stringify(data)})
  })
  async function visit(path='/problems/fixture-sum'){const r=await page.goto(new URL(path,base).href,{waitUntil:'domcontentloaded',timeout:30000});assert(r?.ok())}
  async function layout(){
    assert(await page.evaluate(()=>{
      const width=document.documentElement.clientWidth
      return document.documentElement.scrollWidth<=width&&[...document.querySelectorAll('main h1, main h2, main label, main textarea, main button, main a')].every(el=>{
        const b=el.getBoundingClientRect();return !b.width||!b.height||b.left>=-1&&b.right<=width+1
      })
    }),'Workspace clips viewport')
  }
  const codeInput=page.getByLabel('Code',{exact:true}),sample=page.getByRole('button',{name:'Run sample',exact:true}),
    custom=page.getByRole('button',{name:'Run custom input',exact:true}),submit=page.getByRole('button',{name:'Submit',exact:true})
  await visit()
  await expect(page.getByRole('heading',{name:problem.title,exact:true})).toBeVisible()
  await expect(page.getByText('Add two integers.',{exact:true})).toBeVisible()
  await expect(page.getByRole('alert').filter({hasText:'Judge availability could not be checked'})).toBeVisible()
  await expect(sample).toBeDisabled()
  await expect(codeInput).toBeEnabled()
  capability='ready'
  await page.getByRole('button',{name:'Retry availability'}).click()
  await expect(sample).toBeEnabled()
  await page.getByLabel('Language',{exact:true}).selectOption('python')
  await expect(codeInput).toHaveValue('# Fixture starter')
  await codeInput.fill(code)
  await sample.click()
  await expect(page.getByText('Synthetic transport interruption',{exact:true})).toBeVisible()
  await sample.click()
  await expect(page.getByText('Server status: ACCEPTED',{exact:true})).toBeVisible({timeout:15000})
  await expect(page.getByText('Practice run · not scored',{exact:true})).toBeVisible()
  assert.equal(requestKeys[0],requestKeys[1],'Identical interrupted admission must reuse idempotency key')
  await page.getByLabel('Custom input',{exact:true}).fill('8 9')
  await custom.click()
  await expect(page.getByText('Server status: RUN_COMPLETE',{exact:true})).toBeVisible()
  await expect(page.getByText('Custom input run · not scored',{exact:true})).toBeVisible()
  await expect(page.getByLabel('Standard output')).toHaveText('17')
  await expect(page.getByText(/Passed .*run checks/)).toHaveCount(0)
  await submit.click()
  await expect(page.getByText('Judged submission',{exact:true})).toBeVisible()
  await expect(page.getByText('Server status: ACCEPTED',{exact:true})).toBeVisible()
  await expect(page.getByText(/Passed 1\/1 judged checks/)).toBeVisible()
  await expect(page.getByText('private-marker-not-for-submission',{exact:true})).toHaveCount(0)
  assert.equal(postCount,4)
  assert.notEqual(requestKeys[1],requestKeys[2]);assert.notEqual(requestKeys[2],requestKeys[3])
  assert.equal(new URL(page.url()).searchParams.get('job'),submitId)
  await page.reload()
  await expect(codeInput).toHaveValue(code)
  await expect(page.getByText('Judged submission',{exact:true})).toBeVisible()
  await codeInput.focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button',{name:'Reset to starter',exact:true})).toBeFocused()
  for(const width of [1440,390,320]){await page.setViewportSize({width,height:844});await layout();await expect(codeInput).toBeVisible()}
  await visit('/problems/fixture-sum?job='+oldId)
  await expect(page.getByRole('alert').filter({hasText:'current problem revision'})).toBeVisible()
  await expect(page.getByText('Server status: ACCEPTED',{exact:true})).toHaveCount(0)
  problemMode='legacy'
  await visit()
  await expect(page.getByRole('heading',{name:'Fixture legacy statement'})).toBeVisible()
  await expect(page.getByText('Legacy statement · no executable published revision',{exact:true})).toBeVisible()
  await expect(sample).toBeDisabled()
  await expect(submit).toBeDisabled()
  await expect(codeInput).toBeEnabled()
  const reads=jobReads;account=null;problemMode='published'
  await visit('/problems/fixture-sum?job='+submitId)
  await expect(page.getByRole('link',{name:'Sign in to run or submit'})).toBeVisible()
  await expect(submit).toBeDisabled()
  await expect(page.getByText('Server status: ACCEPTED',{exact:true})).toHaveCount(0)
  assert.equal(jobReads,reads)
  assert.equal(historyReads,0,'Editor must not fetch an account-wide duplicate history')
  assert.deepEqual(errors,[])
  console.log('PASS: actual local practice workspace independent statement/capability, saved draft, synthetic idempotent run retry, sample/custom/judged distinction, revision/guest scope, legacy read-only, keyboard/mobile; no actual execution.')
}finally{await context.close();await browser.close()}
