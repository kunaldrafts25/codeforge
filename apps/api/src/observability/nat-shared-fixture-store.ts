import { createHmac } from 'node:crypto'
import { Redis } from 'ioredis'
import { assertNatFixtureGuard, type NatFixtureBudget } from './nat-fixture-admission.js'

const WINDOW_MS=60_000
const MAX_KEYS=4096
const SCOPES=new Set(['peer','tentative','detail','status','standings'])
const script=String.raw`
local epoch=redis.call('GET',KEYS[1])
if not epoch or epoch~=ARGV[1] then return redis.error_reply('FIXTURE_EPOCH') end
local limit=tonumber(ARGV[2])
local window=tonumber(ARGV[3])
local cap=tonumber(ARGV[4])
if not limit or limit<1 or limit>1000 or window~=60000 or cap~=4096 then return redis.error_reply('FIXTURE_ARGUMENT') end
local time=redis.call('TIME')
local now=tonumber(time[1])*1000+math.floor(tonumber(time[2])/1000)
redis.call('ZREMRANGEBYSCORE',KEYS[2],'-inf',now)
local raw=redis.call('GET',KEYS[3])
if raw then
  local count=tonumber(raw)
  local ttl=redis.call('PTTL',KEYS[3])
  local score=redis.call('ZSCORE',KEYS[2],KEYS[3])
  if not count or count<1 or count~=math.floor(count) or count>limit or ttl<0 or ttl>window or not score or tonumber(score)<=now then
    return redis.error_reply('FIXTURE_STATE')
  end
  if count>=limit then return {0,ttl} end
  redis.call('INCR',KEYS[3])
  return {1,ttl}
end
-- Conservative reservation first: a later failed SET can leave unused index
-- capacity, never an unindexed live counter. Do not attempt rollback/refund.
if redis.call('ZSCORE',KEYS[2],KEYS[3]) then return redis.error_reply('FIXTURE_RESERVATION') end
if redis.call('ZCARD',KEYS[2])>=cap then return redis.error_reply('FIXTURE_CAPACITY') end
redis.call('ZADD',KEYS[2],now+window,KEYS[3])
if not redis.call('SET',KEYS[3],1,'PX',window,'NX') then return redis.error_reply('FIXTURE_STATE') end
return {1,window}
`

export type SharedNatFixtureConfig={namespace:string;epoch:string;key:Buffer;port:number;password:string}
export function sharedNatFixturePrefix(namespace:string) {return `cf:nat-fixture:{${namespace}}:v1:`}
export async function createSharedNatFixtureStore(config:SharedNatFixtureConfig) {
  assertNatFixtureGuard()
  if(process.env.CODEFORGE_NAT_SHARED!=='1'||!/^[a-f0-9]{32}$/.test(config.namespace)||
      !/^[a-f0-9]{64}$/.test(config.epoch)||config.key.length!==32||
      !Number.isInteger(config.port)||config.port<1024||config.port>65535||
      !/^[a-f0-9]{64}$/.test(config.password)||String(config.port)!==process.env.CODEFORGE_NAT_REDIS_PORT) {
    throw new Error('Shared store limited to local disposable fixture')
  }
  const prefix=sharedNatFixturePrefix(config.namespace)
  const redis=new Redis({host:'127.0.0.1',port:config.port,username:'fixture',password:config.password,
    lazyConnect:true,enableOfflineQueue:false,autoResendUnfulfilledCommands:false,
    maxRetriesPerRequest:0,retryStrategy:()=>null,connectTimeout:1000,commandTimeout:500,
    enableReadyCheck:false,disableClientInfo:true})
  let closed=false
  const latch=()=>{closed=true}
  redis.on('error',latch)
  redis.on('close',latch)
  try {await redis.connect()} catch {redis.disconnect();throw new Error('Fixture store connection unavailable')}
  const budget:NatFixtureBudget={
    async consume(scope,id,limit) {
      if(closed||redis.status!=='ready') throw new Error('Fixture store unavailable')
      if(!SCOPES.has(scope)||id.length<1||id.length>128||!Number.isInteger(limit)||limit<1||limit>1000) {
        closed=true; throw new Error('Invalid fixture bucket')
      }
      const digest=createHmac('sha256',config.key).update(scope).update('\0').update(id).digest('hex')
      try {
        const value:unknown=await redis.eval(script,3,prefix+'epoch',prefix+'active',prefix+'bucket:'+digest,
          config.epoch,String(limit),String(WINDOW_MS),String(MAX_KEYS))
        if(closed||!Array.isArray(value)||value.length!==2||!(value[0]===0||value[0]===1)||
            typeof value[1]!=='number'||!Number.isInteger(value[1])||value[1]<0||value[1]>WINDOW_MS) throw new Error()
        return value[0]===1
      } catch {
        // Unknown outcomes consume conservatively; no retry, fallback or epoch creation.
        closed=true
        throw new Error('Fixture store unavailable')
      }
    },
  }
  return {budget,close:()=>{closed=true;redis.disconnect()}}
}
