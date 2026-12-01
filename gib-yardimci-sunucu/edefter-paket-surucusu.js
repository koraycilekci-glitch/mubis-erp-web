'use strict'

const { edefterPaketDom } = require('./edefter-paket-dom')

function edefterPaketSurucusu({ page, kimlik, iptalKontrol = () => false, bekle = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  if (!page || typeof page.evaluate !== 'function' || typeof page.waitForResponse !== 'function' || !/^\d{10,11}$/.test(kimlik) || typeof iptalKontrol !== 'function') throw new Error('Paket sorgusu sürücüsü doğrulanamadı.')
  let donem = ''
  let cevapNo = 0
  let gecerliCevap = false
  let beklenenSayfa = 1
  const kontrol = () => { if (iptalKontrol()) throw new Error('e-Defter sorgusu durduruldu.') }
  const calistir = (islem, seciliDonem = donem) => page.evaluate(edefterPaketDom, { islem, donem: seciliDonem })
  const cevapBekle = () => page.waitForResponse(response => {
    try {
      const adres = new URL(response.url())
      return adres.origin === 'https://edefter.gib.gov.tr' && adres.pathname === '/api/v1/edefter/paket/EDEFTER_PAKET_LISTESI_GETIR'
    } catch { return false }
  }, { timeout: 30000 })
  const sorguYap = async islem => {
    kontrol()
    gecerliCevap = false
    const [cevap] = await Promise.all([cevapBekle(), calistir(islem)])
    const hata = await cevap.finished()
    if (hata || cevap.status() !== 200) throw new Error('GİB paket yanıtı tamamlanmadı.')
    kontrol()
    cevapNo++
    gecerliCevap = true
  }
  return {
    async donemSec(seciliDonem) {
      if (!/^(0[1-9]|1[0-2])\/20\d{2}$/.test(seciliDonem)) throw new Error('Paket sorgu dönemi geçersiz.')
      donem = seciliDonem
      gecerliCevap = false
      beklenenSayfa = 1
      let hazir = false
      for (let deneme = 0; deneme < 40; deneme++) {
        kontrol()
        try { hazir = await calistir('hazir') } catch { hazir = false }
        if (hazir) break
        await bekle(500)
      }
      if (!hazir) throw new Error('Paket sorgusu hazırlanamadı.')
      await calistir('donem-ac')
      for (let deneme = 0; deneme < 80; deneme++) {
        kontrol()
        if (await calistir('donem-sec')) return
        await bekle(200)
      }
      throw new Error('Paket sorgusu dönemi seçilemedi.')
    },
    async sorgula() { await sorguYap('sorgula') },
    async oku() {
      if (!gecerliCevap) throw new Error('Paket sorgusu yanıtı alınmadı.')
      let onceki = ''
      let tekrar = 0
      for (let deneme = 0; deneme < 120; deneme++) {
        kontrol()
        await bekle(500)
        let okuma
        try { okuma = await calistir('oku') } catch { continue }
        const imza = JSON.stringify(okuma)
        tekrar = imza === onceki ? tekrar + 1 : 0
        onceki = imza
        if (okuma.period === donem && okuma.kind === 'Defter' && okuma.page === beklenenSayfa && (okuma.mutations > 0 || okuma.emptyVerified) && tekrar >= 2) {
          return { ...okuma, identity: kimlik, responseStatus: 200, responseId: String(cevapNo), settled: true }
        }
      }
      throw new Error('Paket listesi veya sayfa kapsamı doğrulanamadı.')
    },
    async sonraki() {
      await sorguYap('sonraki')
      beklenenSayfa++
    },
  }
}

module.exports = { edefterPaketSurucusu }
