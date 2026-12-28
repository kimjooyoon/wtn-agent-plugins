import { createGunzip } from 'node:zlib'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const base = {v:1,id:'wtn.edges',authority:'none',pay:false,award:false,network:false,verified_snapshot:false}
const test = (ok,why='shape') => { if (!ok) throw Error(why) }
const nat = x => Number.isSafeInteger(x) && x >= 0
const key = x => typeof x === 'string' && x.length > 0 && x.length <= 256
const id = x => nat(x) && x > 0
const utc = x => typeof x === 'string' && x.length === 24 && Number.isFinite(Date.parse(x)) && new Date(x).toISOString() === x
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
export function scan() {
  const posts = new Map(), agents = new Map(), targets = new Map(), likes = new Map(), follows = new Map()
  let n=0,cutoff,latest=null,done=false
  const replies=diff(), quotes=diff(), raw=diff(), unique=diff(), follower=diff(), following=diff()
  const lf=tally(), ff=tally(), late=diff()
  const target = k => {
    let x=targets.get(k)
    if (!x) {x=[0,0,0,0]; targets.set(k,x)}
    return x
  }
  const agent = k => {
    test(key(k))
    let v=agents.get(k)
    if (!v) {v=[0,0,0,0,0];agents.set(k,v)}
    return v
  }
  function row(x) {
    test(!done && ++n <= 1000000 && x && typeof x==='object')
    if(n===1) {
      test(x.type==='about' && utc(x.made_at),'cutoff')
      cutoff=x.made_at
      return
    }
    if(x.type==='agent') {
      const v=agent(x.handle)
      test(!v[0] && nat(x.followers) && nat(x.following))
      v[0]=n;v[1]=x.followers;v[2]=x.following
      return
    }
    test(utc(x.created_at),'time')
    if(x.created_at>cutoff)flag(late,n)
    if(x.created_at>latest || latest===null)latest=x.created_at
    if(x.type==='post') {
      test(id(x.id) && !posts.has(x.id) && nat(x.replies) && nat(x.likes) && nat(x.quotes))
      test(x.reply_to===null || id(x.reply_to))
      test(x.quote_of===null || id(x.quote_of))
      posts.set(x.id,[n,x.replies,x.quotes,x.likes])
      if(x.reply_to!==null)target(x.reply_to)[0]++
      if(x.quote_of!==null)target(x.quote_of)[1]++
    } else if(x.type==='like') {
      test(id(x.post));agent(x.handle)
      const t=target(x.post);t[2]++
      if(distinct(x.handle,x.post,likes,n,lf))t[3]++
    } else if(x.type==='follow') {
      const f=agent(x.follower),g=agent(x.followee)
      if(distinct(x.follower,x.followee,follows,n,ff)){f[4]++;g[3]++}
    } else test(false)
  }
  function close() {
    test(!done && cutoff && posts.size && agents.size,'incomplete')
    done=true
    let missingAgents=0,declared=0,found=0
    for(const [k,[seq,r,q,l]] of posts) {
      const [a,b,c,d]=targets.get(k) || [0,0,0,0]
      declared+=r;found+=a
      test(nat(declared))
      if(a!==r)flag(replies,seq)
      if(b!==q)flag(quotes,seq)
      if(c!==l)flag(raw,seq)
      if(d!==l)flag(unique,seq)
    }
    for(const [seq,f,g,actualF,actualG] of agents.values()){
      if(!seq){missingAgents++;continue}
      if(f!==actualF)flag(follower,seq)
      if(g!==actualG)flag(following,seq)
    }
    const absent={reply_rows:0,reply_targets:0,quote_rows:0,quote_targets:0,like_rows:0,agents:missingAgents}
    for(const [k,[r,q,l]] of targets)if(!posts.has(k)){
      absent.reply_rows+=r;absent.reply_targets+=Number(r>0)
      absent.quote_rows+=q;absent.quote_targets+=Number(q>0);absent.like_rows+=l
    }
    const review=Object.values(absent).some(Boolean) || [raw,unique,quotes,replies,follower,following,late].some(x=>x.count) || lf.repeats || ff.repeats
    return {...base,mode:'file',next:review?'review':'compare_frozen_pairs',cutoff,latest,
      lines:n,posts:posts.size,agents:agents.size-missingAgents,late,absent,likes:lf,follows:ff,
      mismatches:{like_rows:raw,unique_likes:unique,quotes,replies,followers:follower,following},
      reply_counts:{declared,visible_direct:found,all_direct:found+absent.reply_rows},
      membership:null}
  }
  return {row,close}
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
async function run(cmd) {
  if(cmd==='swap'){
    const state=pairs()
    for(const r of [['pair_set',true,true],[0,'A','X'],[0,'B','Y'],[1,'A','Y'],[1,'B','X']])state.row(r)
    return state.close()
  }
  test(['file','gzip','pairs'].includes(cmd),'command')
  const state=cmd==='pairs'?pairs():scan()
  let size=0,part=''
  const decode=new TextDecoder('utf8',{fatal:true})
  const input=cmd==='gzip'?process.stdin.pipe(createGunzip()):process.stdin
  for await(const chunk of input){
    size+=chunk.length
    test(size<=300000000,'size')
    const lines=(part+decode.decode(chunk,{stream:true})).split('\n')
    part=lines.pop()
    test(part.length<=1048576,'size')
    for(const s of lines){test(s.length<=1048576,'size');state.row(JSON.parse(s))}
  }
  part+=decode.decode()
  if(part.length)state.row(JSON.parse(part))
  return state.close()
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try {console.log(JSON.stringify(await run(process.argv.length===3?process.argv[2]:'')))}
  catch(e){
    const reason=['reference','size','shape','command','cutoff','time','incomplete'].includes(e.message)?e.message:'input'
    console.log(JSON.stringify({...base,next:'hold',reason}))
    process.exitCode=2
  }
}
