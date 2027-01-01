import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test} from 'node:test'
import {fileURLToPath} from 'node:url'
import {archive, build, compare, rebuild, tag} from './origin.mjs'
import {sha} from './pack.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = path => readFileSync(join(root,path))
const record = obj => Buffer.from(JSON.stringify(obj) + '\n')
const entryPath = 'plugins/wtn-entry/entry.mjs'
const guardPath = 'plugins/wtn-entry/guard.mjs'
const graph = JSON.parse(read('agent.json'))
const manifest = JSON.parse(read('origin/manifest.json'))
const entry = read(entryPath)
const guard = read(guardPath)
const fixture = 'a'.repeat(40)
function candidate(g = graph, m = manifest, code = entry, preload = guard) {
  return rebuild(fixture, record(g), code, record(m), undefined, preload)
}
function local(argv,input = '') {
  const out = spawnSync(process.execPath, argv, {cwd:root,input,env:{},timeout:5000,encoding:'utf8'})
  assert.equal(out.stderr,'')
  return out
}

test('reconstruct the historical package and require complete byte identity', async () => {
  const built = build()
  assert.equal(built.report.commit, tag)
  assert.equal(built.report.archive_matched, null)
  assert.equal(built.report.manifest_in_source, false)
  assert.equal(built.bytes.length, 6238)
  assert.equal(sha(built.bytes), archive)
  const chunks = [built.bytes.subarray(0,10),built.bytes.subarray(10)]
  assert.equal((await compare(built,chunks)).archive_matched, true)
  const changed = Buffer.from(built.bytes)
  changed[changed.length-1] ^= 1
  for (const input of [[],[chunks[0]],[changed],[...chunks,Buffer.from('x')]]) {
    await assert.rejects(compare(built,input))
  }
  const stored = path => read('origin/v1.2.0/' + path)
  const original = path => execFileSync('git',['--no-replace-objects','cat-file','blob',tag + ':' + path],
    {cwd:root,env:{PATH:process.env.PATH,GIT_NO_LAZY_FETCH:'1',GIT_ALLOW_PROTOCOL:''}})
  const args = [tag,original('agent.json'),original(entryPath),stored('manifest.json'),stored('server.json')]
  for (let i=1; i<args.length; i++) {
    const modified = [...args]
    modified[i] = Buffer.concat([args[i],Buffer.from('\n')])
    assert.throws(() => rebuild(...modified))
  }
  assert.throws(() => build(tag))
  for (const revision of ['HEAD','main','v1.2.0','-h',tag.slice(0,12)]) assert.throws(() => build(revision))
})

test('one reviewed tree yields a deterministic STORE archive and no update authority', async t => {
  for (const [file,pin] of Object.entries(graph.sha256)) assert.equal(sha(read(file)),pin,file)
  const a = candidate(), b = candidate()
  assert.deepEqual(a.bytes,b.bytes)
  assert.equal(a.report.inputs,'single_tree')
  assert.equal(a.report.manifest_in_source,true)
  assert.equal(a.report.archive_matched,null)
  assert.notEqual(a.report.package_sha256,archive)
  const matched = await compare(a,[b.bytes])
  assert.equal(matched.archive_matched,true)
  for (const field of ['automatic_update','update','install','run','publish','pq_authorized']) {
    assert.equal(matched[field],false)
  }
  assert.deepEqual(matched.authority,[])
  const dir = mkdtempSync(join(tmpdir(),'entry-pack-'))
  t.after(() => rmSync(dir,{recursive:true}))
  const file = join(dir,'candidate.mcpb')
  writeFileSync(file,a.bytes)
  const unzip = (...args) => execFileSync('unzip',args,{env:{PATH:process.env.PATH}})
  assert.equal(String(unzip('-Z1',file)),'manifest.json\nserver/entry.mjs\nserver/guard.mjs\n')
  for (const [name,body] of [['manifest.json',record(manifest)],['server/entry.mjs',entry],['server/guard.mjs',guard]]) {
    assert.deepEqual(unzip('-p',file,name),body)
  }
})

test('version rollback, inconsistent pins, launch changes and auto-update all hold', () => {
  for (const version of ['0.9.9','1.1.99','1.2.0','1.2.01','v1.2.2','2.0.0']) {
    const m = {...manifest,version}
    const g = {...structuredClone(graph),version}
    g.sha256['origin/manifest.json'] = sha(record(m))
    assert.throws(() => candidate(g,m))
  }
  for (const altered of [{signature:'ML-DSA-65'},{v:2},{allow_fallback:true},{trusted_issuer:'self'}]) {
    const g = structuredClone(graph)
    Object.assign(g.distribution.update_policy,altered)
    assert.throws(() => candidate(g))
  }
  const changed = structuredClone(manifest)
  changed.server.mcp_config.args = ['server/entry.mjs']
  const pinned = structuredClone(graph)
  pinned.sha256['origin/manifest.json'] = sha(record(changed))
  assert.throws(() => candidate(pinned,changed))
  assert.throws(() => candidate(graph,manifest,Buffer.from('different')))
  assert.throws(() => candidate(graph,manifest,entry,Buffer.from('different')))
  for (const flag of ['automatic_update','automatic_install']) {
    const g = structuredClone(graph)
    g.distribution[flag] = true
    assert.throws(() => candidate(g))
  }
  for (const argv of [['update'],['compare','update'],['next','HEAD'],['next',tag],['next',fixture,'install']]) {
    const out = local(['verify/origin.mjs',...argv])
    assert.equal(out.status,2)
    assert.equal(JSON.parse(out.stdout).decision,'hold')
  }
})

test('both marketplaces and the bundle guard the actual module before initialize', t => {
  const dir = mkdtempSync(join(realpathSync(tmpdir()),'entry guard-'))
  t.after(() => rmSync(dir,{recursive:true}))
  const server = join(dir,'server')
  mkdirSync(server)
  writeFileSync(join(server,'guard.mjs'),guard)
  const request = JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25'}}) + '\n'
  const configs = [manifest.server.mcp_config,
    ...['mcp.json','.claude-plugin/plugin.json'].map(name =>
      JSON.parse(read('plugins/wtn-entry/' + name)).mcpServers['wtn-entry'])]
  for (const config of configs) {
    assert.equal(config.command,'node')
    const args = config.args.map(item => item.replace('${__dirname}',dir)
      .replace('${PLUGIN_ROOT}',server).replace('${CLAUDE_PLUGIN_ROOT}',server))
    writeFileSync(join(server,'entry.mjs'),entry)
    const ok = local(args,request)
    assert.equal(ok.status,0)
    assert.equal(JSON.parse(ok.stdout).result.serverInfo.version,graph.version)
    writeFileSync(join(server,'entry.mjs'),"console.log('unexpected')")
    const bad = local(args,request)
    assert.equal(bad.status,2)
    assert.equal(bad.stdout,'')
  }
  const cli = graph.distribution.cli.slice(1)
  const example = local(cli,JSON.stringify(graph.trial.arguments))
  assert.equal(example.status,0)
  assert.deepEqual(JSON.parse(example.stdout),graph.trial.output)
  const refused = local([...cli.slice(0,-1),'update'])
  assert.equal(refused.status,2)
  assert.equal(JSON.parse(refused.stdout).reason,'untrusted_update')
})
