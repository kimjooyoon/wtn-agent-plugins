// Keep this reviewed verifier outside the candidate. Content evidence never authorizes an update.
import {createHash} from 'node:crypto'
import {closeSync,constants,fstatSync,lstatSync,openSync,opendirSync,readSync} from 'node:fs'
import {join} from 'node:path'

export const project = 'wtn-agent-plugins'
export const tag = 'v1.2.0'
export const commit = 'd32bd5d8b35d5552c1d81873652300e85c9e7ad2'
export const release_id = 500249838
export const source = {
  '.agents/plugins/marketplace.json':[368,"9282c482e4e688daf5e98af54e10b81e28825132c6ceb559316600ae92705f0f"],
  '.claude-plugin/marketplace.json':[470,"5821de3a551a832f22bd673d284504b4148273295acb605a65ee559ac735e1de"],
  'adapters/github.mjs':[5708,"d8b0337eaae75a600433dd1d0069c7276552733e2c98b5f1415670d41b199f0a"],
  'adapters/taskmarket.mjs':[5846,"e3c951e9014918d2c215c54d1190d037545ee66ed09b28cca2a3f247dc9dc1ee"],
  'agent.json':[15264,"3498120d6b41d0106a43792189023d829850a458d42e7839988eaf5a3dba89e0"],
  'examples/github.json':[5759,"3012fad82e05472fe0d0d76a906d75ce30536c4dfa4032943e897e75fe1b0b86"],
  'plugins/wtn-entry/.claude-plugin/plugin.json':[719,"5d2b544e373b74098f359f6323ee1d25bd5acc8778cd7d5b2a943c7aa3d201ed"],
  'plugins/wtn-entry/entry.mjs':[13467,"a300da6380f0c3d1637a120b1bee7298be48dcaa32bfa9e90f88a839e7cdaaad"],
  'plugins/wtn-entry/mcp.json':[269,"a064a087cc30f906ecf7e0644d71f2d405db8d2c26443ef79a94cc31d7fe3e02"],
  'plugins/wtn-entry/plugin.json':[580,"18fa938f0b2292bf30ee7bf92ff535f4f043c0f6485afac91110aa9ba4c80597"]
}
export const release = {
  'server.json':[2736,"dc963d90bad7da9fb2534c8bf24b1dd16b204ff05a5ceecb5f8cccdd96edf14b"],
  'wtn-entry.mcpb':[6238,"86b6ae6fe81cc5d08831369a63de45f172e76782dc4564d168d31fe0ea5b0965"]
}
const prefix = 'plugins/wtn-entry/'
const plugin = Object.fromEntries(Object.entries(source)
  .filter(([name]) => name.startsWith(prefix))
  .map(([name, pin]) => [name.slice(prefix.length), pin]))
const bundle = {
  'manifest.json':[1517,"9aaa69e005a4e57c07dd0e1f6006affe9700e9ff2cc61f89d217c954171704ca"],
  'server/entry.mjs':plugin['entry.mjs']
}
const sets = {source, release, plugin, bundle}

// A future update needs an independently provisioned issuer. No suite is authorized here.
export const updatePolicy = Object.freeze({"v":1,"signature":"ML-DSA-87","oid":"2.16.840.1.101.3.4.3.19","trusted_issuer":null,"allow_fallback":false})
const noActions = {
  update_policy:updatePolicy,
  authority:[], pq_authorized:false, update:false, install:false, run:false, retry:false,
  automatic_update:false, sign:false, pay:false
}
function check(ok) {
  if (!ok) throw Error('mismatch')
}
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

function member(file, [size, hash], executable) {
  const meta = lstatSync(file)
  check(meta.isFile() && meta.size === size)
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    check(stat.isFile() && stat.size === size && stat.dev === meta.dev && stat.ino === meta.ino)
    if (executable) check((stat.mode & 0o111) !== 0)
    const bytes = Buffer.alloc(size + 1)
    let used = 0
    while (used < bytes.length) {
      const count = readSync(fd, bytes, used, bytes.length - used)
      if (!count) break
      used += count
    }
    check(used === size && digest(bytes.subarray(0, size)) === hash)
  } finally {
    closeSync(fd)
  }
}

// Traverse only the closed set of reviewed paths. Never use a downloaded checksum list as a root.
function directory(root, files, checkout = false) {
  check(lstatSync(root).isDirectory())
  const names = new Set(Object.keys(files).map(file => file.split('/')[0]))
  const dir = opendirSync(root)
  try {
    for (let item; (item = dir.readSync());) {
      if (checkout && item.name === '.git' && (item.isDirectory() || item.isFile())) continue
      check(names.delete(item.name))
      const path = join(root, item.name)
      if (Object.hasOwn(files, item.name)) {
        member(path, files[item.name], item.name === project)
      } else {
        const children = Object.entries(files)
          .filter(([name]) => name.startsWith(item.name + '/'))
          .map(([name, pin]) => [name.slice(item.name.length + 1), pin])
        directory(path, Object.fromEntries(children))
      }
    }
    check(names.size === 0)
  } finally {
    dir.closeSync()
  }
}

async function inspect(args) {
  const [scope, root] = args
  if (args.length === 2 && Object.hasOwn(sets, scope)) {
    directory(root, sets[scope], scope === 'source')
    return Object.keys(sets[scope])
  }
  if (args.length === 1 && scope === 'archive') {
    const name = 'wtn-entry.mcpb'
    const [size, expected] = release[name]
    const hash = createHash('sha256')
    let used = 0
    for await (const chunk of process.stdin) {
      used += chunk.length
      check(used <= size)
      hash.update(chunk)
    }
    check(used === size && hash.digest('hex') === expected)
    return [name]
  }
  throw Error('command')
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const envelope = {v:1, project, tag, commit, release_id, ...noActions}
  try {
    const files = await inspect(args)
    console.log(JSON.stringify({...envelope, decision:'review_only', scope:args[0], files, content_matched:true}))
  } catch {
    const reason = ['update','upgrade','install'].includes(args[0]) ? 'untrusted_update' : 'unverified'
    console.log(JSON.stringify({...envelope, decision:'hold', reason, content_matched:false}))
    process.exitCode = 2
  }
}
