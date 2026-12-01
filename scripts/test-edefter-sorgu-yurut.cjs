const assert = require('node:assert/strict')
const { edefterSorgusuYurut } = require('../gib-yardimci-sunucu/edefter-sorgu-yurut')

const kimlik = '1234567890'
const musteri = { id: 1, vkn: kimlik }

function kur({ portalKimlik = kimlik, profilKimlik = kimlik, sayfaHatasi = false, iptalKontrol = () => false } = {}) {
  const durum = { acildi: 0, kapandi: 0, sorgu: 0 }
  const browser = { createIncognitoBrowserContext: async () => { durum.acildi++; return { close: async () => { durum.kapandi++ } } } }
  const oturumOlustur = async () => ({
    girisYap: async () => portalKimlik,
    profilOku: async () => ({ identity: profilKimlik, value: 'Aylık' }),
    paketSayfasiniAc: async () => {
      durum.sorgu++
      if (sayfaHatasi && durum.sorgu === 2) throw new Error('hassas bilgi içerebilecek hata')
      let donem = ''
      return {
        donemSec: async deger => { donem = deger },
        sorgula: async () => {},
        oku: async () => ({ identity: kimlik, period: donem, kind: 'Defter', page: 1, responseStatus: 200, responseId: donem, settled: true, hasNext: false, rows: [], emptyVerified: true }),
        sonraki: async () => { throw new Error('sonraki sayfa olmamalı') },
      }
    },
  })
  return { durum, istek: { browser, oturumOlustur, musteriId: 1, musteriler: [musteri], yil: 2026, aylar: [2, 1], iptalKontrol } }
}

async function main() {
  const basarili = kur({ sayfaHatasi: true })
  const sonuc = await edefterSorgusuYurut(basarili.istek)
  assert.equal(sonuc.tercih, 'aylik')
  assert.deepEqual(sonuc.sonuclar.map(ay => [ay.ay, ay.durum]), [[1, 'gonderilmedi'], [2, 'kontrol-edilmedi']])
  assert.doesNotMatch(JSON.stringify(sonuc), /hassas/)
  assert.deepEqual(basarili.durum, { acildi: 1, kapandi: 1, sorgu: 2 })

  const yanlisKimlik = kur({ profilKimlik: '9999999999' })
  await assert.rejects(edefterSorgusuYurut(yanlisKimlik.istek), /eşleşmiyor/)
  assert.deepEqual(yanlisKimlik.durum, { acildi: 1, kapandi: 1, sorgu: 0 })

  const cakisma = kur()
  cakisma.istek.musteriler.push({ id: 2, vkn: kimlik })
  await assert.rejects(edefterSorgusuYurut(cakisma.istek), /birden fazla/)
  assert.equal(cakisma.durum.kapandi, 1)
  assert.equal(cakisma.durum.sorgu, 0)

  const gecersiz = kur()
  gecersiz.istek.aylar = [1, 1]
  await assert.rejects(edefterSorgusuYurut(gecersiz.istek), /geçersiz/)
  assert.equal(gecersiz.durum.acildi, 0)

  let kontroller = 0
  const durdur = kur({ iptalKontrol: () => ++kontroller >= 4 })
  await assert.rejects(edefterSorgusuYurut(durdur.istek), /durduruldu/)
  assert.equal(durdur.durum.kapandi, 1)
  assert.equal(durdur.durum.sorgu, 0)

  let iptal = false
  const kismi = kur({ iptalKontrol: () => iptal })
  const oturumKur = kismi.istek.oturumOlustur
  kismi.istek.oturumOlustur = async context => {
    const oturum = await oturumKur(context)
    const sayfayiAc = oturum.paketSayfasiniAc
    oturum.paketSayfasiniAc = async () => {
      if (kismi.durum.sorgu === 1) iptal = true
      return sayfayiAc()
    }
    return oturum
  }
  const kismiSonuc = await edefterSorgusuYurut(kismi.istek)
  assert.equal(kismiSonuc.durduruldu, true)
  assert.deepEqual(kismiSonuc.sonuclar.map(sonuc => sonuc.ay), [1])
  assert.equal(kismi.durum.kapandi, 1)
  console.log('e-Defter yalıtılmış sorgu ve kimlik kontrolleri başarılı.')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
