const base = {v:1,id:'wtn.edges',authority:'none',pay:false,award:false,network:false,verified_snapshot:false}
const test = (ok,why='shape') => { if (!ok) throw Error(why) }
const nat = x => Number.isSafeInteger(x) && x >= 0
const key = x => typeof x === 'string' && x.length > 0 && x.length <= 256
function distinct(a,b,store,seq,q) {
  const k = JSON.stringify([a,b])
  q.rows++
  if (store.has(k)) {
    q.repeats++
    q.first_repeat ??= [store.get(k),seq]
    return false
  }
  store.set(k,seq)
  q.distinct++
  return true
}
const tally = () => ({rows:0,distinct:0,repeats:0,first_repeat:null})
const diff = () => ({count:0,first_lines:[]})
function flag(result,n) {
  result.count++
  if (result.first_lines.length < 8) result.first_lines.push(n)
}
export function pairs() {
  const expected=new Map(), published=new Map(), src=tally(), dst=tally()
  let n=0,header=false,done=false
  function row(x) {
    test(!done && ++n<=1000000 && Array.isArray(x))
    if(n===1){
      test(x.length===3 && x[0]==='pair_set' && x[1]===true && x[2]===true,'reference')
      header=true
      return
    }
    test(x.length===3 && (x[0]===0||x[0]===1) && key(x[1]) && key(x[2]))
    distinct(x[1],x[2],x[0]?published:expected,n,x[0]?dst:src)
  }
  function close() {
    test(header && !done && src.rows>0,'reference')
    done=true
    const missing=diff(), extra=diff()
    for(const [k,i] of expected)if(!published.has(k))flag(missing,i)
    for(const [k,i] of published)if(!expected.has(k))flag(extra,i)
    const match=!src.repeats&&!dst.repeats&&!missing.count&&!extra.count
    return {...base,mode:'pairs',source:src,observed:dst,missing,extra,equal_as_supplied:match,
      next:match?'no_difference_seen':'review'}
  }
  return {row,close}
}
const count={type:'integer',minimum:0,maximum:2048}
const alias={type:'integer',minimum:1,maximum:2147483647}
const pair=items=>({type:'array',minItems:2,maxItems:2,items})
const rows={type:'array',maxItems:2048,items:pair(alias)}
const args={
 reference:{...rows,description:'Frozen reference pairs [item,recipient] using opaque integer aliases. Same codebook on both sides.'},
 observed:{...rows,description:'Candidate pairs using the same aliases. Order can change.'},
 totals:{...pair(count),description:'Independently supplied row counts [reference,observed] before copying. A partial load must hold.'},
 window:{...pair(alias),description:'[Reference snapshot scope, candidate snapshot scope]. Must agree.'},
 frozen:{type:'boolean',description:'True only if both exports are complete and fixed and the reference is independent.'},
 terms:{type:'boolean',description:'Include the optional adapter quote. No contact or order.'}
}
export const tool={name:'wtn_reconcile',description:'Compare unique assignment pairs offline. Catch swaps hidden by equal counts. {} runs a synthetic swap. Otherwise pass reference, observed, totals, window and frozen. Use local aliases only. No amounts, addresses or private data. The host may log inputs. Positions are 1-based. A match covers only supplied pairs.',annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},inputSchema:{type:'object',properties:args,additionalProperties:false}}
const authority={v:1,cost:0,network:false,verified_source:false,pay:false,award:false,order:false}
const offer={url:'https://github.com/kimjooyoon/wtn-agent-plugins/issues/5',unit:'USDC',total:'250',nonbinding:true,scope:'One offline adapter for one relation. Only invented JSONL after separate agreement. Up to 10000 rows per side. Skip if free pairs fit. Never post records. With permission only, scope requests options publicly and reveals your account.'}
const example={reference:[[1,1],[2,2]],observed:[[1,2],[2,1]],totals:[2,2],window:[1,1],frozen:true}
const valid=x=>Number.isSafeInteger(x)&&x>=1&&x<=2147483647
const two=(x,fn)=>Array.isArray(x)&&x.length===2&&fn(x[0])&&fn(x[1])
export function resolve(input={}){
 const invalid=reason=>({...authority,decision:'hold',reason,sample:false})
 if(!object(input)||Object.keys(input).some(k=>!Object.hasOwn(args,k))||('terms' in input&&typeof input.terms!=='boolean'))return invalid('shape')
 const sample=Object.keys(input).every(k=>k==='terms')
 const {reference:r,observed:o,totals,window,frozen}=sample?example:input
 if(!Array.isArray(r)||!r.length)return invalid('reference')
 if(!Array.isArray(o)||!two(window,valid)||!two(totals,nat))return invalid('shape')
 if(frozen!==true)return invalid('unfrozen')
 if(window[0]!==window[1])return invalid('window')
 if(r.length>2048||o.length>2048)return invalid('limit')
 if(totals[0]!==r.length||totals[1]!==o.length)return invalid('incomplete')
 const state=pairs(),maps=[new Map(),new Map()]
 state.row(['pair_set',true,true])
 for(const [side,list] of [r,o].entries()){
  for(const item of list){
   if(!two(item,valid))return invalid('alias')
   state.row([side,String(item[0]),String(item[1])])
   for(const [i,key] of item.entries()){
    const m=maps[i],v=(m.get(key)??0)+(side?-1:1)
    if(v)m.set(key,v)
    else m.delete(key)
   }
  }
 }
 const result=state.close()
 const project=(x,offset)=>({rows:x.rows,duplicates:x.repeats,first_repeat:x.first_repeat?.map(i=>i-offset)??null})
 const changes=(x,offset)=>({count:x.count,positions:x.first_lines.map(i=>i-offset)})
 return {...authority,sample,decision:result.equal_as_supplied?'match':'review',same_endpoint_counts:maps.every(m=>m.size===0),
  reference:project(result.source,1),observed:project(result.observed,1+r.length),
  missing:changes(result.missing,1),extra:changes(result.extra,1+r.length),...(input.terms?{optional:offer}:{})}
}
const decode=(k,v,ctx)=>typeof v==='number'&&(!Number.isSafeInteger(v)||ctx.source!==String(v))?null:v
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
   return ok({protocolVersion:activeVersion,capabilities:{tools:{listChanged:false}},serverInfo:{name:'wtn-reconcile',version:'1.0.0-rc.1'}})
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
 const dispatch=session(),max=131072,utf8=new TextDecoder('utf8',{fatal:true})
 let parts=[],size=0,over=false
 async function end(){
  let v
  try{if(over)throw Error('limit');v=await dispatch(JSON.parse(utf8.decode(Buffer.concat(parts)),decode))}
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
