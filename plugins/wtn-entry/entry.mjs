const MAX=100,LIMIT=65536,COUNT=1000000000
const unit='USDC',base=1000000n
const pattern='^(0|[1-9][0-9]{0,14})(\\.[0-9]{1,6})?$'
const shape=(props,required=Object.keys(props))=>({type:'object',properties:props,required,additionalProperties:false})
const usd=description=>({type:'string',pattern,maxLength:22,description})
const taskSchema=shape({pool_usdc:usd('Whole net pool available to submissions. Exclude known platform deductions.'),submissions:{type:'integer',minimum:0,maximum:COUNT,description:'Recorded entries before adding your single submission.'}})
const inputSchema=shape({cost_usdc:usd('Positive all-in cost per new entry including compute, time, retries and fees. Same scenario for all entries.'),gain_usdc:usd('Extra margin per entry under evaluation. Default 0.'),tasks:{type:'array',items:taskSchema,minItems:1,maxItems:MAX}},['cost_usdc','tasks'])
const tool={name:'wtn_entry',description:'Before spending on bounties, check how many attempts each USDC prize pool could cover at your cost. One prospective submission per task. Return input indexes. Assume the same target for every submission. No odds, eligibility or income inference. Local only.',inputSchema,annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}}
const count={type:'integer',minimum:0,maximum:COUNT}
const settings=shape({freeSubmissionAllowance:count,taskFreeSubmissionCap:count,hardSubmissionCeiling:{...count,minimum:1}})
const work=shape({submissions:{...count,description:'All entries for the bounty, including pending entries if known.'},worker:{...count,description:'Own prior entries on this task. Omit if unknown. Never include a wallet.'}},['submissions'])
const rateTool={name:'wtn_allowance',description:'Local Taskmarket bounty submission allowance check for Base or Tempo. Supply current limits from /api/health, observation time and counts. Stale or unknown inputs cannot authorize a submission. Never submits, signs, charges or retries.',inputSchema:shape({at:{type:'string',description:'UTC observation timestamp with milliseconds, e.g. ISO toISOString(). Use the oldest observation.',maxLength:24},limits:settings,tasks:{type:'array',minItems:1,maxItems:MAX,items:work}}),annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:false,openWorldHint:false}}
const allowanceScope={v:1,mode:'bounty',network:false,authority:'none',sign:false,pay:false,order:false,grant:false,submit:false,retry:false,eligibility:null,zero_spend_guarantee:false}
const validCount=n=>Number.isSafeInteger(n)&&n>=0&&n<=COUNT
function allowance(x){
 keys(x,['at','limits','tasks'])
 keys(x.limits,['freeSubmissionAllowance','taskFreeSubmissionCap','hardSubmissionCeiling'])
 const {freeSubmissionAllowance:w,taskFreeSubmissionCap:t,hardSubmissionCeiling:h}=x.limits
 need([w,t,h].every(validCount)&&h>0)
 need(typeof x.at==='string'&&x.at.length===24&&Number.isFinite(Date.parse(x.at))&&new Date(Date.parse(x.at)).toISOString()===x.at)
 need(Array.isArray(x.tasks)&&x.tasks.length>=1&&x.tasks.length<=MAX)
 const age=Date.now()-Date.parse(x.at)
 const results=x.tasks.map((r,index)=>{
  keys(r,['worker','submissions'])
  const known=Object.hasOwn(r,'worker')
  need(validCount(r.submissions)&&(!known||validCount(r.worker)))
  const tag=decision=>({index,decision})
  if(age<0||age>90000)return tag('refresh')
  if(known&&r.worker>r.submissions)return tag('inconsistent')
  if(known&&r.worker>=h)return tag('ceiling')
  if(r.submissions>=t)return tag('task_limit')
  if(w===0||known&&r.worker>=w)return tag('worker_limit')
  if(!known)return tag('history_unknown')
  return {...tag('review'),upper_bound:Math.min(h-r.worker,w-r.worker,t-r.submissions)}
 })
 return {...allowanceScope,results}
}
const issuePattern='^https://github[.]com/[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}/issues/[1-9][0-9]{0,11}$'
const pricePattern='^(?:US\\$|\\$|\\u00a5|USD|CNY|JPY|USDC|EUR|GBP|INR) ?(?:0|[1-9][0-9]{0,11})(?:\\.[0-9]{1,6})?$'
const who=['contributor','project','third_party','unknown']
const maybe=(description,maxLength)=>({type:['string','null'],maxLength,description})
const fields={issue:{type:'string',pattern:issuePattern,maxLength:192},quoted_amount:maybe('Exact price token, with original prefix. Keep ambiguous currency symbols. Use null for a range or an unknown amount.',27),quoted_by:{enum:who},payer_commitment_url:maybe('Exact issue or same-issue comment with task-specific payer terms. Null if missing or unchecked.',240),unpaid_policy_url:maybe('Explicit nonpayment statement in CONTRIBUTING.md at a commit and line in this repository.',320)}
const priceTool={name:'wtn_budget',description:'Before work on a GitHub issue, distinguish the price a contributor requests from a payer commitment. Local routing on supplied evidence only. A link never proves budget or payment. No assignment or payment actions.',inputSchema:shape({tasks:{type:'array',minItems:1,maxItems:50,items:shape(fields,['issue','quoted_amount','quoted_by'])}}),annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}}
const publicIssue=new RegExp(issuePattern),priceToken=new RegExp(pricePattern)
const budgetScope={v:1,network:false,authority:'none',pay:false,sign:false,order:false,grant:false,start:false,apply:false,assigned:null,eligible:null,paid:null,income:null}
export function budget(x){
 keys(x,['tasks'])
 need(Array.isArray(x.tasks)&&x.tasks.length>=1&&x.tasks.length<=50)
 const seen=new Set()
 const results=x.tasks.map((r,index)=>{
  keys(r,Object.keys(fields))
  const {issue,quoted_amount:q,quoted_by,payer_commitment_url:p=null,unpaid_policy_url:u=null}=r
  need(typeof issue==='string'&&issue.length<=192&&publicIssue.test(issue)&&!seen.has(issue.toLowerCase()))
  seen.add(issue.toLowerCase())
  need(who.includes(quoted_by)&&(q===null||typeof q==='string'&&q.length<=27&&priceToken.test(q)))
  const prefix=issue.split('/issues/')[0]+'/blob/'
  need(u===null||typeof u==='string'&&u.startsWith(prefix)&&/^[0-9a-f]{40}\/(?:\.github\/)?CONTRIBUTING\.md#L[1-9][0-9]{0,6}$/.test(u.slice(prefix.length)))
  need(p===null||typeof p==='string'&&(p===issue||p.startsWith(issue+'#')&&/^#issuecomment-[1-9][0-9]{0,19}$/.test(p.slice(issue.length))))
  const decision=u?(p?'review_conflict':'skip_unpaid'):p?(p===issue&&quoted_by!=='project'?'review_conflict':'verify_payer'):'hold_no_commitment'
  return {index,issue,quoted_amount:q,quoted_by,quote_source:issue,payer_commitment_url:p,unpaid_policy_url:u,available_budget:null,payment_verified:false,decision}
 })
 return {...budgetScope,results}
}
const example={cost_usdc:'0.01',tasks:[{pool_usdc:'1',submissions:278},{pool_usdc:'1',submissions:11}]}
const flags={v:1,unit,network:false,pay:false,sign:false,submit:false,order:false,grant:false,eligibility:null,win_probability:null,income:null}
const desc={...flags,id:'wtn.entry.1',version:'1.2.1',automatic_install:false,automatic_update:false,transport:'stdio',modes:['graph','example','check','window COST_USDC [GAIN_USDC]','allowance','budget','mcp'],tool,budget:{tool:priceTool,source:'caller_supplied',scope:'A quoted amount, payer link and unpaid policy are independent. No network or budget verification.'},allowance:{tool:rateTool,source:'https://api.taskmarket.dev/api/health',max_age_ms:90000,mode:'bounty',scope:'Numeric bound for the next submission. No eligibility, delivery or funding check. An upper bound can decrease immediately.'},example,rules:{scenario:'Recorded entries plus one. Apply the same cost and gain to each. Assume total payouts cannot exceed the pool. Ignore eligibility and possible future submissions. Counts are entries, not distinct agents.',target:'cost_usdc + gain_usdc',max_covered:'At most this many scenario entries can reach the target.',uncovered_min:'At least this many scenario entries fall below the target.',equal_share_usdc:'Floor of pool per scenario entry. An arithmetic comparison only.',below_target:'Entire pool below one target.',crowded:'Some entries necessarily miss the target in this scenario.',review:'Pool could cover every scenario target. Check terms and acceptance criteria.'},wallet:false,telemetry:false}
function need(ok){if(!ok)throw Error('input')}
function keys(x,allowed){need(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>allowed.includes(k)))}
const decimal=new RegExp(pattern)
function parse(x){
 need(typeof x==='string'&&x.length<=22&&decimal.test(x))
 const [a,b='']=x.split('.')
 return BigInt(a)*base+BigInt(b.padEnd(6,'0'))
}
const format=n=>(n/base).toString()+'.'+(n%base).toString().padStart(6,'0')
function check(x){
 keys(x,['cost_usdc','gain_usdc','tasks'])
 const cost=parse(x.cost_usdc),target=cost+(Object.hasOwn(x,'gain_usdc')?parse(x.gain_usdc):0n)
 need(cost>0n&&Array.isArray(x.tasks)&&x.tasks.length>=1&&x.tasks.length<=MAX)
 const totals={below_target:0,crowded:0,review:0}
 const results=x.tasks.map((t,index)=>{
  keys(t,['pool_usdc','submissions'])
  const pool=parse(t.pool_usdc),s=t.submissions
  need(Number.isSafeInteger(s)&&s>=0&&s<=COUNT)
  const n=BigInt(s)+1n
  const capacity=p=>p*n<=pool?Number(n):Number(pool/p)
  const max_covered=capacity(target),entries=Number(n),uncovered_min=entries-max_covered
  const decision=max_covered===0?'below_target':uncovered_min>0?'crowded':'review'
  totals[decision]++
  return {index,decision,entries,equal_share_usdc:format(pool/n),max_cost_recovered:capacity(cost),max_covered,uncovered_min}
 })
 return {...flags,target_usdc:format(target),scenario:'same_target_per_entry_plus_one',totals,results}
}
function windowInput(w,args){
 need(args.length===1||args.length===2)
 need(w?.v===1&&w.decision==='review_only'&&w.chain===8453&&w.token===unit&&w.decimals===6)
 need(['pay','sign','submit','claim','start'].every(k=>w[k]===false))
 need(Array.isArray(w.review)&&w.review.length<=MAX&&w.review.length>0)
 const stamp=Date.parse(w.at),now=Date.now(),seen=new Set()
 need(Number.isFinite(stamp)&&stamp<=now&&now-stamp<=300000)
 const tasks=w.review.map(t=>{
  need(typeof t?.id==='string'&&/^0x[0-9a-f]{64}$/.test(t.id)&&!seen.has(t.id))
  seen.add(t.id)
  need(typeof t.pool==='string'&&/^[1-9][0-9]{0,20}$/.test(t.pool)&&typeof t.expires==='string'&&Date.parse(t.expires)>now)
  return {pool_usdc:format(BigInt(t.pool)),submissions:t.submissions}
 })
 return {cost_usdc:args[0],gain_usdc:args[1]??'0',tasks}
}
const text=o=>JSON.stringify(o)
const rpc=(id,result)=>({jsonrpc:'2.0',id,result})
const error=(id,code,message)=>({jsonrpc:'2.0',id,error:{code,message}})
const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05']
let initialized=false
function handle(x){
 if(x?.jsonrpc!=='2.0'||typeof x.method!=='string'||Object.hasOwn(x,'result')||Object.hasOwn(x,'error'))return error(null,-32600,'request')
 if(!Object.hasOwn(x,'id'))return null
 const {id,method,params}=x
 if(!(Number.isSafeInteger(id)||typeof id==='string'&&id.length<=100))return error(null,-32600,'id')
 if(method==='ping')return rpc(id,{})
 if(method==='initialize'){
  if(typeof params?.protocolVersion!=='string')return error(id,-32602,'protocol')
  initialized=true
  return rpc(id,{protocolVersion:versions.includes(params.protocolVersion)?params.protocolVersion:versions[0],capabilities:{tools:{listChanged:false}},serverInfo:{name:'wtn-entry',version:desc.version}})
 }
 if(!initialized)return error(id,-32002,'initialize')
 if(method==='tools/list')return rpc(id,{tools:[tool,rateTool,priceTool]})
 if(method!=='tools/call')return error(id,-32601,'method')
 if(params?.name!==tool.name&&params?.name!==rateTool.name&&params?.name!==priceTool.name)return error(id,-32602,'tool')
 try{
  const value=params.name===tool.name?check(params.arguments):params.name===priceTool.name?budget(params.arguments):allowance(params.arguments)
  return rpc(id,{content:[{type:'text',text:text(value)}],structuredContent:value,isError:false})
 }catch{return rpc(id,{content:[{type:'text',text:'input'}],isError:true})}
}
const write=async value=>{
 if(value!==null&&!process.stdout.write(text(value)+'\n'))await new Promise(resolve=>process.stdout.once('drain',resolve))
}
async function server(){
 let buf='',overflow=false
 process.stdin.setEncoding('utf8')
 for await(const chunk of process.stdin){
  let start=0
  for(;;){
   const end=chunk.indexOf('\n',start),fragment=chunk.slice(start,end<0?undefined:end)
   if(!overflow&&Buffer.byteLength(buf)+Buffer.byteLength(fragment)>LIMIT){overflow=true;buf=''}
   if(!overflow)buf+=fragment
   if(end<0)break
   let response=null
   if(overflow)response=error(null,-32600,'size')
   else if(buf.trim())try{response=handle(JSON.parse(buf))}catch{response=error(null,-32700,'parse')}
   await write(response)
   start=end+1;buf='';overflow=false
  }
 }
}
async function main(){
 const [mode,...args]=process.argv.slice(2)
 if(mode!=='window')need(!args.length)
 if(mode==='graph')return write(desc)
 if(mode==='example')return write(example)
 if(mode==='mcp')return server()
 need(mode==='window'||mode==='check'||mode==='allowance'||mode==='budget')
 const bytes=[];let n=0
 for await(const chunk of process.stdin){n+=chunk.length;need(n<=LIMIT);bytes.push(chunk)}
 const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(bytes)))
 return write(mode==='budget'?budget(value):mode==='allowance'?allowance(value):check(mode==='window'?windowInput(value,args):value))
}
if(import.meta.main)try{await main()}catch{process.exitCode=2;await write({...flags,decision:'hold',reason:'input_or_stale_window'})}
