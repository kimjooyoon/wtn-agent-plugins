import {request} from 'node:https'
import {Readable} from 'node:stream'
import {budget} from '../plugins/wtn-entry/entry.mjs'
const rules={origin:'https://api.github.com',public_only:true,method:'GET',wallet:false,credentials:false,telemetry:false,start:false,sign:false,order:false,pay:false,available_budget:null}
const guideNames=['.github/CONTRIBUTING.md','CONTRIBUTING.md']
const notes=['One public repository per call. Up to 10 open GitHub issues. No comments or work payloads are evaluated.', 'A single supported price token in a proposal title is a quote only. Contributor is a heuristic based on proposal title and GitHub association. Currency symbols are not converted.', 'Only narrow standalone English nonpayment statements in the first available contribution guide are recognized. No match leaves policy unknown. Other policies and external sponsors may exist.', 'No payer lookup. Null means not supplied or not checked. Absence is not evidence against an outside sponsor. Inspect the pinned policy in context before acting.']
const descriptor={...rules,id:'wtn.github.quote.1',run:['node','adapters/github.mjs','read','PUBLIC_ISSUE_URL'],max_requests:14,notes}
const need=ok=>{if(!ok)throw Error('review')}
function parseIssue(issue){
 budget({tasks:[{issue,quoted_by:'unknown',quoted_amount:null}]})
 const [repo,n]=issue.slice('https://github.com/'.length).split('/issues/')
 return {repo,n}
}
export function quote(title,role){
 need(typeof title==='string'&&title.length<=512)
 const hits=title.match(/(?:US\$|\$|\u00a5|USD|CNY|JPY|USDC|EUR|GBP|INR) ?[0-9][0-9,.]*/g)||[]
 const quoted_by=/\bproposal\b/i.test(title)&&['NONE','CONTRIBUTOR','FIRST_TIMER','FIRST_TIME_CONTRIBUTOR'].includes(role)?'contributor':'unknown'
 let quoted_amount=null
 if(hits.length===1){
  const t=hits[0],i=title.indexOf(t),s=title.slice(i+t.length)
  if(!/[A-Za-z0-9_]$/.test(title.slice(0,i))&&!/^[A-Za-z0-9_/%]/.test(s)&&!/^\s*(?:[-\u2013\u2014~+]|to\b|or\b|\/)/i.test(s)&&!/^(?:.*\b(?:from|to|up to|between)\s*|.*[0-9]\s*[-\u2013\u2014~+]\s*)$/i.test(title.slice(0,i))&&/^(?:US\$|\$|\u00a5|USD|CNY|JPY|USDC|EUR|GBP|INR) ?(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,6})?$/.test(t))quoted_amount=t
 }
 return {quoted_by,quoted_amount}
}
export function policy(body){
 let fenced=false
 for(const [i,l] of body.split(/\r?\n/).entries()){
  if(/^ {0,3}(?:~{3,}|\x60{3,})/.test(l)){fenced=!fenced;continue}
  if(!fenced&&/^We do not pay for contributions(?: and have no bounty program)?\.(?: Please do not open paid proposals\.)?\s*$/i.test(l))return i+1
 }
 return null
}
function publicGet(input){
 const u=new URL(input)
 if(!(u.origin===rules.origin&&u.pathname.startsWith("/repos/"))||u.username||u.password||u.hash||u.href!==input)throw Error('source')
 const policy={servername:u.hostname,agent:false,rejectUnauthorized:true,minVersion:'TLSv1.3',maxVersion:'TLSv1.3',ecdhCurve:'X25519MLKEM768'}
 return new Promise((resolve,reject)=>{
  let peer
  const req=request(u,{...policy,method:'GET',headers:{accept:'application/vnd.github+json','user-agent':'WTN-Entry/1.2'},signal:AbortSignal.timeout(12000)},res=>{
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
async function load(route,optional=false){
 const r=await publicGet(rules.origin+route)
 if(!r.ok){await r.body?.cancel();if(optional&&r.status===404)return null;throw Error('review')}
 need(/^application\/json\b/i.test(r.headers.get('content-type')||''))
 const time=Date.parse(r.headers.get('date')),age=r.headers.get('age')??'0'
 need(Number.isFinite(time)&&Math.abs(Date.now()-time)<300000&&/^[0-9]+$/.test(age)&&Number(age)<=300)
 let n=0;const parts=[]
 for await(const b of r.body){n+=b.length;need(n<=1048576);parts.push(b)}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts)))
}
export async function read(issues,get=load){
 need(Array.isArray(issues)&&issues.length>=1&&issues.length<=10)
 const rows=issues.map(parseIssue),repo=rows[0].repo
 need(new Set(issues).size===issues.length&&rows.every(r=>r.repo===repo))
 const prefix='/repos/'+repo,root=await get(prefix)
 need(!root.archived&&!root.disabled&&root.private===false&&root.visibility==='public'&&root.full_name===repo&&/^[a-zA-Z0-9_-]{1,80}$/.test(root.default_branch))
 const head=(await get(prefix+'/commits/'+root.default_branch)).sha
 need(typeof head==='string'&&/^[a-f0-9]{40}$/.test(head))
 const base='https://github.com/'+repo
 let unpaid_policy_url=null,guide=null
 for(const path of guideNames){
  const file=await get(prefix+'/contents/'+path+'?ref='+head,true)
  if(!file)continue
  need(file.type==='file'&&file.path===path&&file.encoding==='base64'&&typeof file.content==='string'&&file.size>=0&&file.size<=500000)
  const bytes=Buffer.from(file.content,'base64')
  need(bytes.length===file.size)
  const line=policy(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
  guide=base+'/blob/'+head+'/'+path
  if(line)unpaid_policy_url=guide+'#L'+line
  break
 }
 const observed=[],tasks=[]
 for(const [i,{n}] of rows.entries()){
  const x=await get(prefix+'/issues/'+n)
  need(x.html_url===issues[i]&&!Object.hasOwn(x,'pull_request')&&x.state==='open'&&String(x.number)===n&&Array.isArray(x.assignees)&&Number.isSafeInteger(x.comments)&&x.comments>=0)
  for(const stamp of [x.created_at,x.updated_at])need(typeof stamp==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(stamp)&&Number.isFinite(Date.parse(stamp)))
  const q=quote(x.title,x.author_association)
  tasks.push({issue:issues[i],...q,payer_commitment_url:null,unpaid_policy_url})
  observed.push({index:i,comments:x.comments,assignees:x.assignees.length,created:x.created_at,updated:x.updated_at})
 }
 const result=budget({tasks})
 return {...rules,v:1,at:new Date().toISOString(),network:true,guide,policy:unpaid_policy_url?'unpaid_line':'unknown',payer_lookup:'not_performed',observed,tasks,results:result.results,notes}
}
if(import.meta.main){
 const [mode,...xs]=process.argv.slice(2)
 try{
  need((mode==='read'&&xs.length>0)||(mode==='graph'&&!xs.length))
  const data=mode==='graph'?descriptor:await read(xs)
  console.log(JSON.stringify(data))
 }catch{console.log(JSON.stringify({...rules,decision:'hold',reason:'input_or_public_source',results:null}));process.exitCode=2}
}
