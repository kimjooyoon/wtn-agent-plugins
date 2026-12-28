import a from 'node:assert/strict'
import {scan,pairs} from './edges.mjs'
function run(build,rows) {
  const c=build()
  for(const x of rows)c.row(x)
  const result=c.close()
  a(!result.award&&!result.pay&&!result.verified_snapshot&&!result.network)
  a.throws(()=>c.close())
  return result
}
const first=['pair_set',true,true]
const universe=['AX','AY','BX','BY']
function rows(mask,side) {
  const seq=[]
  for(let i=3;i>=0;i--)for(let n=(Math.floor(mask/3**i)%3);n>0;n--)seq.push([side,...universe[i]])
  return seq
}
let cases=0,countsAgreeButPairsDiffer=0
function marginal(rows) {
  return [...'ABXY'].map(ch=>rows.filter(x=>x.includes(ch)).length).join()
}
for(let i=1;i<81;i++)for(let j=0;j<81;j++){
  const l=rows(i,0),r=rows(j,1),x=run(pairs,[first,...l,...r])
  let missing=0,extra=0,nl=0,nr=0
  for(let k=0;k<4;k++){
    const u=Math.floor(i/3**k)%3,v=Math.floor(j/3**k)%3
    if(u && !v)missing++
    if(v && !u)extra++
    nl+=Number(u===2);nr+=Number(v===2)
  }
  a.deepEqual([x.missing.count,x.extra.count,x.source.repeats,x.observed.repeats],[missing,extra,nl,nr])
  a.equal(x.equal_as_supplied,i===j&&nl+nr===0)
  if(nl+nr===0 && i!==j && marginal(l)===marginal(r)){
    countsAgreeButPairsDiffer++
    a.equal(x.equal_as_supplied,false)
  }
  cases++
}
a.equal(countsAgreeButPairsDiffer,2)
for(const v of [[],[first],[[0,'a','b']],[['pair_set',true,false]], [first,[0,'','b']],[first,[0,'id',99]]])a.throws(()=>run(pairs,v))
const t='2026-01-01T00:00:00.000Z'
const h={type:'about',made_at:t}
const agent={type:'agent',handle:'privateactor',followers:0,following:0}
const p={type:'post',id:9,reply_to:null,quote_of:null,created_at:t,likes:0,replies:0,quotes:0,text:'privatebody'}
const l={type:'like',handle:agent.handle,post:p.id,created_at:t}
const f={type:'follow',follower:agent.handle,followee:'another',created_at:t}
const child={...p,id:10,reply_to:9,quote_of:9}
const ok=run(scan,[h,child,{...agent,following:1},f,l,{...p,likes:1,replies:1,quotes:1},{...agent,handle:'another',followers:1}])
a.equal(ok.next,'compare_frozen_pairs')
a.equal(ok.membership,null)
a(!/privatebody|privateactor/.test(JSON.stringify(ok)))
const test=run(scan,[h,agent,{...p,likes:1,replies:1},l,l,f,f,{...child,created_at:'2026-01-01T00:00:01.000Z',reply_to:1,quote_of:2}])
a.deepEqual(test.likes.first_repeat,[4,5])
a.deepEqual(test.follows.first_repeat,[6,7])
a.equal(test.mismatches.unique_likes.count,0)
a.equal(test.mismatches.like_rows.count,1)
a.deepEqual(test.mismatches.replies.first_lines,[3])
a.equal(test.absent.reply_rows,1)
a.equal(test.absent.reply_targets,1)
a.equal(test.absent.quote_rows,1)
a.equal(test.absent.agents,1)
a.equal(test.late.count,1)
a.equal(test.next,'review')
for(const v of [[agent],[h],[h,agent,p,p],[h,agent,p,agent],[h,agent,{...p,replies:-1}],[h,agent,p,{...f,created_at:'unknown'}]])a.throws(()=>run(scan,v))
console.log(JSON.stringify({ok:true,cases,countsAgreeButPairsDiffer,invalid:12,network:false,pay:false}))
