const assert = require('node:assert/strict')
const { edefterPaketSurucusu } = require('../gib-yardimci-sunucu/edefter-paket-surucusu')

function kur({ status = 200, responseUrl = 'https://edefter.gib.gov.tr/api/v1/edefter/paket/EDEFTER_PAKET_LISTESI_GETIR', donenDonem = '01/2026', mutation = 1 } = {}) {
  let sayfa = 1
  let okuma = 0
  const page = {
    async evaluate(fn, { islem }) {
      if (islem === 'hazir' || islem === 'donem-sec') return true
      if (islem === 'sonraki') sayfa++
      if (islem !== 'oku') return true
      okuma++
      return { period: donenDonem, kind: 'Defter', rows: [], page: sayfa, hasNext: sayfa === 1, emptyVerified: false, mutations: mutation }
    },
    async waitForResponse(kosul) {
      const cevap = { url: () => responseUrl, status: () => status, finished: async () => null }
      if (!kosul(cevap)) throw new Error('yanıt bulunamadı')
      return cevap
    },
  }
  return { surucu: edefterPaketSurucusu({ page, kimlik: '1234567890', bekle: async () => {} }), okumaSayisi: () => okuma }
}

async function main() {
  const basarili = kur()
  await basarili.surucu.donemSec('01/2026')
  await assert.rejects(basarili.surucu.oku(), /yanıtı alınmadı/)
  await basarili.surucu.sorgula()
  const ilk = await basarili.surucu.oku()
  assert.equal(ilk.page, 1)
  assert.equal(ilk.responseId, '1')
  await basarili.surucu.sonraki()
  const ikinci = await basarili.surucu.oku()
  assert.equal(ikinci.page, 2)
  assert.equal(ikinci.responseId, '2')
  await basarili.surucu.donemSec('02/2026')
  await assert.rejects(basarili.surucu.oku(), /yanıtı alınmadı/)

  const hata = kur({ status: 500 })
  await hata.surucu.donemSec('01/2026')
  await assert.rejects(hata.surucu.sorgula(), /tamamlanmadı/)
  await assert.rejects(hata.surucu.oku(), /yanıtı alınmadı/)

  const yabanci = kur({ responseUrl: 'https://example.com/api/v1/edefter/paket/EDEFTER_PAKET_LISTESI_GETIR' })
  await yabanci.surucu.donemSec('01/2026')
  await assert.rejects(yabanci.surucu.sorgula(), /yanıt bulunamadı/)

  const eski = kur({ donenDonem: '12/2025' })
  await eski.surucu.donemSec('01/2026')
  await eski.surucu.sorgula()
  await assert.rejects(eski.surucu.oku(), /doğrulanamadı/)
  assert.equal(eski.okumaSayisi(), 120)

  const sabit = kur({ mutation: 0 })
  await sabit.surucu.donemSec('01/2026')
  await sabit.surucu.sorgula()
  await assert.rejects(sabit.surucu.oku(), /doğrulanamadı/)
  console.log('e-Defter ağ yanıtı, sayfalama ve eski sonuç kontrolleri başarılı.')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
