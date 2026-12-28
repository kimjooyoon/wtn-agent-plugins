import a from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {isMainThread,Worker,parentPort,workerData} from 'node:worker_threads'
import {mkdtempSync,rmdirSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

// Synthetic fixed fixtures only. No external inputs, notification, payout or real acceptance.
// Node 22.23.1, two worker threads, a temporary SQLite file, no third-party modules.
const sha=s=>createHash('sha256').update(s).digest('hex')
function controls(){
 const ref=[['A',2],['B',1],['C',3],['D',1]]
 function compare(source,note,unconfirmed=false){
  if(!source)return ['coverage_unknown']
  const seen=new Set(),issues=[]
  const ledger=new Map(source)
  for(const [k,version] of note){
   if(seen.has(k))issues.push('duplicate_'+k)
   if(!ledger.has(k))issues.push('unexpected_'+k)
   else if(ledger.get(k)!==version)issues.push('revision_'+k)
   seen.add(k)
  }
  for(const k of ledger.keys())if(!seen.has(k))issues.push('missing_'+k)
  if(unconfirmed)issues.push('outcome_unknown')
  return issues.length?issues.sort():['clean']
 }
 const handoffs=[compare(ref,ref),compare(ref,ref.map(([k,r])=>[k,k==='C'?2:r])),
  compare(ref,ref.filter(([k])=>k!=='B')),compare(ref,[ref[0],ref[0],ref[2],ref[3]]),
  compare(ref,ref,true),compare(null,ref)]
 a.deepEqual(handoffs,[['clean'],['revision_C'],['missing_B'],['duplicate_A','missing_B'],['outcome_unknown'],['coverage_unknown']])
 const results=new Map()
 const packet=(id,v,digest=sha('v'+v),peer='peer')=>({task:'t',rev:v,attempt:1,peer,id,digest})
 function receive(p){
  const body=JSON.stringify(p)
  if(results.has(p.id))return results.get(p.id)===body?'duplicate':'conflict'
  results.set(p.id,body)
  if(p.rev<2)return 'historical_only'
  if(p.task!=='t'||p.rev!==2||p.attempt!==1||p.peer!=='peer'||p.digest!==sha('v2'))return 'mismatch'
  return 'eligible_for_review'
 }
 const r1=packet('r1',1)
 const packets=[r1,r1,packet('r1',1,sha('other')),packet('ra',2,sha('v1')),packet('rb',2,sha('v2'),'other'),packet('r2',2)].map(receive)
 a.deepEqual(packets,['historical_only','duplicate','conflict','mismatch','mismatch','eligible_for_review'])
 return {handoffs,packets}
}
// A verified decision is append-only in this fixture. Its lookup binds the full review packet.
// Each change, including a revert or reassignment, allocates a new epoch. Never recycle it.
const schema=[
 'CREATE TABLE task(id INTEGER PRIMARY KEY, epoch INTEGER NOT NULL, rev INTEGER NOT NULL, active TEXT)',
 'CREATE TABLE verified(id INTEGER,epoch INTEGER,decision TEXT,rev INTEGER,attempt INTEGER,peer TEXT,result TEXT,digest TEXT,PRIMARY KEY(id,epoch,decision))',
 'CREATE TABLE accepted(id INTEGER,epoch INTEGER,decision TEXT,PRIMARY KEY(id,epoch))'
]
const accept=[
 'INSERT INTO accepted(id,epoch,decision)',
 'SELECT t.id,t.epoch,v.decision FROM task t JOIN verified v',
 'ON v.id=t.id AND v.epoch=t.epoch AND v.rev=t.rev AND v.decision=t.active',
 'WHERE t.id=? AND t.epoch=? AND v.decision=?',
 'ON CONFLICT(id,epoch) DO NOTHING'
].join(' ')
function open(file){
 const db=new DatabaseSync(file)
 db.exec('PRAGMA busy_timeout=5000')
 return db
}
function actor(){
 a(typeof workerData?.file==='string'&&/[/]wtn-check-[A-Za-z0-9]{6}[/]handoff[.]sqlite$/.test(workerData.file))
 const db=open(workerData.file)
 const queries={
  ack:db.prepare(accept),
  revise:db.prepare('UPDATE task SET epoch=epoch+1,rev=3,active=NULL WHERE id=? AND epoch=7'),
  replace:db.prepare("UPDATE task SET epoch=epoch+1,active='d3' WHERE id=? AND epoch=7"),
  // Deliberately wrong comparison arm. It attaches an old decision to whatever is current.
  revision_only:db.prepare("INSERT INTO accepted SELECT id,epoch,'d2' FROM task WHERE id=? AND rev=2"),
  task_only:db.prepare("INSERT INTO accepted SELECT id,epoch,'d2' FROM task WHERE id=?")
 }
 parentPort.on('message',({op,values,gate})=>{
  if(op==='close'){db.close();parentPort.close();return}
  a(Object.hasOwn(queries,op))
  if(gate){
   const state=new Int32Array(gate)
   if(Atomics.add(state,0,1)===0){
    const status=Atomics.wait(state,0,1,5000)
    a.notEqual(status,'timed-out')
   }else Atomics.notify(state,0)
  }
  parentPort.postMessage(queries[op].run(...values).changes)
 })
 parentPort.postMessage('ready')
}
function once(worker){
 return new Promise((resolve,reject)=>{
  const end=()=>{clearTimeout(timer);worker.off('message',got);worker.off('error',error);worker.off('exit',exit)}
  const got=data=>{end();resolve(data)}
  const error=e=>{end();reject(e)}
  const exit=code=>{end();reject(Error('early exit '+code))}
  const timer=setTimeout(()=>error(Error('timeout')),15000)
  worker.once('message',got);worker.once('error',error);worker.once('exit',exit)
 })
}
async function exercise(db,workers){
 const send=(w,op,values,gate)=>{const wait=once(workers[w]);workers[w].postMessage({op,values,gate});return wait}
 const start=db.prepare("INSERT INTO task VALUES(?,7,2,'d2')")
 const proof=db.prepare("INSERT INTO verified VALUES(?,7,?,2,1,'peer',?,?)")
 const current=db.prepare('SELECT t.rev,t.epoch,a.decision FROM task t LEFT JOIN accepted a ON a.id=t.id AND a.epoch=t.epoch WHERE t.id=?')
 const history=db.prepare('SELECT epoch,decision FROM accepted WHERE id=?')
 let seq=0
 const seed=()=>{
  const id=++seq
  start.run(id)
  proof.run(id,'d2','r2',sha('v2'))
  return id
 }
 const receipt=id=>[id,7,'d2']
 const changed=async (id,op='revise')=>a.equal(await send(0,op,[id]),1)
 let id=seed()
 await changed(id);a.equal(await send(1,'task_only',[id]),1)
 a.equal(current.get(id).decision,'d2')
 const bad=id
 id=seed();await changed(id);a.equal(await send(1,'ack',receipt(id)),0)
 a.equal(current.get(id).rev,3);a.equal(current.get(id).decision,null);a.equal(history.get(id),undefined)
 id=seed()
 a.equal(await send(1,'ack',receipt(id)),1)
 a.equal(await send(1,'ack',receipt(id)),0)
 await changed(id);a.equal(current.get(id).decision,null)
 a.deepEqual({...history.get(id)},{epoch:7,decision:'d2'})
 id=seed();proof.run(id,'old','x',sha('other'))
 a.equal(await send(1,'ack',[id,7,'old']),0)
 await changed(id,'replace')
 a.equal(current.get(id).rev,2)
 a.equal(await send(1,'ack',receipt(id)),0)
 id=seed();await changed(id)
 db.prepare("UPDATE task SET rev=2,epoch=epoch+1,active='d2' WHERE id=?").run(id)
 db.prepare("INSERT INTO verified SELECT id,9,decision,rev,attempt,peer,result,digest FROM verified WHERE id=? AND epoch=7").run(id)
 a.equal(await send(1,'ack',receipt(id)),0)
 a.equal(current.get(id).decision,null)
 a.equal(await send(1,'ack',[id,9,'d2']),1)
 a.equal(current.get(id).decision,'d2')
 // Advance to attempt 2 on the same revision with identical reviewer and artifact bytes.
 const second=db.prepare("INSERT INTO verified VALUES(?,8,'d3',2,2,'peer','r3',?)")
 const attempts=id=>db.prepare('SELECT epoch,rev,attempt,decision,digest FROM verified WHERE id=? ORDER BY epoch').all(id)
 const supersede=async id=>{
  await changed(id,'replace')
  a.equal(await send(1,'ack',receipt(id)),0)
  a.equal(await send(1,'ack',[id,8,'d3']),0)
  second.run(id,sha('v2'))
  const [one,two]=attempts(id)
  a.equal(one.rev,two.rev);a.equal(one.digest,two.digest)
  a(one.attempt===1&&two.attempt===2&&one.decision!==two.decision&&one.epoch!==two.epoch)
 }
 const unsafe=seed()
 await supersede(unsafe)
 a.equal(await send(1,'revision_only',[unsafe]),1)
 a.deepEqual({...current.get(unsafe)},{rev:2,epoch:8,decision:'d2'})
 const same_revision={rounds:32,revision_only_wrong:1,late_accepted:0,current_accepted:0,repeated_writes:0,old_results_readable:0}
 for(let k=0;k<same_revision.rounds;k++){
  id=seed()
  await supersede(id)
  // A previous decision with the new epoch is still the wrong decision.
  a.equal(await send(1,'ack',[id,8,'d2']),0)
  const now=[id,8,'d3'],gate=new SharedArrayBuffer(4)
  const [late,valid]=await Promise.all([send(k%2,'ack',receipt(id),gate),send(1-k%2,'ack',now,gate)])
  a.equal(late,0);a.equal(valid,1)
  same_revision.late_accepted+=late
  same_revision.current_accepted+=valid
  const repeats=new SharedArrayBuffer(4)
  const retry=await Promise.all([send(0,'ack',now,repeats),send(1,'ack',now,repeats)])
  a.deepEqual(retry,[0,0])
  same_revision.repeated_writes+=retry[0]+retry[1]
  a.deepEqual({...current.get(id)},{rev:2,epoch:8,decision:'d3'})
  a.equal(db.prepare('SELECT count(*) n FROM accepted WHERE id=?').get(id).n,1)
  const old=db.prepare("SELECT result FROM verified WHERE id=? AND epoch=7 AND attempt=1 AND decision='d2'").get(id)
  a.equal(old.result,'r2')
  same_revision.old_results_readable++
 }
 const race={rounds:32,accepted_before_revision:0,rejected_after_revision:0,stale_current:0}
 for(let k=0;k<race.rounds;k++){
  id=seed()
  const gate=new SharedArrayBuffer(4)
  const [revised,wrote]=await Promise.all([send(k%2,'revise',[id],gate),send(1-k%2,'ack',receipt(id),gate)])
  a.equal(revised,1);a([0,1].includes(wrote))
  const head=current.get(id),old=history.get(id)
  a(head.rev===3&&head.epoch===8)
  if(head.decision!==null)race.stale_current++
  if(wrote){race.accepted_before_revision++;a.deepEqual({...old},{epoch:7,decision:'d2'})}
  else {race.rejected_after_revision++;a.equal(old,undefined)}
 }
 a.equal(race.stale_current,0)
 let effects=0
 for(let k=0;k<32;k++){
  id=seed();const gate=new SharedArrayBuffer(4)
  const [left,right]=await Promise.all([send(0,'ack',receipt(id),gate),send(1,'ack',receipt(id),gate)])
  a.equal(left+right,1);effects+=left+right;a.equal(current.get(id).decision,'d2')
 }
 const retained=db.prepare("SELECT count(*) n FROM verified WHERE epoch=7 AND decision='d2' AND result='r2' AND digest=?").get(sha('v2')).n
 const orphan=db.prepare('SELECT a.id FROM accepted a LEFT JOIN verified v USING(id,epoch,decision) WHERE v.id IS NULL ORDER BY a.id').all()
 a.equal(retained,seq);a.deepEqual(orphan.map(x=>x.id),[bad,unsafe])
 return {same_revision,race,task_only_stale:1,guarded_stale:0,forced:['revise_first_blocked','ack_first_archived','replay_noop','inactive_decision_blocked','same_revision_replacement_blocked','revert_blocked'],duplicates:{rounds:32,requests:64,distinct_effects:effects},retained,all_tasks:seq}
}
async function main(){
 const examples=controls()
 const dir=mkdtempSync(join(tmpdir(),'wtn-check-')),file=join(dir,'handoff.sqlite')
 const workers=[]
 let db,tests
 try{
  db=open(file)
  for(const sql of schema)db.exec(sql)
  for(let i=0;i<2;i++){
   const w=new Worker(new URL(import.meta.url),{workerData:{file},env:{}})
   workers.push(w)
   a.equal(await once(w),'ready')
  }
  tests=await exercise(db,workers)
 }finally{
  try{
   await Promise.all(workers.map(w=>new Promise((ok,no)=>{
    if(w.threadId===-1)return ok()
    w.once('exit',code=>code===0?ok():no(Error('worker exit')))
    const timer=setTimeout(()=>w.terminate(),2500);timer.unref()
    w.postMessage({op:'close'})
   })))
  }finally{
   db?.close()
   for(const f of [file,file+'-journal',file+'-wal',file+'-shm']){
    try{unlinkSync(f)}catch(e){if(e.code!=='ENOENT')throw e}
   }
   rmdirSync(dir)
  }
 }
 console.log(JSON.stringify({v:2,synthetic:true,workers:2,...examples,...tests,external_actions:0,requester_acceptance:null,cost_per_requester_acceptance:null}))
}
if(import.meta.main){
 if(isMainThread)await main()
 else actor()
}
