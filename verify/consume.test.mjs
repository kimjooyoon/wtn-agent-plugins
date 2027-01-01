import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'
import {test} from 'node:test'
import {fileURLToPath} from 'node:url'
import {build} from './origin.mjs'
import {commit, project, release, source, tag} from './consume.mjs'

const cli = fileURLToPath(new URL('./consume.mjs', import.meta.url))
const git = (...args) => execFileSync('git', ['--no-replace-objects', ...args], {
  cwd: new URL('../', import.meta.url), env:{PATH:process.env.PATH, GIT_NO_LAZY_FETCH:'1', GIT_ALLOW_PROTOCOL:''}
})
function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), project + '-'))
  t.after(() => rmSync(dir, {recursive:true}))
  return dir
}
function call(args, allowed, input = '') {
  const reads = args.length === 2 ? ['--allow-fs-read=' + args[1]] : []
  const out = spawnSync(process.execPath, ['--permission', ...reads, cli, ...args], {
    input, encoding:'utf8', timeout:5000, env:{}
  })
  assert.equal(out.status, allowed ? 0 : 2, out.stderr + out.stdout)
  assert.equal(out.stderr, '')
  const reply = JSON.parse(out.stdout)
  assert.equal(reply.decision, allowed ? 'review_only' : 'hold')
  assert.equal(reply.content_matched, allowed)
  assert.deepEqual(reply.authority, [])
  assert.deepEqual(reply.update_policy,{"v":1,"signature":"ML-DSA-87","oid":"2.16.840.1.101.3.4.3.19","trusted_issuer":null,"allow_fallback":false})
  for (const flag of ['update','automatic_update','install','pq_authorized','run','retry','pay','sign']) {
    assert.equal(reply[flag], false)
  }
  return reply
}
function snapshot(dir) {
  assert.equal(String(git('rev-parse','refs/tags/' + tag + '^{commit}')).trim(), commit)
  const files = String(git('ls-tree','--name-only','-r',commit)).trim().split('\n')
  assert.deepEqual(files, Object.keys(source))
  for (const name of files) {
    const path = join(dir, name)
    mkdirSync(dirname(path), {recursive:true})
    writeFileSync(path, git('cat-file','blob',commit + ':' + name), {mode:name === project ? 0o700 : 0o600})
  }
}
test('match the exact tagged tree without invoking candidate code', t => {
  const dir = temporary(t)
  snapshot(dir)
  call(['source',dir], true)
  call(['release',dir], false)
  const extra = join(dir,'unlisted.mjs')
  writeFileSync(extra, '')
  call(['source',dir], false)
  unlinkSync(extra)
  const file = join(dir, 'plugins/wtn-entry/entry.mjs')
  const original = readFileSync(file)
  const changed = Buffer.from(original)
  changed[0] ^= 1
  writeFileSync(file, changed)
  call(['source',dir], false)
  writeFileSync(file, original)
  unlinkSync(file)
  call(['source',dir], false)
  const outside = join(temporary(t),'copy')
  writeFileSync(outside, original, {mode:0o700})
  symlinkSync(outside, file)
  call(['source',dir], false)
})
test('reject substituted release files of the right lengths and all update requests', t => {
  const dir = temporary(t)
  for (const [name,[size]] of Object.entries(release)) writeFileSync(join(dir,name), Buffer.alloc(size))
  call(['release',dir], false)
  for (const action of ['update','upgrade','install']) {
    assert.equal(call([action,dir], false).reason,'untrusted_update')
  }
  for (const args of [[],['source'],['release',dir,'--update'],['constructor',dir],['latest',dir],['update','ML-DSA-87'],['update','ML-DSA-65'],['update','Ed25519']]) {
    call(args, false)
  }
})
test('verify the archive on stdin and complete release, plugin and unpacked directories', t => {
  const dir = temporary(t)
  const {bytes} = build()
  call(['archive'], true, bytes)
  for (const wrong of [Buffer.alloc(0), bytes.subarray(1), Buffer.concat([bytes,bytes]), Buffer.alloc(bytes.length)]) {
    call(['archive'], false, wrong)
  }
  call(['update'], false, bytes)
  const server = readFileSync(new URL('../origin/v1.2.0/server.json', import.meta.url))
  writeFileSync(join(dir,'server.json'), server)
  writeFileSync(join(dir,'wtn-entry.mcpb'), bytes)
  call(['release',dir], true)
  writeFileSync(join(dir,'server.json'), Buffer.alloc(server.length))
  call(['release',dir], false)

  const checkout = temporary(t)
  snapshot(checkout)
  const plugin = join(checkout,'plugins/wtn-entry')
  call(['plugin',plugin], true)
  writeFileSync(join(plugin,'mcp.json'), '{}')
  call(['plugin',plugin], false)
  const bundle = temporary(t)
  mkdirSync(join(bundle,'server'))
  writeFileSync(join(bundle,'server/entry.mjs'),readFileSync(join(plugin,'entry.mjs')))
  writeFileSync(join(bundle,'manifest.json'),readFileSync(new URL('../origin/v1.2.0/manifest.json', import.meta.url)))
  call(['bundle',bundle], true)
  writeFileSync(join(bundle,'server/extra.mjs'),'')
  call(['bundle',bundle], false)
})
