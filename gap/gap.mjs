import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const base = { v: 1, id: 'wtn.gap', unit: 'USD', authority: 'none', network: false,
  pay: false, award: false, stored: false, savings: null, overcharge: null }
const stop = reason => { throw new Error(reason) }
const require = (ok, code = 'shape') => { if (!ok) stop(code) }
const own = Object.hasOwn
function object(x, keys, optional = '') {
  const needed = keys.split(' '), allowed = new Set([...needed, ...optional.split(' ').filter(Boolean)])
  require(x && typeof x === 'object' && !Array.isArray(x) && needed.every(k => own(x, k)) &&
    Object.keys(x).every(k => allowed.has(k)))
}
function list(x, n) { require(Array.isArray(x) && x.length > 0 && x.length <= n); return x }
function day(x) {
  require(typeof x === 'string' && /^20\d\d-\d\d-\d\d$/.test(x) &&
    Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0, 10) === x, 'day')
  return x
}
function count(x) { require(Number.isSafeInteger(x) && x >= 0, 'count'); return x }
function label(x) { require(typeof x === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,159}$/.test(x)); return x }
const places = 24
function usd(x) {
  require(typeof x === 'string' && x.length <= 56, 'precision')
  const m = /^(0|[1-9]\d{0,11})(?:\.(\d{1,32}))?(?:[eE]([+-]?\d{1,2}))?$/.exec(x)
  require(m && m[0] === x, 'precision')
  const frac = m[2] || '', exp = places + Number(m[3] || 0) - frac.length
  require(exp >= 0 && exp <= places + 11, 'precision')
  const n = BigInt(m[1] + frac) * 10n ** BigInt(exp)
  require(n < 10n ** 36n, 'precision')
  return n
}
function format(n) {
  const s = (n < 0n ? -n : n).toString().padStart(places + 1, '0')
  return (n < 0n ? '-' : '') + s.slice(0, -places) + ('.' + s.slice(-places)).replace(/0+$/, '').replace(/\.$/, '')
}
function parse(text) {
  require(typeof text === 'string' && Buffer.byteLength(text) <= 4194304, 'size')
  const tokens = text.match(/"(?:[^"\\]|\\.)*"|[{}:\[\]]/g) || []
  let entries = 0, depth = 0
  for (const t of tokens) {
    if (t === ':') entries++
    if (t === '[' || t === '{') require(++depth <= 10, 'depth')
    if (t === ']' || t === '}') depth--
  }
  const x = JSON.parse(text, (k, v, ctx) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) entries -= Object.keys(v).length
    if (typeof v === 'number') {
      require(typeof ctx?.source === 'string', 'runtime')
      if (['usage','byok_usage_inference','totalCost'].includes(k)) return usd(ctx.source)
      if (['requests','cached_tokens','prompt_tokens','missingCostEntries','pendingFiles','staleFiles'].includes(k))
        require(/^(0|[1-9]\d*)$/.test(ctx.source), 'count')
    }
    return v
  })
  require(entries === 0, 'duplicate_key')
  return x
}
function side(n, cap, margin) {
  if (n + margin <= cap) return 0
  if (n > cap + margin) return 1
  return 2
}
function compare(rows, cap, margin, scope, cache = null) {
  const result = { provider_only: 0, local_only: 0, both_above: 0, both_within: 0, uncertain: 0 }
  let local = 0n, provider = 0n
  const daily = rows.map(([date, l, r]) => {
    const a = side(l, cap, margin), b = side(r, cap, margin)
    const action = a === 2 || b === 2 ? 'uncertain' : a && b ? 'both_above' :
      a ? 'local_only' : b ? 'provider_only' : 'both_within'
    result[action]++
    local += l
    provider += r
    return { date, action, delta: format(r - l) }
  })
  const changed = result.provider_only + result.local_only
  return { ...base, scope, aggregate_only: true, verified: false, cap_usd: format(cap),
    error_usd_per_side: format(margin), days: daily.length, result, changed,
    next: changed ? 'check_scope_and_missing_attempts' : result.uncertain ? 'improve_precision' : 'no_flip_seen',
    local_usd: format(local), provider_usd: format(provider), delta_usd: format(provider - local),
    cache_relation: cache, cache_hit_rate: null, daily }
}
function evaluate(x) {
  object(x, 'cap_usd error_usd same_scope closed_utc local provider')
  require(x.same_scope === true && x.closed_utc === true, 'scope')
  const cap = usd(x.cap_usd), margin = usd(x.error_usd)
  const a = x.local, b = x.provider
  object(a, 'daily', 'updatedAt days totals cacheStatus')
  object(b, 'data')
  if (own(a, 'cacheStatus')) {
    const c = a.cacheStatus
    require(c?.status === 'fresh' && !own(c, 'partial') && count(c.pendingFiles) === 0 &&
      count(c.staleFiles) === 0, 'incomplete')
  }
  if (own(a, 'totals')) require(a.totals?.missingCostEntries === 0, 'missing_price')
  const left = new Map(), right = new Map(), seen = new Set(), spaces = new Set()
  for (const r of list(a.daily, 30)) {
    object(r, 'date totalCost missingCostEntries',
      'input output cacheRead cacheWrite totalTokens inputCost outputCost cacheReadCost cacheWriteCost cacheUnmeasuredInput missingCostByModel')
    const d = day(r.date)
    require(!left.has(d), 'duplicate_day')
    require(count(r.missingCostEntries) === 0, 'missing_price')
    require(typeof r.totalCost === 'bigint', 'precision')
    left.set(d, r.totalCost)
  }
  let overlap = false
  for (const r of list(b.data, 12000)) {
    object(r, 'date endpoint_id usage byok_usage_inference requests prompt_tokens cached_tokens',
      'completion_tokens reasoning_tokens model model_permaslug provider_name workspace_id')
    const d = day(r.date), k = d + '/' + label(r.endpoint_id)
    spaces.add(own(r, 'workspace_id') ? label(r.workspace_id) : null)
    require(spaces.size === 1, 'workspace')
    require(!seen.has(k), 'duplicate_endpoint')
    seen.add(k)
    require(typeof r.usage === 'bigint', 'precision')
    require(r.byok_usage_inference === 0n, 'byok')
    require(count(r.requests) > 0 || r.usage === 0n, 'count')
    if (count(r.cached_tokens) > count(r.prompt_tokens)) overlap = true
    right.set(d, (right.get(d) || 0n) + r.usage)
  }
  require(right.size === left.size && [...left.keys()].every(d => right.has(d)), 'day_set')
  const rows = [...left.keys()].sort().map(d => [d, left.get(d), right.get(d)])
  return compare(rows, cap, margin, 'caller_supplied_aggregates',
    overlap ? 'cached_exceeds_prompt_observed' : 'subset_not_established')
}
export function check(text) {
  try { return evaluate(parse(text)) }
  catch (err) {
    const code = ['shape','size','precision','count','day','depth','runtime','duplicate_key','scope',
      'incomplete','missing_price','duplicate_day','duplicate_endpoint','byok','workspace','day_set'].includes(err?.message) ? err.message : 'invalid'
    return { ...base, next: 'hold', reason: code }
  }
}
export function sample() {
  return { cap_usd: '1', error_usd: '0.001', same_scope: true, closed_utc: true,
    local: { daily: [{date:'2026-01-01', totalCost:0.8, missingCostEntries:0}] },
    provider: { data: [{date:'2026-01-01',endpoint_id:'example',requests:2,usage:1.1,
      byok_usage_inference:0,prompt_tokens:20,cached_tokens:25}] } }
}
export function replay() {
  const rows = [["2026-10-13",74,389],["2026-10-18",490,1174],["2026-10-22",1039,2555],["2026-10-25",368,877],["2026-10-31",508,922],["2026-11-04",775,1384],["2026-11-09",585,771]]
  return { ...compare(rows.map(([d,l,r]) => [d,BigInt(l)*10n**21n,BigInt(r)*10n**21n]),
    usd('1'), usd('0.001'), 'published_rounded_pairs_hypothetical_cap'),
    source: 'https://github.com/openclaw/openclaw/issues/196737', raw_exports_verified: false }
}
async function main() {
  const cmd = process.argv.length === 3 ? process.argv[2] : ''
  if (cmd === 'sample') return sample()
  if (cmd === 'replay') return replay()
  if (cmd !== 'check') return { ...base, next: 'hold', reason: 'command' }
  let size = 0
  const chunks = []
  for await (const b of process.stdin) {
    if ((size += b.length) > 4194304) return { ...base, next: 'hold', reason: 'size' }
    chunks.push(b)
  }
  return check(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let r
  try { r = await main() } catch { r = { ...base, next: 'hold', reason: 'invalid' } }
  console.log(JSON.stringify(r))
  if (r.next === 'hold') process.exitCode = 2
}
