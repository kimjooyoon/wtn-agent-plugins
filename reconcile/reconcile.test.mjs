import a from 'node:assert/strict'
import {tool,resolve,session} from './server/reconcile.mjs'
const input=(r,o)=>({reference:r,observed:o,window:[5,5],totals:[r.length,o.length],frozen:true})
const one=[4,1],two=[5,2],r=[one,two],swap=[[4,2],[5,1]],m=input(r,r)
const cases=[
 ['equal_reordered',input(r,[two,one]),'match'],
 ['missing_key',input(r,[one]),'review'],
 ['unexpected_key',input([one],r),'review'],
 ['duplicate_key',input([two,two],[two,two]),'review'],
 ['same_counts_swapped_edges',input(r,swap),'review'],
 ['absent_reference',input([],r),'hold'],
 ['different_windows',{...m,window:[5,6]},'hold']
]
for(const [,x,want] of cases)a.equal(resolve(x).decision,want)
const bad=[null,[],0,1,{frozen:true},{...m,frozen:false},{...m,totals:[3,3]},{...m,totals:[1,2]},{...m,window:[0,0]},{...m,window:[1,1,1]},{...m,field:1},{...m,terms:1},{...m,observed:null},...[-1,0,1.1,null,{},'7',2147483648,Infinity].map(x=>input(r,[[4,x]])),input(r,[[]]),input(r,Array(2049).fill(one))]
for(const x of bad)a.equal(resolve(x).decision,'hold')
a.equal(resolve({terms:true}).optional.total,'250')
a(!('optional' in resolve()))
const demo=resolve()
a(demo.sample&&demo.same_endpoint_counts&&demo.decision==='review'&&demo.missing.count===2&&demo.extra.count===2)
const domain=[[1,1],[1,2],[2,1],[2,2]],lists=[[]]
for(let i=0;i<3;i++)for(const x of lists.filter(x=>x.length===i))for(const p of domain)lists.push([...x,p])
let checked=0
const code=x=>x.map(([a,b])=>a*10+b)
const delta=(x,y)=>x.flatMap((k,i)=>x.indexOf(k)===i&&!y.includes(k)?[i+1]:[])
const repeats=x=>x.filter((n,i)=>x.indexOf(n)!==i).length
const counts=(x,i)=>x.map(z=>z[i]).sort().join(',')
for(const x of lists.slice(1))for(const y of lists){
 const out=resolve(input(x,y)),left=code(x),right=code(y)
 const miss=delta(left,right),extra=delta(right,left)
 a.deepEqual(out.missing,{count:miss.length,positions:miss})
 a.deepEqual(out.extra,{count:extra.length,positions:extra})
 a.equal(out.reference.duplicates,repeats(left));a.equal(out.observed.duplicates,repeats(right))
 a.equal(out.same_endpoint_counts,[0,1].every(i=>counts(x,i)===counts(y,i)))
 a.equal(out.decision,miss.length+extra.length+repeats(left)+repeats(right)?'review':'match')
 a(!out.network&&!out.order&&!out.pay&&!out.award&&!out.verified_source&&!out.sample)
 checked++
}
a.equal(checked,7140)
const max=Array.from({length:2048},(_,i)=>[2147483647,i+1])
a.equal(resolve(input(max,max)).decision,'match')
const big=resolve(input(max,[]))
a.equal(big.missing.count,max.length);a.deepEqual(big.missing.positions,[1,2,3,4,5,6,7,8])
a.deepEqual(resolve(input(r,[one,two,two])).observed.first_repeat,[2,3])
a(!JSON.stringify(big).includes('2147483647'))
const versions=['2025-11-25','2025-06-18','2025-03-26']
for(const protocolVersion of versions){
 const rpc=session()
 const send=(id,method,params={})=>rpc({jsonrpc:'2.0',id,method,params})
 a((await send(1,'tools/list')).error)
 a.equal((await send(2,'initialize',{protocolVersion,capabilities:{},clientInfo:{name:'test',version:'1'}})).result.protocolVersion,protocolVersion)
 await rpc({jsonrpc:'2.0',method:'notifications/initialized'})
 a.deepEqual((await send(3,'tools/list')).result.tools,[tool])
 const ans=await send(4,'tools/call',{name:tool.name,arguments:m})
 a.equal(JSON.parse(ans.result.content[0].text).decision,'match')
 a.equal('structuredContent' in ans.result,protocolVersion!==versions[2])
 a((await send(5,'tools/call',{name:'unknown'})).error)
}
console.log(JSON.stringify({passed:true,contract:cases.map(([k,,v])=>[k,v]),checked,invalid:bad.length,versions,max_per_side:2048}))
