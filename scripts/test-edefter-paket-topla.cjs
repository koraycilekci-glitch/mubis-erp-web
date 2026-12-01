const assert = require('node:assert/strict')
const { edefterAyiniTopla } = require('../gib-yardimci-sunucu/edefter-paket-topla')

const kimlik = '1234567890'
const hesap = { kimlik, yil: 2026, ay: 10 }
const satir = index => ({ packageName: `${kimlik}-202610-Y-${index}`, operationNo: String(index), documentType: 'Yevmiye Defteri', uploadedAt: '01/11/2026 12:00:00', status: 'Başarılı' })
const sayfa = (index, hasNext) => ({ identity: kimlik, period: '10/2026', kind: 'Defter', page: index, responseStatus: 200, responseId: `yanit-${index}`, settled: true, hasNext, rows: [satir(index)] })
const surucu = sayfalar => {
  let index = 0
  return {
    donemSec: async donem => assert.equal(donem, '10/2026'),
    sorgula: async () => {},
    oku: async () => sayfalar[index],
    sonraki: async () => { index++ }
  }
}
async function main() {
  const sonuc = await edefterAyiniTopla({ ...hesap, surucu: surucu([sayfa(1, true), sayfa(2, false)]) })
  assert.equal(sonuc.durum, 'kontrol-edilmedi')
  assert.equal(sonuc.paketSayisi, 2)
  const bos = { ...sayfa(1, false), rows: [], emptyVerified: true }
  assert.equal((await edefterAyiniTopla({ ...hesap, surucu: surucu([bos]) })).durum, 'gonderilmedi')
  for (const hatali of [
    { ...bos, emptyVerified: false },
    { ...bos, hasNext: true },
    { ...sayfa(1, false), identity: '9999999999' },
    { ...sayfa(1, false), period: '09/2026' },
    { ...sayfa(1, false), responseStatus: 500 },
    { ...sayfa(1, false), settled: false },
    { ...sayfa(1, false), hasNext: undefined },
  ]) await assert.rejects(edefterAyiniTopla({ ...hesap, surucu: surucu([hatali]) }))
  await assert.rejects(edefterAyiniTopla({ ...hesap, surucu: surucu([sayfa(1, true), { ...sayfa(2, false), responseId: 'yanit-1' }]) }), /yanıtı/)
  await assert.rejects(edefterAyiniTopla({ ...hesap, surucu: surucu([sayfa(1, false)]), iptalKontrol: () => true }), /durduruldu/)
  console.log('e-Defter kapsam, sayfalama ve durdurma kontrolleri başarılı.')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
