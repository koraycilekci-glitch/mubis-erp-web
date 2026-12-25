'use strict'

function normalize(value) {
  return String(value ?? '').trim().toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/\s+/g, ' ')
}

function hacizListesiniCoz(tur, gorunum) {
  if (!['arac', 'banka'].includes(tur)) throw new Error('Geçersiz haciz türü.')
  const baslik = tur === 'arac' ? 'araclara uygulanan elektronik hacizler' : 'banka hesaplarina uygulanan elektronik hacizler'
  if (!gorunum || gorunum.sayfaTamamlandi !== true || normalize(gorunum.baslik) !== baslik || !Array.isArray(gorunum.sutunlar) || !Array.isArray(gorunum.satirlar)) throw new Error('Haciz listesi doğrulanamadı.')
  const sutunlar = gorunum.sutunlar.map(normalize)
  const gerekenler = ['vergi dairesi adi', 'haciz bildirisi no', 'haciz bildirisi tutari (tl)', 'detay']
  if (tur === 'banka') gerekenler.push('haciz durumu')
  const indeksler = Object.fromEntries(gerekenler.map(ad => [ad, sutunlar.reduce((bulunan, deger, indeks) => deger === ad ? [...bulunan, indeks] : bulunan, [])]))
  if (gerekenler.some(ad => indeksler[ad].length !== 1)) throw new Error('Haciz listesi sütunları doğrulanamadı.')
  const sayac = normalize(gorunum.sayacMetni).match(/^toplam\s+(\d+)\s+kayit(?:\s+bulunmaktadir)?[.!]?$/)
  if (!sayac) throw new Error('Haciz listesi toplamı doğrulanamadı.')
  const toplam = Number(sayac[1])
  if (!Number.isSafeInteger(toplam) || toplam !== gorunum.satirlar.length) throw new Error('Haciz listesinin tamamı doğrulanamadı.')
  if (!toplam && gorunum.bosDogrulandi !== true) throw new Error('Boş haciz sonucu doğrulanamadı.')
  const bildiriler = new Set()
  const kayitlar = gorunum.satirlar.map(satir => {
    if (!satir || !Array.isArray(satir.hucreler) || satir.hucreler.length !== sutunlar.length || satir.detayErisilebilir !== true) throw new Error('Haciz bildirisi satırı doğrulanamadı.')
    const hucre = ad => String(satir.hucreler[indeksler[ad][0]] ?? '').trim()
    const vergiDairesi = hucre('vergi dairesi adi')
    const bildiriNo = hucre('haciz bildirisi no')
    const tutar = hucre('haciz bildirisi tutari (tl)')
    const durum = tur === 'banka' ? hucre('haciz durumu') : ''
    if (!vergiDairesi || !bildiriNo || !tutar || (tur === 'banka' && !durum) || bildiriler.has(bildiriNo)) throw new Error('Haciz bildirisi eksik veya yinelenmiş.')
    bildiriler.add(bildiriNo)
    return { vergiDairesi, bildiriNo, tutar, durum }
  })
  return { tur, toplam, kayitlar, bosDogrulandi: toplam === 0 }
}

module.exports = { hacizListesiniCoz }
