import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {isDeepStrictEqual as same} from 'node:util'
import {fileURLToPath} from 'node:url'
import {limit,pack,requireMatch as check,sha} from './pack.mjs'
import {commit as tag,tag as history,release,updatePolicy} from './consume.mjs'

export {tag,history}
export const archive=release['wtn-entry.mcpb'][1]
const descriptor=release['server.json'][1]
const root=new URL('../',import.meta.url)
const repo='https://github.com/kimjooyoon/wtn-agent-plugins'
const modulePath='plugins/wtn-entry/entry.mjs'
const manifestPath='origin/manifest.json'
const guardPath='plugins/wtn-entry/guard.mjs'
const graphPath='agent.json'
const none={authority:[],pq_authorized:false,publish:false,install:false,update:false,automatic_update:false,run:false,retry:false}
const guardArg='${__dirname}/server/guard.mjs'
const args=old=>['--permission',...(old?[]:['--allow-fs-read='+guardArg,'--import',guardArg]),
 '${__dirname}/server/entry.mjs','mcp']
function git(...args){
 return execFileSync('git',['--no-replace-objects',...args],{
  cwd:root,maxBuffer:limit,stdio:['ignore','pipe','ignore'],
  env:{PATH:process.env.PATH,LC_ALL:'C',GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1',
   GIT_ALLOW_PROTOCOL:'',GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'}
 })
}
function blob(rev,file){
 const row=String(git('ls-tree',rev,'--',file)).split('\t')
 check(row.length===2&&row[1]===file+'\n'&&/^100644 blob [0-9a-f]{40}$/.test(row[0]),'tree')
 return git('cat-file','blob',row[0].slice(-40))
}
function record(bytes){
 const row=JSON.parse(bytes)
 check(bytes.equals(Buffer.from(JSON.stringify(row)+'\n')),'encoding')
 return row
}
export function rebuild(rev,graph,entry,manifest,server,guard){
 const old=server!==undefined
 check(/^[a-f0-9]{40}$/.test(rev)&&old===(guard===undefined),'inputs')
 const g=record(graph),m=record(manifest)
 check(g.id==='wtn.entry.1'&&g.authority==='none'&&g.sha256[modulePath]===sha(entry),'graph')
 check(m.name==='wtn-entry'&&m.version===g.version&&same(m.repository,{type:'git',url:repo})&&m.manifest_version==='0.3','manifest')
 check(same(m.server,{type:'node',entry_point:'server/entry.mjs',mcp_config:{command:'node',args:args(old)}}),'launch')
 const edges=[[rev,'pins',graphPath,sha(graph)],[rev,'pins',modulePath,sha(entry)]]
 if(old){
  check(rev===tag&&sha(server)===descriptor,'descriptor')
  const d=record(server),info=d._meta['io.modelcontextprotocol.registry/publisher-provided'].wtn
  const source=info.source
  check(d.packages.length===1&&d.packages[0].fileSha256===archive&&
   d.packages[0].identifier===repo+'/releases/download/'+history+'/wtn-entry.mcpb','package')
  check('v'+m.version===history&&m.version===d.version&&d.repository.url===repo&&
   same(m.tools.map(x=>x.name),info.tools)&&info.runtime.read_only===true,'contract')
  check(source.commit===tag&&source.graph_sha256===sha(graph)&&source.module_sha256===sha(entry)&&
    source.manifest_sha256===sha(manifest),'sources')
  edges.push([956057809,'pins',descriptor],[descriptor,'pins',archive],
   [956057810,'preserves','manifest.json',sha(manifest)])
 }else{
  check(rev!==tag&&/^([1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})$/.test(m.version),'version')
  const [a,b,c]=m.version.split('.').map(Number)
  check(a>1||b>2||b===2&&c>0,'version')
  check(g.sha256[manifestPath]===sha(manifest),'manifest_graph')
  check(same(g.distribution.update_policy,updatePolicy),'suite')
  check(g.distribution.automatic_update===false&&g.distribution.automatic_install===false,'update')
  check(g.sha256[guardPath]===sha(guard)&&guard.includes("const expected = '"+sha(entry)+"'"),'guard')
  check(entry.includes("id:'wtn.entry.1',version:'"+m.version+"'"),'module_version')
  check(same(m.tools.map(x=>x.name),['wtn_entry','wtn_allowance','wtn_budget']),'tools')
  edges.push([rev,'pins',manifestPath,sha(manifest)],[rev,'pins',guardPath,sha(guard)])
 }
 const bytes=pack(manifest,entry,guard)
 if(!old)edges.push([sha(bytes),'contains','server/guard.mjs',sha(guard)])
 if(old)check(bytes.length===6238&&sha(bytes)===archive,'rebuild')
 edges.push([sha(bytes),'contains','manifest.json',sha(manifest)],[sha(bytes),'contains','server/entry.mjs',sha(entry)])
 return {bytes,report:{v:1,kind:'wtn.entry.origin',version:g.version,commit:rev,package_sha256:sha(bytes),
  length:bytes.length,inputs:old?'tag_and_preserved_release':'single_tree',manifest_in_source:!old,
  decision:'review_only',historical_builder:null,archive_matched:null,edges,...none}}
}
export function build(rev){
 const old=rev===undefined
 if(old){
  check(String(git('rev-parse','--verify','refs/tags/'+history+'^{commit}'))===tag+'\n','tag')
  rev=tag
 }
 check(/^[a-f0-9]{40}$/.test(rev)&&String(git('cat-file','-t',rev))==='commit\n','commit')
 if(!old){
  git('merge-base','--is-ancestor',tag,rev)
  const g=record(blob(rev,graphPath))
  for(const path of ['verify/pack.mjs','verify/origin.mjs','verify/consume.mjs']){
   const input=blob(rev,path)
   check(sha(input)===g.sha256[path]&&readFileSync(new URL(path,root)).equals(input),'builder')
  }
 }
 const preserved=f=>readFileSync(new URL('origin/'+history+'/'+f,root))
 return rebuild(rev,blob(rev,graphPath),blob(rev,modulePath),
  old?preserved('manifest.json'):blob(rev,manifestPath),old?preserved('server.json'):undefined,
  old?undefined:blob(rev,guardPath))
}
export async function compare({bytes,report},input){
 let at=0
 for await(const chunk of input){
  check(at+chunk.length<=bytes.length&&bytes.subarray(at,at+chunk.length).equals(chunk),'archive')
  at+=chunk.length
 }
 check(at===bytes.length,'incomplete')
 return {...report,archive_matched:true}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{
  const argv=process.argv.slice(2)
  const next=argv[0]==='next',verify=argv.at(-1)==='compare',emit=argv.at(-1)==='emit'
  check(argv.length===(next?2:0)+Number(verify||emit)&&(!emit||next),'args')
  const data=build(next?argv[1]:undefined)
  if(emit)process.stdout.write(data.bytes)
  else console.log(JSON.stringify(verify?await compare(data,process.stdin):data.report))
 }catch{
  const output=process.argv.at(-1)==='emit'?console.error:console.log
  output(JSON.stringify({kind:'wtn.entry.origin',decision:'hold',error:'unverified',archive_matched:null,...none}))
  process.exitCode=2
 }
}
