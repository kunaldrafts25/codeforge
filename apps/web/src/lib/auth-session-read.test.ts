import { describe, it, expect } from 'vitest'
import { createSessionReadGate } from './auth-session-read'
const tick=()=>Promise.resolve()
function deferred(){let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r});return{promise,resolve}}

describe('AuthProvider request lifecycle',()=>{
  it('coalesces strict replay and concurrent reads, never caches settled user',async()=>{
    const gate=createSessionReadGate(),delay=deferred()
    let calls=0
    const task=async()=>{calls++;await delay.promise}
    const release=gate.mount()
    const first=gate.read(task)
    release()
    const dispose=gate.mount()
    expect(gate.read(task)).toBe(first)
    await tick();expect(calls).toBe(1)
    delay.resolve();await first
    await gate.read(task);expect(calls).toBe(2)
    dispose()
  })
  it('invalidates old reads before cookie rotation, blocks mid-mutation reads and serializes logout',async()=>{
    const gate=createSessionReadGate(),old=deferred(),login=deferred(),started=deferred()
    const dispose=gate.mount()
    const events:string[]=[]
    let oldSignal:AbortSignal|undefined
    const stale=gate.read(async read=>{oldSignal=read.signal;await old.promise;if(read.current())events.push('stale user')})
    await tick()
    const first=gate.mutate(async()=>{events.push('login start');started.resolve();await login.promise;events.push('login cookie')},
      ()=>gate.read(async read=>{if(read.current())events.push('new user')}))
    await started.promise
    expect(oldSignal?.aborted).toBe(true)
    await gate.read(async()=>{events.push('mid-rotation read')})
    const second=gate.mutate(async()=>{events.push('logout cookie')})
    old.resolve();await stale
    login.resolve();await first;await second
    expect(events).toEqual(['login start','login cookie','new user','logout cookie'])
    dispose()
  })
  it('disposal aborts pending user read and failed mutation does not block later fresh read',async()=>{
    const gate=createSessionReadGate(),delay=deferred()
    const dispose=gate.mount()
    let applied=false
    const stale=gate.read(async read=>{await delay.promise;applied=read.current()})
    await tick();dispose();await tick();delay.resolve();await stale
    expect(applied).toBe(false)
    const release=gate.mount()
    await expect(gate.mutate(async()=>{throw Error('failed')})).rejects.toThrow('failed')
    await gate.read(async read=>{applied=read.current()})
    expect(applied).toBe(true)
    release()
  })
})
