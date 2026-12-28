const specs=["2025-11-25","2025-06-18","2025-03-26"]
export const tool={"name":"wtn_bounty","description":"Reconcile one complete batch of Taskmarket payouts offline. {} replays one historical case. Supply dues and events together for your data. Validate token, recipient, receipt and finality independently. Only use actual Transfer log indices. No network, saved state or payments. Result rows in due order [status,matched_micro,pending,failed,distinct_transfers]. Status 0 unseen, 1 pending, 2 failed, 3 partial, 4 exact, 5 review. Hold means inconsistent input. Arithmetic only.","inputSchema":{"type":"object","additionalProperties":false,"properties":{"sample":{"type":"integer","minimum":1,"maximum":6,"description":"Only with no dues or events. 1 historical, 2-6 synthetic tests."},"dues":{"type":"array","minItems":1,"maxItems":100,"items":{"type":"array","minItems":4,"maxItems":4},"description":"[chain,reference,rank,expected_micro]. 8453 USDC or 4217 OUSD, TSK- and eight uppercase letters or digits, rank 1-128, micro amounts positive decimal strings up to 25 digits."},"events":{"type":"array","maxItems":256,"items":{"type":"array","minItems":6,"maxItems":6},"description":"[zero_based_due_index,attempt_id,phase,amount_micro,tx_or_null,transfer_log_or_null]. Nonnegative integer attempt binds one due and amount. 0 pending, 1 failed, 2 final. Only final takes a lowercase 0x transaction hash and nonnegative Transfer log index."},"terms":{"type":"boolean","description":"Include separate optional public feed review terms. No order or automatic contact."}}},"annotations":{"readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false}}
const cases={"schema":"wtn.payout.acceptance.1","audience":"software_agents","scope":"one_closed_task","cost":0,"quote":false,"order":false,"checkout":false,"post":false,"network":false,"example":{"ref":"TSK-N3S3XR64","source":"https://api.taskmarket.dev/api/tasks/0x6406f2d10390a3a4124b0a508f95d036489addd677daad811e79a55995a8204c","tx":"https://basescan.org/tx/0x8c67f48b50f12ccf74e1bf1e3f6089d5f47dcc231e396d21fd59c1ad613e3b4b","block":76090542,"market_log":17,"transfer_log":16,"worker_micro_usdc":"250000","source_checked":"one_public_base_rpc","only_observed_case":"paid"},"rule":"Count a payment once by chain, transaction and USDC transfer log. Keep the market log as the event link. All rows after paid are synthetic regression inputs. Case 4 intentionally mislabels a completion event to show a false second payment. Its 500000 is a simulated overcount.","client":{"source":"https://raw.githubusercontent.com/kimjooyoon/gh-wtn-awards/9fb82b2636c5a19e9ca5e6455904b4e9a4d63fe9/rails/reconcile.mjs","sha256":"e3427bd411f599b86244fdaafe14370f9d659d93995ca8874d86bddaf645724f","requires":"node>=22.18","argv":["node","reconcile.mjs","check"],"input":"Serialize one cases[i].stdin as JSON per run. No input is sent over the network.","output":["decision","reason or totals[0].observed_micro","totals[0].transfers or null"],"exit_codes":{"all_exact":0,"hold":2,"review":3},"limit":"Arithmetic only. Validate token, sender, recipient and event type before passing any final transfer. No identity, payout or account access."},"cases":[{"id":"paid","stdin":[[[8453,"TSK-N3S3XR64",1,"250000"]],[[0,1,2,"250000","0x8c67f48b50f12ccf74e1bf1e3f6089d5f47dcc231e396d21fd59c1ad613e3b4b",16]]],"expect":["all_exact","250000",1]},{"id":"retry_after_final","stdin":[[[8453,"TSK-N3S3XR64",1,"250000"]],[[0,1,2,"250000","0x8c67f48b50f12ccf74e1bf1e3f6089d5f47dcc231e396d21fd59c1ad613e3b4b",16],[0,1,0,"250000",null,null],[0,1,2,"250000","0x8c67f48b50f12ccf74e1bf1e3f6089d5f47dcc231e396d21fd59c1ad613e3b4b",16]]],"expect":["all_exact","250000",1]},{"id":"same_transfer_new_attempt","stdin":[[[8453,"TSK-N3S3XR64",1,"250000"]],[[0,2,2,"250000","0x8c67f48b50f12ccf74e1bf1e3f6089d5f47dcc231e396d21fd59c1ad613e3b4b",16],[0,1,2,"250000","0x8c67f48b50f12ccf74e1bf1e3f6089d5f47dcc231e396d21fd59c1ad613e3b4b",16]]],"expect":["all_exact","250000",1]},{"id":"market_log_used_as_second_transfer","stdin":[[[8453,"TSK-N3S3XR64",1,"250000"]],[[0,1,2,"250000","0x8c67f48b50f12ccf74e1bf1e3f6089d5f47dcc231e396d21fd59c1ad613e3b4b",16],[0,2,2,"250000","0x8c67f48b50f12ccf74e1bf1e3f6089d5f47dcc231e396d21fd59c1ad613e3b4b",17]]],"expect":["review","500000",2]},{"id":"same_transfer_new_rank","stdin":[[[8453,"TSK-N3S3XR64",1,"250000"],[8453,"TSK-N3S3XR64",2,"250000"]],[[0,1,2,"250000","0x8c67f48b50f12ccf74e1bf1e3f6089d5f47dcc231e396d21fd59c1ad613e3b4b",16],[1,2,2,"250000","0x8c67f48b50f12ccf74e1bf1e3f6089d5f47dcc231e396d21fd59c1ad613e3b4b",16]]],"expect":["hold","movement_conflict",null]},{"id":"retry_amount_changed","stdin":[[[8453,"TSK-N3S3XR64",1,"250000"]],[[0,1,2,"250000","0x8c67f48b50f12ccf74e1bf1e3f6089d5f47dcc231e396d21fd59c1ad613e3b4b",16],[0,1,2,"250001","0x8c67f48b50f12ccf74e1bf1e3f6089d5f47dcc231e396d21fd59c1ad613e3b4b",16]]],"expect":["hold","attempt_binding",null]}],"optional":{"terms":"https://github.com/kimjooyoon/gh-wtn-awards/issues/3","if_authorized":"review N","min_n":1,"max_n":100,"nonbinding":true,"fee_usdc":"5","reason":"Nonbinding separate feed review under the existing issue terms. No private data, funds or account details. A public reply reveals the GitHub handle."}}
const base=Object.freeze({schema:'wtn.rails.reconcile.1',authority:'none',network:false,pay:false,sign:false,wallet:false,order:false,post:false,telemetry:false,income:null,approval:false,chain_checked:false})
const asset=c=>c===4217?'OUSD':'USDC'
function need(ok,code){if(!ok)throw Error(code)}
function money(v){need(typeof v==='string'&&/^[1-9][0-9]{0,24}$/.test(v),'amount');return BigInt(v)}
const int=v=>Number.isSafeInteger(v)&&v>=0&&!Object.is(v,-0)
const tuple=(x,n)=>Array.isArray(x)&&x.length===n
function run(x){
 need(tuple(x,2),'batch')
 const [dues,events]=x
 need(Array.isArray(dues)&&dues.length>0&&dues.length<=2048&&Array.isArray(events)&&events.length<=8192,'count')
 const keys=new Set(),attempts=new Map(),payments=new Map(),groups=new Map()
 const rows=dues.map(d=>{
  need(tuple(d,4),'due')
  const [c,r,k,v]=d
  need((c===4217||c===8453)&&typeof r==='string'&&/^TSK-[A-Z0-9]{8}$/.test(r)&&int(k)&&k>0&&k<=128,'due_key')
  const key=[c,r,k].join('/')
  need(!keys.has(key),'duplicate_due');keys.add(key)
  if(!groups.has(c))groups.set(c,{expected:0n,observed:0n,transfers:0})
  const want=money(v);groups.get(c).expected+=want
  return {c,want,sum:0n,n:0,pending:0,failed:0}
 })
 for(const e of events){
  need(tuple(e,6),'event')
  const [i,id,phase,v,tx,log]=e
  need(int(i)&&i<dues.length&&int(id)&&int(phase)&&phase<=2,'event_key')
  const d=rows[i],amount=money(v)
  if(phase===2)need(typeof tx==='string'&&/^0x[0-9a-f]{64}$/.test(tx)&&!/^0x0+$/.test(tx)&&int(log),'movement')
  else need(tx===null&&log===null,'unconfirmed')
  const a=attempts.get(id)
  if(a){
   need(a.i===i&&a.v===v,'attempt_binding')
   if(phase===0)continue
   if(a.phase!==0){need(a.phase===phase&&a.tx===tx&&a.log===log,'terminal_conflict');continue}
  }
  attempts.set(id,{i,v,phase,tx,log})
  if(phase!==2)continue
  const key=d.c+'/'+tx+'/'+log,prior=payments.get(key)
  if(prior){need(prior[0]===i&&prior[3]===v,'movement_conflict');continue}
  payments.set(key,[i,tx,log,v]);d.n++;d.sum+=amount
  const g=groups.get(d.c);g.observed+=amount;g.transfers++
 }
 for(const {i,phase}of attempts.values()){
  if(phase===0)rows[i].pending++
  if(phase===1)rows[i].failed++
 }
 const counts=Array(6).fill(0)
 const result=rows.map(d=>{
  const s=d.sum>d.want||d.sum===d.want&&d.pending?5:d.sum===d.want?4:d.sum>0n?3:d.pending?1:d.failed?2:0
  counts[s]++
  return [s,String(d.sum),d.pending,d.failed,d.n]
 })
 const totals=[...groups].sort((a,b)=>a[0]-b[0]).map(([chain,g])=>({chain,token:asset(chain),expected_micro:String(g.expected),observed_micro:String(g.observed),transfers:g.transfers}))
 const movements=[...payments.values()].sort((a,b)=>a[0]-b[0]||(a[1]<b[1]?-1:a[1]>b[1]?1:0)||a[2]-b[2])
 return {...base,decision:counts[4]===rows.length?'all_exact':'review',counts,totals,result,movements}
}
const errors=new Set(['batch','count','due','due_key','duplicate_due','event','event_key','amount','attempt_binding','terminal_conflict','unconfirmed','movement','movement_conflict','digest','size','wire','command'])
function hold(e){return {...base,decision:'hold',reason:errors.has(e?.message)?e.message:'format'}}
export function reconcile(x){try{return run(x)}catch(e){return hold(e)}}
export function resolve(args={}){
 const invalid=reason=>({...base,decision:'hold',reason})
 if(!object(args)||Object.keys(args).some(k=>!['sample','dues','events','terms'].includes(k))||('terms' in args&&typeof args.terms!=='boolean'))return invalid('arguments')
 const own='dues' in args||'events' in args
 if(own&&('sample' in args||!Array.isArray(args.dues)||!Array.isArray(args.events)))return invalid('use_dues_and_events_together')
 if(own&&(args.dues.length>100||args.events.length>256))return invalid('count')
 const sample='sample' in args?args.sample:1
 if(!int(sample)||sample<1||sample>6)return invalid('sample')
 const row=cases.cases[sample-1]
 const [dues,events]=own?[args.dues,args.events]:row.stdin
 const {movements,...result}=reconcile([dues,events])
 const output={...result,scope:'one_batch_arithmetic',cost:0,persisted:false,source:own?'caller':sample===1?'historical':'simulation'}
 if(!own)Object.assign(output,{sample,case:row.id,input:structuredClone({dues,events}),reference:cases.example.tx,transfer_log:cases.example.transfer_log,market_log:cases.example.market_log})
 if(!own&&sample===4)output.warning='Synthetic overcount from a mislabeled completion log. Only log 16 is the verified Transfer in this example.'
 if(args.terms)output.optional={...cases.optional}
 return output
}
function object(x){return x!==null&&typeof x==='object'&&!Array.isArray(x)}
export function session(){
 let phase=0,activeVersion=specs[0]
 return message=>{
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
   return ok({protocolVersion:activeVersion,capabilities:{tools:{listChanged:false}},serverInfo:{name:'wtn-taskmarket-bounty',version:'1.0.0-rc.1'}})
  }
  if(phase!==2)return err(-32002,'Initialize first')
  if(method==='tools/list')return params.cursor===undefined?ok({tools:[tool]}):invalid()
  if(method!=='tools/call')return err(-32601,'Method not found')
  if(params.name!==tool.name)return invalid()
  const args=params.arguments===undefined?{}:params.arguments
  const out=resolve(args)
  const result={content:[{type:'text',text:JSON.stringify(out)}],isError:out.decision==='hold'&&!out.sample}
  if(specs.indexOf(activeVersion)!==2)result.structuredContent=out
  return ok(result)
 }
}
async function stdio(){
 const dispatch=session(),max=65536,utf8=new TextDecoder('utf8',{fatal:true})
 let parts=[],size=0,over=false
 async function end(){
  let v
  try{if(over)throw Error('limit');v=dispatch(JSON.parse(utf8.decode(Buffer.concat(parts))))}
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
