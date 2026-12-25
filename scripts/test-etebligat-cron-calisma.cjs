const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

const source = fs.readFileSync('gib-yardimci-sunucu/index.js', 'utf8').replace(/\r\n/g, '\n')
const validatorStart = source.indexOf('function etebligatCronSonucuDogrula(')
const validatorEnd = source.indexOf('\nvar etebligatCronCalisiyor', validatorStart)
const cronStart = source.indexOf('async function etebligatCronKontrol()')
const cronEnd = source.indexOf('\nsetInterval(', cronStart)
assert.ok(validatorStart >= 0 && validatorEnd > validatorStart && cronStart >= 0 && cronEnd > cronStart)

async function run(result) {
  const calls = []
  const logs = []
  const context = vm.createContext({
    process: { env: { ETEBLIGAT_CRON_KEY: 'x'.repeat(32) } },
    console: { log: (...args) => logs.push(args.join(' ')) },
    cronKapaliMi: () => false,
    etebligatCronCalisiyor: false,
    etebligatCronLimitLog: 0,
    gunlukBugunStr: () => '2026-12-06',
    gibLimitBeklemeKaldi: () => 0,
    gibLimitAsimiMi: text => /istek\s*limiti\s*asild/i.test(text),
    gibLimitIsaretle: () => {},
    elleBekleyen: 0,
    ISLER: { 'vergi-etebligat-sorgula': async () => result },
    kuyruktaCalistir: async (_name, action) => action(),
    etebligatOtomatikGonder: async () => {},
    AbortSignal,
    setTimeout: callback => callback(),
    fetch: async (_url, options) => {
      if (options.method === 'PATCH') {
        calls.push(JSON.parse(options.body))
        return { json: async () => ({ yeniler: [] }) }
      }
      return { ok: true, json: async () => ({ planlar: [{ id: 1, client_id: 1, dvs_username: 'test', dvs_password: 'test', aktif: true, gunler: [new Date().getDay()], saat: '00:00' }] }) }
    }
  })
  vm.runInContext(source.slice(validatorStart, validatorEnd) + '\n' + source.slice(cronStart, cronEnd), context)
  await context.etebligatCronKontrol()
  return { calls, logs }
}

;(async () => {
  const valid = { girisOk: true, toplam: 1, tebligatlar: [{ belgeNo: 'test' }], sayac: { baslangic: 1, bitis: 1, toplam: 1 }, indirilenler: {} }
  const success = await run(valid)
  assert.equal(success.calls.length, 1)
  assert.equal(success.calls[0].hata, '')
  assert.equal(success.calls[0].tebligatlar.length, 1)
  const invalid = await run({ ...valid, sayac: { baslangic: 1, bitis: 1, toplam: 2 }, url: 'private-session-marker', text: 'private-content-marker' })
  assert.equal(invalid.calls[0].hata, 'Sorgu sonucu dogrulanamadi')
  assert.deepEqual(invalid.calls[0].tebligatlar, [])
  assert.ok(!invalid.logs.join(' ').includes('private-session-marker'))
  assert.ok(!invalid.logs.join(' ').includes('private-content-marker'))
  const limit = await run({ error: 'GIB servis istek limiti asildi', url: 'private-session-marker' })
  assert.equal(limit.calls[0].hata, 'GIB istek limiti asildi')
  assert.ok(!limit.logs.join(' ').includes('private-session-marker'))
  console.log('e-Tebligat cron çalışma ve güvenli hata testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
