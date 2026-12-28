import a from 'node:assert/strict'
import {check, replay, sample} from './gap.mjs'

const run = o => check(JSON.stringify(o))
const flip = replay()
a.deepEqual([flip.days, flip.local_usd, flip.provider_usd, flip.delta_usd, flip.changed], [7,'3.839','8.072','4.233',2])
a.deepEqual(flip.daily.filter(r => r.action === 'provider_only').map(r => r.date),['2026-10-18','2026-11-04'])
a(!flip.verified && !flip.raw_exports_verified && flip.savings === null && !flip.award)
const ok = run(sample())
a(ok.changed === 1 && ok.cache_hit_rate === null && ok.cache_relation === 'cached_exceeds_prompt_observed')
const edits = [
  ['scope', x => x.same_scope = false],
  ['scope', x => x.closed_utc = false],
  ['day_set', (x,l) => l.date = '2026-01-02'],
  ['day', (x,l) => l.date = '2026-02-29'],
  ['shape', x => x.message = 'PRIVATE_INPUT'],
  ['shape', (x,l,r) => r.prompt = 'PRIVATE_INPUT'],
  ['precision', x => x.cap_usd = '1e-30'],
  ['precision', (x,l) => l.totalCost = -1],
  ['precision', (x,l,r) => r.usage = null],
  ['precision', (x,l,r) => r.usage = '1.1'],
  ['byok', (x,l,r) => r.byok_usage_inference = 0.01],
  ['byok', (x,l,r) => r.byok_usage_inference = null],
  ['shape', (x,l,r) => delete r.usage],
  ['count', (x,l,r) => r.requests = 0],
  ['count', (x,l,r) => r.cached_tokens = 0.5],
  ['count', (x,l,r) => r.prompt_tokens = -1],
  ['missing_price', (x,l) => l.missingCostEntries = 1],
  ['missing_price', x => x.local.totals = {missingCostEntries:1}],
  ['duplicate_day', (x,l) => x.local.daily.push(l)],
  ['duplicate_endpoint', (x,l,r) => x.provider.data.push(r)],
  ['workspace', (x,l,r) => x.provider.data.push({...r,workspace_id:'two',endpoint_id:'b'})],
  ['incomplete', x => x.local.cacheStatus = {status:'stale'}],
  ['incomplete', x => x.local.cacheStatus = {status:'fresh',partial:{},pendingFiles:0,staleFiles:0}],
  ['incomplete', x => x.local.cacheStatus = {status:'fresh',pendingFiles:1,staleFiles:0}],
  ['incomplete', x => x.local.cacheStatus = {status:'fresh',pendingFiles:0,staleFiles:1}]
]
for (const [reason,edit] of edits) {
  const x = sample()
  edit(x,x.local.daily[0],x.provider.data[0])
  const y = run(x)
  a.equal(y.reason,reason)
  a(y.next === 'hold' && !y.pay && !y.award && !JSON.stringify(y).includes('PRIVATE_INPUT'))
}
const doc = JSON.stringify(sample())
a.equal(check(doc.replace('"usage":1.1','"usage":0,"usage":1.1')).reason,'duplicate_key')
a.equal(check(doc.replace('"usage":1.1','"us\\u0061ge":0,"usage":1.1')).reason,'duplicate_key')
a.equal(check(doc.replace('"usage":1.1','"usage":1e-50')).reason,'precision')
a.equal(check(doc + doc).reason,'invalid')
a.equal(check('['.repeat(12)).reason,'depth')
a.equal(check(' '.repeat(4194305)).reason,'size')
const e = sample()
e.local.cacheStatus = {status:'fresh',pendingFiles:0,staleFiles:0}
e.provider.data.push({...e.provider.data[0],endpoint_id:'b',usage:0.2})
e.provider.data[0].usage = 0.1
e.local.daily[0].totalCost = 0.3
a.equal(run(e).delta_usd,'0')
e.provider.data.reverse()
a.equal(run(e).delta_usd,'0')
e.provider.data[1].usage = 1e-9
a.equal(run(e).delta_usd,'-0.099999999')
e.error_usd = '0'
e.cap_usd = '0.2'
a.equal(run(e).result.both_above,1)
const precise = JSON.stringify(e).replace('1e-9','0.000000000000000000000001')
a.equal(check(precise).provider_usd,'0.200000000000000000000001')
let exhaustive = 0
for (const cap of [0,4,9,16]) for (const error of [0,1,3]) {
  for (let l=0;l<=18;l++) for (let p=0;p<=18;p++) {
    const o = sample()
    o.cap_usd = String(cap)
    o.error_usd = String(error)
    o.local.daily[0].totalCost = l
    o.provider.data[0].usage = p
    const y = run(o)
    const states = new Set()
    for (let i=Math.max(0,l-error);i<=l+error;i++) for (let j=Math.max(0,p-error);j<=p+error;j++)
      states.add(i>cap ? (j>cap?'both_above':'local_only') : (j>cap?'provider_only':'both_within'))
    a.equal(y.daily[0].action, states.size === 1 ? [...states][0] : 'uncertain')
    a.equal(y.delta_usd, String(p - l))
    exhaustive++
  }
}
console.log(JSON.stringify({ok:true,exhaustive,holds:edits.length+6,days:flip.days,changed:flip.changed,pay:false,network:false}))
