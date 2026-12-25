const assert = require('node:assert/strict')
const { ehacizSorgula } = require('../gib-yardimci-sunucu/ehaciz-sorgu')

const identity = '1234567890'
const layout = tur => ({
  sayfaTamamlandi: true,
  baslik: tur === 'arac' ? 'Araçlara Uygulanan Elektronik Hacizler' : 'Banka Hesaplarına Uygulanan Elektronik Hacizler',
  sutunlar: tur === 'arac' ? ['Vergi Dairesi Adı', 'Haciz Bildirisi No', 'Haciz Bildirisi Tutarı (TL)', 'Detay'] : ['Vergi Dairesi Adı', 'Haciz Bildirisi No', 'Haciz Bildirisi Tutarı (TL)', 'Haciz Durumu', 'Detay'],
  satirlar: tur === 'arac' ? [{ hucreler: ['TEST', 'ARAC-1', '100,00', 'DETAY'], detayErisilebilir: true }] : [{ hucreler: ['TEST', 'BANKA-1', '200,00', 'HACİZ TATBİK EDİLMİŞTİR', 'DETAY'], detayErisilebilir: true }],
  sayacMetni: 'Toplam 1 kayıt'
})
function driver(overrides = {}) {
  const calls = []
  return {
    calls,
    baslat: async () => calls.push('baslat'),
    kimlikOku: async phase => { calls.push(phase); return identity },
    internetVergiDairesiAc: async () => calls.push('yonlendir'),
    turAc: async tur => calls.push(tur),
    listeOku: async tur => layout(tur),
    detayOku: async (_tur, bildiriNo) => [{ bildiriNo, durum: 'HACİZ TATBİK EDİLMİŞTİR' }],
    kapat: async () => calls.push('kapat'),
    ...overrides
  }
}

;(async () => {
  const successDriver = driver()
  const success = await ehacizSorgula({ surucu: successDriver, kimlik: identity })
  assert.equal(success.arac.ok, true)
  assert.equal(success.banka.kayitlar[0].detaylar[0].durumSinifi, 'aktif')
  assert.deepEqual(successDriver.calls, ['baslat', 'dvs', 'yonlendir', 'internet', 'arac', 'banka', 'kapat'])

  const partialDriver = driver({ detayOku: async (tur, no) => tur === 'arac' ? [] : [{ bildiriNo: no, durum: 'aktif' }] })
  const partial = await ehacizSorgula({ surucu: partialDriver, kimlik: identity })
  assert.equal(partial.arac.ok, false)
  assert.equal(partial.banka.ok, true)
  assert.equal(partialDriver.calls.at(-1), 'kapat')

  const mismatchDriver = driver({ kimlikOku: async phase => phase === 'internet' ? '1111111111' : identity })
  await assert.rejects(ehacizSorgula({ surucu: mismatchDriver, kimlik: identity }), /kimliği/)
  assert.equal(mismatchDriver.calls.includes('arac'), false)
  assert.equal(mismatchDriver.calls.at(-1), 'kapat')
  const closeDriver = driver({ kapat: async () => { throw new Error('private error') } })
  await assert.rejects(ehacizSorgula({ surucu: closeDriver, kimlik: identity }), /güvenli biçimde kapatılamadı/)
  await assert.rejects(ehacizSorgula({ surucu: driver(), kimlik: 'invalid' }), /kimliği/)
  console.log('e-Haciz bağımsız tür ve kimlik doğrulama testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
