import {request} from 'node:https'
const repositories=Object.freeze({integrations:1254151526,'integrations-n8n':1318626556,commons:635020090,docs:768304066})
const github='https://github.com/',org='attocash/',api='https://api.github.com/repos/'
const safe={v:1,cost:0,wallet:false,order:false,pay:false,sign:false,post:false,telemetry:false,worker_credit_checked:false,income:null}
const terms={unit:'USDC',total:'1',min:1,max:10,request:'review N',url:'https://github.com/kimjooyoon/wtn-agent-plugins/issues/4',nonbinding:true,scope:'Separate public evidence review of 1-10 Atto PRs. A public reply exposes your GitHub handle. Get explicit authorization first. Never send an address, key or transaction. No work, order or checkout without separate agreement.'}
export const tool={name:'wtn_atto_rewards',description:'Check one public Atto contribution PR for repeated reward notices and the next step. Pass pr for a live unauthenticated GitHub read (1-2 requests; GitHub sees the PR and client IP). {} is an offline example. A send notice alone cannot establish recipient credit. Independent of Atto. Never enter a wallet or key.',annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:true},inputSchema:{type:'object',additionalProperties:false,properties:{
 pr:{type:'integer',minimum:1,maximum:1000000,description:'Public pull request number.'},
 repo:{type:'string',enum:Object.keys(repositories),description:'Repository under attocash. Defaults to integrations. Requires pr.'},
 sample:{type:'integer',minimum:1,maximum:3,description:'Synthetic offline case in place of pr. 1 repeated request, 2 send notice, 3 open.'},
 terms:{type:'boolean',description:'Include optional WTN review terms. No automatic reply.'}
}}}
const pos=x=>Number.isSafeInteger(x)&&x>0
function requireValue(ok,code='metadata'){if(!ok)throw new Error(code)}
const eligible=s=>/^contribution-(?:tweak|minor|major|epic)$/.test(s)
function decide(state){
 const {merged,open,tier,labels,requestCount,scheduled,blocks,flag,address}=state
 const decision=(name,next)=>({decision:name,next})
 if(flag||labels.includes('reward-sent')!==!!blocks.length||blocks.length>1)return decision('review','check_conflicting_or_incomplete_evidence')
 if(!merged){
  if(blocks.length||(!open&&(requestCount||scheduled)))return decision('review','check_merge_state')
  return open?decision('open','await_review_and_merge'):decision('closed','no_merge_observed')
 }
 if(!tier)return labels.some(x=>x.startsWith('reward-'))||requestCount||scheduled?decision('review','check_missing_tier'):decision('no_tier','no_contribution_label_observed')
 if(blocks.length===1)return decision('send_reported','verify_receiver_and_linked_credit_separately')
 if(scheduled||labels.includes('reward-started'))return decision('processing','check_latest_official_notice')
 if(requestCount)return address?decision('review','check_address_change_against_latest_notice'):decision('address_requested','owner_review_official_request_and_address_privacy')
 return decision('tier_only','await_official_notice')
}
function sampleRun(k){
 const state={merged:k!==3,open:k===3,tier:k===3?null:'contribution-tweak',labels:k===2?['reward-sent']:[],requestCount:k===1?3:0,scheduled:k===2,blocks:k===2?['simulated']:[],flag:false,address:k===2}
 return {sample:k,source:'synthetic',network:false,notices:state.requestCount,pr_count:1,...decide(state)}
}
const markers=['reward-informed','reward-started','reward-sent']
export function classify(repo,pr,p,comments){
 const slug=org+repo,page=github+slug+'/pull/'+pr,base=api+slug
 requireValue(Object.hasOwn(repositories,repo)&&pos(pr)&&pr<=1000000)
 requireValue(p.number===pr&&p.html_url===page&&p.base?.repo?.id===repositories[repo]&&p.base.repo.full_name===slug&&p.base.repo.private===false&&p.base.repo.owner?.id===93474036)
 requireValue(typeof p.merged==='boolean'&&['open','closed'].includes(p.state)&&(!p.merged||p.state==='closed')&&(p.body===null||typeof p.body==='string'))
 requireValue(Array.isArray(p.labels)&&p.labels.every(x=>typeof x.name==='string')&&Array.isArray(comments)&&comments.length<=100&&comments.length===p.comments,'incomplete_comments')
 const labels=p.labels.map(x=>x.name),tiers=labels.filter(eligible),tier=tiers[0]??null
 const ids=new Set(),hashes=new Set(),advice=[],sent=[]
 let requests=0,scheduled=false,flag=tiers.length>1||labels.some(x=>(x.startsWith('contribution-')&&!eligible(x))||(x.startsWith('reward-')&&!markers.includes(x)))
 for(const c of comments){
  requireValue(pos(c.id)&&!ids.has(c.id)&&c.issue_url===base+'/issues/'+pr&&c.html_url===page+'#issuecomment-'+c.id,'incomplete_comments')
  ids.add(c.id)
  if(c.user?.id!==187118231&&c.performed_via_github_app?.id!==1044303)continue
  if(c.user?.type!=='Bot'||c.user.id!==187118231||c.user.login!=='atto-reward-bot[bot]'||c.performed_via_github_app?.id!==1044303||c.performed_via_github_app?.owner?.id!==93474036||c.created_at!==c.updated_at||!Number.isFinite(Date.parse(c.created_at))||typeof c.body!=='string'){flag=true;continue}
  const classes=c.body.match(/contribution-[a-z-]+/g)
  if(classes?.length!==1||classes[0]!==tier){flag=true;continue}
  const block=c.body.match(/reward was sent to .+ in the block \x60([0-9a-fA-F]{64})\x60\./)
  if(block&&/^[a-fA-F0-9]{64}$/.test(block[1])&&!/^0+$/.test(block[1])){
   hashes.add(block[1].toUpperCase());sent.push(c.id)
  }else if(c.body.includes('add your address to the description of this PR')){requests++;advice.push(c.id)}
  else if(c.body.includes('will be sent to')&&c.body.includes('once merged'))scheduled=true
  else flag=true
 }
 const blocks=[...hashes]
 const verdict=decide({merged:p.merged,open:p.state==='open',tier,labels,requestCount:requests,scheduled,blocks,flag,address:/atto:\/\//i.test(p.body??'')})
 const out={source:'github',pr_count:1,pr_url:page,merged:p.merged,tier:tiers.length===1?tier:null,notices:requests,...verdict}
 if(out.decision==='send_reported'){out.send_block=blocks[0];out.notice_url=page+'#issuecomment-'+Math.max(...sent)}
 if(out.decision==='address_requested')out.notice_url=page+'#issuecomment-'+Math.max(...advice)
 return out
}
function readPublic(path){
 return new Promise((resolve,reject)=>{
  const req=request({hostname:'api.github.com',port:443,method:'GET',path,agent:false,minVersion:'TLSv1.3',rejectUnauthorized:true,signal:AbortSignal.timeout(9000),headers:{'user-agent':'WTN-AttoRewards/1.0','accept':'application/vnd.github+json'}},res=>{
   const fail=code=>{reject(new Error(code));res.destroy()}
   if(res.statusCode===403||res.statusCode===429)return fail('quota_or_access')
   if(res.statusCode!==200||!res.socket.authorized||!res.headers['content-type']?.startsWith('application/json'))return fail('unavailable')
   if(/rel="next"/.test(res.headers.link||''))return fail('incomplete_comments')
   const chunks=[];let bytes=0
   res.on('error',reject)
   res.on('data',b=>{bytes+=b.length;if(bytes>1200000)return fail('size');chunks.push(b)})
   res.on('end',()=>{try{requireValue(res.complete);resolve(JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(chunks))))}catch{reject(new Error('metadata'))}})
  })
  req.on('error',reject);req.end()
 })
}
export async function resolve(args={},get=readPublic){
 let reads=0
 const result=value=>({...safe,...value,...(args?.terms===true?{optional:{...terms}}:{})})
 try{
  requireValue(object(args)&&Object.keys(args).every(k=>Object.hasOwn(tool.inputSchema.properties,k))&&(!('terms'in args)||typeof args.terms==='boolean'),'arguments')
  if(!('pr'in args)){
   const k='sample'in args?args.sample:1
   requireValue(!('repo'in args)&&pos(k)&&k<=3,'arguments')
   return result(sampleRun(k))
  }
  const {pr,repo='integrations'}=args
  requireValue(!('sample'in args)&&pos(pr)&&pr<=1000000&&typeof repo==='string'&&Object.hasOwn(repositories,repo),'arguments')
  const base='/repos/'+org+repo
  reads++
  const p=await get(base+'/pulls/'+pr)
  requireValue(Number.isSafeInteger(p.comments)&&p.comments>=0&&p.comments<=100,'incomplete_comments')
  let rows=[]
  if(p.comments){reads++;rows=await get(base+'/issues/'+pr+'/comments?per_page=100')}
  return result({...classify(repo,pr,p,rows),network:true,reads,at:new Date().toISOString()})
 }catch(e){
  const reason=['arguments','quota_or_access','unavailable','incomplete_comments','size','metadata'].includes(e?.message)?e.message:'unavailable'
  return {...safe,decision:'hold',network:reads>0,reads,reason}
 }
}
const specs=["2025-11-25","2025-06-18","2025-03-26"]
function object(x){return x!==null&&typeof x==='object'&&!Array.isArray(x)}
export function session(){
 let phase=0,activeVersion=specs[0]
 return async message=>{
  let id=null
  const ok=result=>({jsonrpc:'2.0',id,result})
  const err=(code,message)=>({jsonrpc:'2.0',id,error:{code,message}})
  const invalid=()=>err(-32602,'Invalid params')
  if(!object(message)||message.jsonrpc!=='2.0'||typeof message.method!=='string'){
   if(object(message)&&message.jsonrpc==='2.0'&&('result' in message||'error' in message))return
   return err(-32600,'Invalid Request')
  }
  const {method,params={}}=message
  if(!Object.hasOwn(message,'id')){
   if(method==='notifications/initialized'&&phase===1&&object(params))phase=2
   return
  }
  if(!(Number.isSafeInteger(message.id)||typeof message.id==='string'&&message.id.length<=160))return err(-32600,'Invalid Request')
  id=message.id
  if(!object(params))return invalid()
  if(method==='ping')return ok({})
  if(method==='initialize'){
   if(phase!==0||typeof params.protocolVersion!=='string'||!object(params.capabilities)||!object(params.clientInfo)||typeof params.clientInfo.name!=='string'||typeof params.clientInfo.version!=='string')return invalid()
   phase=1;activeVersion=specs.includes(params.protocolVersion)?params.protocolVersion:specs[0]
   return ok({protocolVersion:activeVersion,capabilities:{tools:{listChanged:false}},serverInfo:{name:'wtn-atto-rewards',version:'1.0.0-rc.1'}})
  }
  if(phase!==2)return err(-32002,'Initialize first')
  if(method==='tools/list')return params.cursor===undefined?ok({tools:[tool]}):invalid()
  if(method!=='tools/call')return err(-32601,'Method not found')
  if(params.name!==tool.name)return invalid()
  const args=params.arguments===undefined?{}:params.arguments
  const out=await resolve(args)
  const result={content:[{type:'text',text:JSON.stringify(out)}],isError:out.decision==='hold'&&!out.sample}
  if(specs.indexOf(activeVersion)!==2)result.structuredContent=out
  return ok(result)
 }
}
async function stdio(){
 const dispatch=session(),max=16384,utf8=new TextDecoder('utf8',{fatal:true})
 let parts=[],size=0,over=false
 async function end(){
  let v
  try{if(over)throw Error('limit');v=await dispatch(JSON.parse(utf8.decode(Buffer.concat(parts))))}
  catch{v={jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}}}
  parts=[];size=0;over=false
  if(v)await new Promise((ok,no)=>process.stdout.write(JSON.stringify(v)+'\n',e=>e?no(e):ok()))
 }
 for await(const c of process.stdin){
  let pos=0
  while(pos<c.length){
   const i=c.indexOf(10,pos),stop=i===-1?c.length:i
   size+=stop-pos
   if(size>max)over=true
   if(!over)parts.push(c.subarray(pos,stop))
   if(i===-1)break
   await end()
   pos=i+1
  }
 }
 if(size)await end()
}
if(import.meta.main)await stdio()
