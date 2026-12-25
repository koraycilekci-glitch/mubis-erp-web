const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

async function run(key) {
  const source = fs.readFileSync('gib-yardimci-sunucu/index.js', 'utf8').replace(/\r\n/g, '\n')
  const start = source.indexOf('async function etebligatOtomatikGonder(')
  const end = source.indexOf('\nvar etebligatCronCalisiyor', start)
  assert.ok(start >= 0 && end > start)
  const calls = []
  const context = vm.createContext({
    process: { env: { MUBIS_SUNUCU_ANAHTARI: key } },
    console: { log() {} },
    path: { join: (...parts) => parts.join('/') },
    fs: { existsSync: () => true, readFileSync: () => Buffer.from('test pdf') },
    indirmeKlasoru: '/test',
    AbortSignal,
    ISLER: { 'whatsapp-web-gonder': async () => ({ ok: true }) },
    fetch: async (url, options) => {
      calls.push({ url, options })
      return { json: async () => ({ yerel_whatsapp: calls.length === 1 ? { telefon: 'test', kanal: 'web', mesaj: 'test' } : null }) }
    }
  })
  vm.runInContext(source.slice(start, end), context)
  await context.etebligatOtomatikGonder(1, 'test', 'test.pdf', [])
  return calls
}

;(async () => {
  assert.equal((await run('')).length, 0)
  const calls = await run('test-only')
  assert.deepEqual(calls.map(call => call.options.method), ['POST', 'PATCH'])
  assert.ok(calls.every(call => call.options.headers['x-mubis-key'] === 'test-only'))
  console.log('e-Tebligat VPS gönderim anahtarı testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
