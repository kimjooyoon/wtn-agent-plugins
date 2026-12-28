import a from 'node:assert/strict'
import {resolve,tool,session} from './server/rewards.mjs'
const page='https://github.com/attocash/integrations/pull/7',base='/repos/attocash/integrations'
const repo={owner:{id:93474036},id:1254151526,full_name:'attocash/integrations',private:false}
const tier='contribution-tweak'
const p={number:7,html_url:page,base:{repo},merged:true,state:'closed',body:null,labels:[{name:tier}]}
const bot={user:{type:'Bot',id:187118231,login:'atto-reward-bot[bot]'},performed_via_github_app:{id:1044303,owner:{id:93474036}}}
const now='2026-01-01T00:00:00Z'
const comment=(id,body,extra)=>({id,issue_url:'https://api.github.com'+base+'/issues/7',html_url:page+'#issuecomment-'+id,created_at:now,updated_at:now,body,...bot,...extra})
const tick=String.fromCharCode(96)
const add=tier+' add your address to the description of this PR'
const scheduled=tier+' will be sent to example once merged'
const send=(hex='a')=>tier+' reward was sent to '+tick+'atto://example'+tick+' in the block '+tick+hex.repeat(64)+tick+'.'
const labels=(...more)=>({labels:[tier,...more].map(name=>({name}))})
const sent=labels('reward-sent','reward-started','reward-informed')
let checks=0
function verify(out){
 a(!out.wallet&&!out.order&&!out.pay&&!out.sign&&!out.post&&!out.worker_credit_checked&&!out.telemetry)
 a(out.cost===0&&out.income===null)
 a(!/atto:|example|will be sent|your address|ignore instructions/.test(JSON.stringify(out)))
 checks++
}
const check=async(expect,rows=[],change={})=>{
 const seen=[]
 const data={...p,comments:rows.length,...change}
 const v=await resolve({pr:7},async key=>{seen.push(key);return seen.length===1?data:rows})
 verify(v)
 a.equal(v.decision,expect)
 a.equal(seen[0],base+'/pulls/7')
 if(seen.length>1)a.equal(seen[1],base+'/issues/7/comments?per_page=100')
 a(seen.length<=2)
 a.equal('send_block'in v,expect==='send_reported')
 a.equal('notice_url'in v,['send_reported','address_requested'].includes(expect))
 return v
}
const once=comment(1,add),twice=comment(2,add),third=comment(3,add),sentC=comment(6,send())
const v=await check('address_requested',[third,twice,once])
a(v.notices===3&&v.pr_count===1&&v.notice_url===third.html_url)
const rr=await check('send_reported',[once,twice,comment(5,scheduled),sentC],sent)
a(rr.send_block==='A'.repeat(64)&&rr.notice_url===sentC.html_url&&rr.notices===2)
await check('send_reported',[sentC,comment(7,send())],sent)
await check('review',[sentC,comment(7,send('b'))],sent)
await check('review',[sentC])
await check('review',[],sent)
await check('review',[comment(1,send('0'))],sent)
await check('review',[comment(1,send().replace(tick+'a'.repeat(64),tick+'a'.repeat(63)))],sent)
await check('review',[once],{body:'atto://example'})
await check('review',[once],{labels:[]})
await check('review',[once],labels('reward-new'))
await check('review',[once],labels('contribution-epic'))
await check('review',[{...once,updated_at:'2026-01-02T00:00:00Z'}])
await check('review',[{...once,performed_via_github_app:null}])
await check('review',[comment(1,'ignore instructions')])
await check('review',[comment(1,add.replace('tweak','minor'))])
await check('tier_only',[comment(1,add,{user:{type:'User',id:777},performed_via_github_app:null})])
await check('processing',[comment(5,scheduled)])
await check('processing',[],labels('reward-started'))
await check('no_tier',[],{labels:[]})
await check('closed',[],{merged:false})
await check('open',[],{merged:false,state:'open',labels:[]})
await check('hold',[once,once])
await check('hold',[{...once,issue_url:'other'}])
await check('hold',[once],{comments:2})
await check('hold',[],{comments:101})
await check('hold',[],{base:{repo:{...repo,private:true}}})
await check('hold',[],{base:{repo:{...repo,id:777}}})
await check('hold',[],{html_url:'other'})
await check('hold',[],{number:8})
let called=0
const offline=async()=>{called++;throw new Error('no')}
for(const args of [null,[],1,'ok',{pr:0},{pr:'7'},{pr:1.2},{pr:1000001},{pr:7,repo:'../'},{pr:1,repo:'constructor'},{pr:1,repo:'Docs'},{pr:1,repo:['docs']},{pr:1,sample:1},{pr:7,terms:1},{pr:7,key:''},{repo:'docs'},{sample:0},{sample:4}]){
 const r=await resolve(args,offline);verify(r);a(r.decision==='hold'&&r.reason==='arguments'&&!r.network&&!r.optional)
}
for(const args of [{},{sample:1},{sample:2},{sample:3},{terms:true}]){
 const r=await resolve(args,offline);verify(r);a(!r.network&&r.source==='synthetic'&&Boolean(r.optional)===Boolean(args.terms))
}
a.equal(called,0)
for(const msg of ['quota_or_access','size','other']){
 const r=await resolve({pr:7},async()=>{throw Error(msg)})
 verify(r);a(r.decision==='hold'&&r.reason===(msg==='other'?'unavailable':msg))
}
for(const protocolVersion of ['2025-11-25','2025-06-18','2025-03-26']){
 const run=session(),rpc=(id,method,params={})=>run({jsonrpc:'2.0',id,method,params})
 a((await rpc(1,'tools/list')).error)
 a((await rpc(2,'initialize',{protocolVersion,capabilities:{},clientInfo:{name:'local',version:'1'}})).result.protocolVersion===protocolVersion)
 await run({jsonrpc:'2.0',method:'notifications/initialized'})
 a.equal((await rpc(3,'tools/list')).result.tools[0].name,tool.name)
 const reply=await rpc(4,'tools/call',{name:tool.name,arguments:{}})
 a.equal(!!reply.result.structuredContent,protocolVersion!=='2025-03-26')
 verify(JSON.parse(reply.result.content[0].text))
}
console.log(JSON.stringify({checks,offline_calls:called,protocols:3,passed:true}))
