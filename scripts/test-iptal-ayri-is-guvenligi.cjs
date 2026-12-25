const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const { assertNoOpenLucaTracking } = require('../gib-yardimci-sunucu/invoice-cancellation')

const page = (visible, url = 'https://auygs.luca.com.tr/Luca/luca.do') => ({
  url: () => url,
  frames: () => [{ evaluate: async () => visible }]
})

async function cancellationSender(responses, timeout = 60000) {
  const source = fs.readFileSync('src/utils/gibOdemeHelper.js', 'utf8')
  const start = source.indexOf('async function sunucuyaIsGonder(')
  const end = source.indexOf('export async function yardimciIsYerel(', start)
  assert.ok(start >= 0 && end > start)
  let requests = 0
  const sandbox = {
    yardimciFetch: async () => {
      requests++
      const next = responses.shift()
      if (next instanceof Error) throw next
      if (!next) throw new Error('Beklenmeyen istek')
      return { status: next.status, json: async () => next.body }
    },
    sunucuZorunluBasliklar: () => ({}),
    sunucuBeklemede: () => false,
    sunucuHataTemizle: () => {},
    sunucuHataIsaretle: () => {},
    AbortSignal,
    setTimeout: callback => setImmediate(callback),
    SUNUCU_KAPALI_MESAJ: 'sunucu kapalı'
  }
  vm.runInNewContext(source.slice(start, end), sandbox)
  const result = await sandbox.sunucuyaIsGonder('iptal-itiraz-sorgula', {}, timeout, undefined, { yerelYedek: false, devralma: false })
  return { result, requests }
}

;(async () => {
  await assertNoOpenLucaTracking({ pages: async () => [page(false), page(true, 'https://example.test/')] })
  await assert.rejects(assertNoOpenLucaTracking({ pages: async () => [page(true)] }), /paneli açık/)
  await assert.rejects(assertNoOpenLucaTracking({ pages: async () => [{ url: () => 'https://luca.com.tr/', frames: () => [{ evaluate: async () => { throw new Error('okunamadı') } }] }] }), /okunamadı/)
  const source = fs.readFileSync('gib-yardimci-sunucu/index.js', 'utf8')
  assert.match(source, /sadeceIptalKontrolu\) await require\("\.\/invoice-cancellation"\)\.assertNoOpenLucaTracking\(browser\)/)
  assert.match(source, /CALISAN_EFATURA_IS_TURU = p\.sadeceIptalKontrolu \? "iptal-itiraz-sorgula" : "efatura-sorgula"/)
  assert.match(source, /CALISAN_EFATURA_IS_TURU === "iptal-itiraz-sorgula"/)
  assert.doesNotMatch(source, /IS_SONUCLARI\.get\(CALISAN_EFATURA_IS_ID\)\?\.is/)

  for (const response of [new Error('ağ hatası'), { status: 503, body: { success: false } }]) {
    const { result, requests } = await cancellationSender([response])
    assert.equal(requests, 1)
    assert.equal(result.ok, false)
    assert.match(result.reason, /devam ediyor olabilir/)
  }
  const rejected = await cancellationSender([{ status: 400, body: { success: false, error: 'Reddedildi' } }])
  assert.equal(rejected.result.baslamadi, true)
  assert.equal(rejected.requests, 1)
  const lost = await cancellationSender([{ status: 200, body: { success: true, isId: 'is_123_abc' } }, { status: 404, body: {} }])
  assert.match(lost.result.reason, /devam ediyor olabilir/)
  assert.equal(lost.requests, 2)
  const timedOut = await cancellationSender([{ status: 200, body: { success: true, isId: 'is_123_abc' } }], 0)
  assert.match(timedOut.result.reason, /devam ediyor olabilir/)
  assert.equal(timedOut.requests, 1)
  console.log('PASS: İptal kontrolü açık panelde başlamaz; belirsiz başlatma ve zaman aşımı yeniden sorgulanmaz.')
})().catch(error => { console.error(error); process.exitCode = 1 })
