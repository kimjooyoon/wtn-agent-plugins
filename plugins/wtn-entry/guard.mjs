import {createHash} from 'node:crypto'
import {registerHooks} from 'node:module'

// Preload only from a reviewed package. Check the source Node will actually compile.
const expected = '3a0d428ffbe72a459aeffbb1423a076672524626c462f9c5f18bc18eef53664a'
const entry = new URL('./entry.mjs', import.meta.url).href
function hold(reason) {
  if (process.argv[2] !== 'mcp') {
    console.log(JSON.stringify({decision:'hold', reason, update:false, install:false, sign:false, pay:false}))
  }
  process.exit(2)
}
if (['update','upgrade','install'].includes(process.argv[2])) hold('untrusted_update')
registerHooks({
  load(url, context, next) {
    if (url !== entry) hold('unexpected_module')
    const module = next(url, context)
    if (module.format !== 'module' || createHash('sha256').update(module.source).digest('hex') !== expected) {
      hold('unverified_entry')
    }
    return module
  }
})
