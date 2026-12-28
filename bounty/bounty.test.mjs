import assert from 'node:assert/strict'
import {resolve,tool,session} from './server/bounty.mjs'
const a=assert,first=resolve(),tx=first.input.events[0][4]
a.equal(tool.name,'wtn_bounty')
a.equal(first.case,'paid')
a.equal(first.transfer_log,16)
a.equal(first.market_log,17)
a.equal(first.source,'historical')
a.equal(first.optional,undefined)
a.equal(resolve({terms:true}).optional.fee_usdc,'5')
a.equal(resolve({terms:true}).optional.nonbinding,true)
let runs=0
for(const [i,[decision,detail,transfers]] of [['all_exact','250000',1],['all_exact','250000',1],['all_exact','250000',1],['review','500000',2],['hold','movement_conflict',null],['hold','attempt_binding',null]].entries()){
 const r=resolve({sample:i+1})
 a.equal(r.source,i?'simulation':'historical')
 if(i===3)a(r.warning)
 for(const x of [r,resolve(r.input),resolve({...r.input,events:r.input.events.slice().reverse()})]){
  a.equal(x.decision,decision)
  a.equal(x.reason??x.totals[0].observed_micro,detail)
  a.equal(x.totals?.[0].transfers??null,transfers)
  for(const k of ['network','pay','post','order','wallet','sign','chain_checked','persisted','telemetry'])a.equal(x[k],false)
  a.equal(x.cost,0)
  runs++
 }
}
const d=[8453,'TSK-EXAMPLE1',1,'250000'],dues=[d],f=[0,1,2,'250000',tx,16],p=[0,2,0,'250000',null,null],failed=[0,2,1,'250000',null,null]
for(const [i,events]of [[],[p],[failed],[[0,1,2,'8',tx,1]],[f],[f,p]].entries()){
 const r=resolve({dues,events})
 a.equal(r.result[0][0],i)
 a.equal(r.input,undefined)
 a.equal(JSON.stringify(r).includes(tx),false)
 runs++
}
const two=resolve({dues:[d,[4217,...d.slice(1)]],events:[f,[1,9,...f.slice(2)]]})
a.equal(two.decision,'all_exact');a.deepEqual(two.totals.map(x=>x.token),['OUSD','USDC'])
const full={dues:Array.from({length:100},(_,i)=>[8453,d[1],i+1,'250000']),events:Array.from({length:256},(_,i)=>[i%100,i,2,'250000',tx,i%100])}
a.equal(resolve(full).totals[0].transfers,100)
a.equal(resolve(full).decision,'all_exact')
a.equal(resolve({dues:[[...d.slice(0,3),'9999999999999999999999999']],events:[]}).totals[0].expected_micro,'9999999999999999999999999')
const bad=[null,[],{terms:1},{sample:7},{sample:0},{sample:null},{sample:2,...first.input},{dues},{events:[]},{...full,events:[...full.events,p]},{...full,dues:[...full.dues,d]},{dues:[d,d],events:[]},{dues:[],events:[]},{dues,events:[[0,1,2,'250000',null,null]]},{dues,events:[[0,2,0,'250000',tx,16]]},{dues,events:[[0,2,2,'250000','0x'+'0'.repeat(64),16]]},{dues,events:[f,[0,1,1,'250000',null,null]]},{dues,events:[f,[0,2,2,'1',tx,16]]},{dues,events:[p,[0,2,0,'1',null,null]]},{note:'hidden-sample'},...[0,'','0','00','1.1',1,'-1','1'.repeat(26)].map(v=>({dues:[[...d.slice(0,3),v]],events:[]}))]
for(const input of bad){const r=resolve(input);a.equal(r.decision,'hold');a(!r.totals&&!r.optional&&!r.sample)}
let checks=0
for(let i=1;i<=512;i++){
 const rows={dues:[[...d.slice(0,3),String(3*i)]],events:[[0,1,2,String(i),tx,3],[0,2,2,String(i),tx,4],[0,3,2,String(i),tx,5]]}
 const x=resolve(rows)
 a.equal(x.decision,'all_exact');a.equal(x.totals[0].transfers,3)
 const replay=[...rows.events,...rows.events.slice().reverse(),[0,7,2,String(i),tx,3],[0,7,0,String(i),null,null]]
 a.deepEqual(resolve({...rows,events:replay}),x)
 a.deepEqual(resolve({...rows,events:replay.reverse()}),x)
 checks+=2
}
for(const protocolVersion of ['2025-11-25','2025-06-18','2025-03-26']){
 const call=session(),send=(method,params={})=>call({jsonrpc:'2.0',id:1,method,params})
 a.equal(send('tools/list').error.code,-32002)
 a.equal(send('initialize',{protocolVersion,clientInfo:{name:'test',version:'1'},capabilities:{}}).result.protocolVersion,protocolVersion)
 call({jsonrpc:'2.0',method:'notifications/initialized'})
 a.deepEqual(send('tools/list').result.tools,[tool])
 a.equal(send('tools/call',{name:'other'}).error.code,-32602)
 const r=send('tools/call',{name:tool.name,arguments:full}).result
 a.equal(!!r.structuredContent,protocolVersion!=='2025-03-26')
 a.deepEqual(JSON.parse(r.content[0].text),resolve(full))
}
console.log(JSON.stringify({passed:true,sample:6,sample_and_status_runs:runs,negative:bad.length,permutation_checks:checks,chains:2,protocols:3,limits:[100,256]}))
