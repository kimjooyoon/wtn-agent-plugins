import {request} from 'node:https'
import {Readable} from 'node:stream'
import {fileURLToPath} from 'node:url'
import {realpathSync} from 'node:fs'
const api='https://api.taskmarket.dev/api/',health=api+'health'
const feeds=[8453,4217].flatMap(chain=>['claim','bounty'].map(mode=>[chain,mode,api+'tasks?chainId='+chain+'&status=open&mode='+mode+'&limit=100']))
const paths=[health,...feeds.map(f=>f[2]),health]
const guard={v:1,authority:'none',claim:false,pay:false,sign:false,submit:false,order:false,automatic_retry:false,credentials:false,eligibility:null,funding_verified:null,zero_spend_guarantee:false}
const uint=n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000000
const money=n=>typeof n==='string'&&/^(0|[1-9][0-9]{0,23})$/.test(n)
const need=(x,k)=>{if(!x)throw Error(k)}
const stamp=s=>{need(typeof s==='string'&&Number.isFinite(Date.parse(s))&&new Date(Date.parse(s)).toISOString()===s,'date');return Date.parse(s)}
function rules(h){
 const {freeSubmissionAllowance:worker,taskFreeSubmissionCap:task,hardSubmissionCeiling:ceiling}=h?.limits||{}
 need([worker,task,ceiling].every(uint)&&ceiling>0,'limits')
 return {worker,task,ceiling}
}
export function summarize(pages,now=Date.now()){
 need(Array.isArray(pages)&&pages.length===paths.length,'pages')
 for(const [i,p]of pages.entries())need(p.url===paths[i]&&Number.isSafeInteger(p.time)&&now-p.time<=90000&&p.time-now<=5000,'freshness')
 const limits=rules(pages[0].body)
 need(JSON.stringify(limits)===JSON.stringify(rules(pages.at(-1).body)),'limits_changed')
 const seen=new Set(),groups=[]
 const at=new Date(Math.min(now,...pages.map(p=>p.time))).toISOString()
 const effective={freeSubmissionAllowance:limits.worker,taskFreeSubmissionCap:limits.task,hardSubmissionCeiling:limits.ceiling}
 for(const [i,[chain,mode,url]] of feeds.entries()){
  const page=pages[i+1].body
  need(Array.isArray(page?.tasks)&&page.tasks.length<=100&&typeof page.hasMore==='boolean','page')
  need(page.hasMore?typeof page.nextCursor==='string'&&page.nextCursor.length>0:page.nextCursor===null,'page')
  const summary={chain,mode,source:url,sampled:page.tasks.length,more:page.hasMore,excluded:{state:0,restricted:0,stake:0,deduction:0},task_cap_reached:0,under_task_cap:0,default_50_vs_live_disagree:0,review:[]}
  for(const t of page.tasks){
   need(t.chainId===chain&&t.mode===mode&&typeof t.id==='string'&&/^0x[0-9a-f]{64}$/.test(t.id),'scope')
   need(!seen.has(chain+':'+t.id),'duplicate');seen.add(chain+':'+t.id)
   need(uint(t.submissionCount)&&uint(t.platformFeeBps)&&uint(t.stakeBps)&&typeof t.stakeRequired==='boolean'&&typeof t.hasAccessPassword==='boolean'&&typeof t.submissionWindowOpen==='boolean'&&Array.isArray(t.identity)&&Array.isArray(t.verifiedBy),'fields')
   need(money(t.reward)&&money(t.netReward)&&BigInt(t.netReward)<=BigInt(t.reward),'amount')
   if(t.status!=='open'||t.phase!=='active'||stamp(t.expiryTime)<=now||t.claimedBy!==null||t.hire!==null||t.reward==='0'||t.submissionWindowOpen!==(mode==='bounty')){summary.excluded.state++;continue}
   if(t.taskVisibility!=='public'||t.hasAccessPassword||t.identity.length||t.verifiedBy.length){summary.excluded.restricted++;continue}
   if(t.stakeRequired||t.stakeBps!==0){summary.excluded.stake++;continue}
   if(t.platformFeeBps!==0||t.reward!==t.netReward){summary.excluded.deduction++;continue}
   if(mode==='bounty'){
    if((t.submissionCount>=50)!==(t.submissionCount>=limits.task))summary.default_50_vs_live_disagree++
    if(t.submissionCount>=limits.task)summary.task_cap_reached++;else summary.under_task_cap++
    if(t.submissionCount>=limits.task||limits.worker===0)continue
   }
   summary.review.push({id:t.id,expires:t.expiryTime,submissions:t.submissionCount})
  }
  summary.allowance_input=mode==='bounty'&&summary.review.length?{at,limits:effective,tasks:summary.review.map(({submissions})=>({submissions}))}:null
  groups.push(summary)
 }
 return {...guard,status:'review_only',at,captured:new Date(now).toISOString(),scope:'first_page_per_chain_and_mode',allowance_source:health,limits:effective,worker_history:'unknown',groups}
}
function publicGet(input){
 const u=new URL(input)
 if(!(paths.includes(u.href))||u.username||u.password||u.hash||u.href!==input)throw Error('source')
 const policy={servername:u.hostname,agent:false,rejectUnauthorized:true,minVersion:'TLSv1.3',maxVersion:'TLSv1.3',ecdhCurve:'X25519MLKEM768'}
 return new Promise((resolve,reject)=>{
  let peer
  const req=request(u,{...policy,method:'GET',headers:{accept:'application/json','user-agent':'WTN-Entry/1.1'},signal:AbortSignal.timeout(10000)},res=>{
   if(!peer||req.socket!==peer||res.socket!==peer){res.destroy();reject(Error('source'));return}
   const status=res.statusCode
   resolve({status,ok:status>=200&&status<300,headers:new Headers(res.headers),body:Readable.toWeb(res)})
  })
  req.once('error',reject)
  req.once('close',()=>{if(!peer)reject(Error('source'))})
  req.once('socket',socket=>socket.once('secureConnect',()=>{
   try{
    if(req.destroyed||socket.destroyed||!socket.writable||req.socket!==socket||
     socket.authorized!==true||socket.authorizationError||socket.isSessionReused()||
     socket.servername!==policy.servername||socket.getProtocol()!==policy.minVersion)throw Error('source')
    peer=socket
    req.end()
   }catch{req.destroy(Error('source'))}
  }))
 })
}
async function page(url){
 const r=await publicGet(url)
 const time=Date.parse(r.headers.get('date')),age=r.headers.get('age')??'0'
 if(r.status!==200||!r.headers.get('content-type')?.toLowerCase().startsWith('application/json')||!/^\d+$/.test(age)||+age>90){
  await r.body?.cancel();throw Error(r.status===402?'charge_required':r.status===429?'rate_limit':'source')
 }
 let n=0;const chunks=[]
 for await(const b of r.body){n+=b.length;need(n<=4000000,'size');chunks.push(b)}
 return {url,time,body:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))}
}
export async function scan(load=page){
 try{
  const data=[]
  for(const url of paths)data.push(await load(url))
  return summarize(data)
 }catch(e){
  const reason=['limits','limits_changed','charge_required','rate_limit','fields','amount','page','freshness','scope','duplicate','date','size'].includes(e?.message)?e.message:'source'
  return {...guard,status:'hold',groups:null,reason}
 }
}
if(process.argv[1]&&process.argv[1]!=='-'&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){
 const [mode,...extra]=process.argv.slice(2)
 if(extra.length||!['graph','scan'].includes(mode))process.exitCode=64
 else{
  const out=mode==='graph'?{...guard,id:'wtn.allowance.discovery.1',modes:['graph','scan'],network:'six explicit public GETs for scan only',sources:paths,limits:'First page only. Current worker counts, pending submissions, task-specific costs, escrow, eligibility and delivery terms remain unverified. Re-read the task and limits before a decision. Never use this output to authorize a write.'}:await scan()
  console.log(JSON.stringify(out));if(out.status==='hold')process.exitCode=2
 }
}
