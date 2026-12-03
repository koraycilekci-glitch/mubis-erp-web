'use strict'

const { edefterPaketSonucu } = require('./edefter-dogrulama')

async function edefterAyiniTopla({ surucu, kimlik, yil, ay, iptalKontrol = () => false }) {
  if (!surucu || typeof surucu.donemSec !== 'function' || typeof surucu.sorgula !== 'function' || typeof surucu.oku !== 'function' || typeof surucu.sonraki !== 'function') throw new Error('GİB paket sorgusu sürücüsü eksik.')
  if (!/^\d{10,11}$/.test(kimlik || '') || !Number.isInteger(yil) || yil < 2000 || yil > 2099 || !Number.isInteger(ay) || ay < 1 || ay > 12) throw new Error('Geçersiz müşteri veya dönem.')
  const kontrol = () => { if (iptalKontrol()) throw new Error('e-Defter sorgusu durduruldu.') }
  const donem = `${String(ay).padStart(2, '0')}/${yil}`
  kontrol()
  await surucu.donemSec(donem)
  kontrol()
  await surucu.sorgula()
  const satirlar = []
  const cevaplar = new Set()
  let bosDogrulandi = false
  const sayfaOzeti = []
  for (let sayfa = 1; sayfa <= 1000; sayfa++) {
    kontrol()
    const sonuc = await surucu.oku({ donem, sayfa })
    kontrol()
    if (sonuc?.identity !== kimlik || sonuc?.period !== donem || sonuc?.kind !== 'Defter' || sonuc?.page !== sayfa || sonuc?.responseStatus !== 200 || typeof sonuc?.responseId !== 'string' || !sonuc.responseId || cevaplar.has(sonuc.responseId) || sonuc?.settled !== true || typeof sonuc?.hasNext !== 'boolean' || !Array.isArray(sonuc?.rows)) {
      // 2.8.374: hangi alanin uymadigini logla (sessiz "kontrol-edilmedi" yerine).
      console.log('[e-Defter paket okuma uyumsuz]', JSON.stringify({
        beklenen: { kimlik, donem, sayfa },
        gelen: sonuc ? {
          identity: sonuc.identity, period: sonuc.period, kind: sonuc.kind, page: sonuc.page,
          responseStatus: sonuc.responseStatus, responseIdVar: !!sonuc.responseId,
          settled: sonuc.settled, hasNext: sonuc.hasNext, satir: Array.isArray(sonuc.rows) ? sonuc.rows.length : null,
          emptyVerified: sonuc.emptyVerified, mutations: sonuc.mutations,
        } : null
      }))
      throw new Error('GİB paket yanıtı veya sayfa kapsamı doğrulanamadı.')
    }
    cevaplar.add(sonuc.responseId)
    sayfaOzeti.push({ sayfa, satir: sonuc.rows.length, hasNext: sonuc.hasNext, emptyVerified: sonuc.emptyVerified, mutations: sonuc.mutations })
    if (!sonuc.rows.length) {
      if (sayfa !== 1 || sonuc.emptyVerified !== true || sonuc.hasNext) throw new Error('Boş paket listesi doğrulanamadı.')
      bosDogrulandi = true
    }
    satirlar.push(...sonuc.rows)
    if (!sonuc.hasNext) {
      // 2.8.376: donem basina okuma ozeti (bos sonuclarin gercekten bos
      // oldugunu kanitlamak icin: kac sayfa, kac satir, mutation sayisi).
      console.log('[e-Defter paket ozet]', JSON.stringify({ donem, sayfaOzeti, toplamSatir: satirlar.length }))
      const snapshot = { identity: kimlik, period: donem, kind: 'Defter', queryVerified: true, paginationComplete: true, emptyVerified: bosDogrulandi, rows: satirlar }
      return edefterPaketSonucu(snapshot, { kimlik, yil, ay })
    }
    kontrol()
    await surucu.sonraki()
  }
  throw new Error('GİB paket sayfa sınırı aşıldı.')
}

module.exports = { edefterAyiniTopla }
