'use strict'

function normalize(metin) {
  return String(metin ?? '').trim().toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/\s+/g, ' ')
}

function hacizDurumu(durum, kaldirmaTarihi) {
  const tarih = normalize(kaldirmaTarihi)
  // GİB, kaldırma tarihi alanına "KALDIRILMADI" (veya "KALDIRILDI") metni
  // yazabiliyor; bu bir tarih değildir.
  if (/^kaldirilmadi\b/.test(tarih)) return 'aktif'
  if (/^kaldirildi\b/.test(tarih)) return 'kaldirildi'
  if (tarih && !/^(?:-|yok|yoktur|bulunmuyor)$/.test(tarih)) {
    const yerel = tarih.match(/^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/)
    const iso = tarih.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/)
    if (!yerel && !iso) return 'bilinmiyor'
    const yil = Number(yerel ? yerel[3] : iso[1])
    const ay = Number(yerel ? yerel[2] : iso[2])
    const gun = Number(yerel ? yerel[1] : iso[3])
    const kaldirma = new Date(Date.UTC(yil, ay - 1, gun))
    const bugun = new Date().toISOString().slice(0, 10)
    if (yil < 1900 || yil > 2100 || kaldirma.getUTCFullYear() !== yil || kaldirma.getUTCMonth() !== ay - 1 || kaldirma.getUTCDate() !== gun || kaldirma.toISOString().slice(0, 10) > bugun) return 'bilinmiyor'
    return 'kaldirildi'
  }
  const metin = normalize(durum)
  if (/\bkaldiril(?:di|mistir|mis|an)\b|aktif haciz kaydi bulunmuyor|aktif haciz bulunmuyor/.test(metin)) return 'kaldirildi'
  if (/\bhaciz tatbik edilmistir\b/.test(metin) || /\bhaciz uygulanmistir\b/.test(metin) || metin === 'aktif') return 'aktif'
  return 'bilinmiyor'
}

function hacizSonucunuDogrula(tur, sonuc) {
  if (!['arac', 'banka'].includes(tur)) throw new Error('Geçersiz haciz türü.')
  if (!sonuc || sonuc.tur !== tur || sonuc.dogrulandi !== true || sonuc.kimlikDogrulandi !== true || !Array.isArray(sonuc.kayitlar)) throw new Error('Haciz listesi veya mükellef kimliği doğrulanamadı.')
  if (!Number.isSafeInteger(sonuc.toplam) || sonuc.toplam < 0 || sonuc.toplam !== sonuc.kayitlar.length) throw new Error('Haciz listesinin tamamı doğrulanamadı.')
  if (!sonuc.kayitlar.length && sonuc.bosDogrulandi !== true) throw new Error('Boş haciz sonucu doğrulanamadı.')
  const bildiriler = new Set()
  const kayitlar = sonuc.kayitlar.map(kayit => {
    const bildiriNo = String(kayit?.bildiriNo || '').trim()
    if (!bildiriNo || !String(kayit?.vergiDairesi || '').trim() || !String(kayit?.tutar || '').trim()) throw new Error('Haciz bildirisi eksik.')
    if (bildiriler.has(bildiriNo)) throw new Error('Haciz bildiri numarası yineleniyor.')
    if (!Array.isArray(kayit.detaylar) || !kayit.detaylar.length) throw new Error('Haciz bildirisi detayı doğrulanamadı.')
    bildiriler.add(bildiriNo)
    const detaylar = kayit.detaylar.map(detay => {
      if (!detay || typeof detay !== 'object' || Array.isArray(detay) || !String(detay.bildiriNo || '').trim() || String(detay.bildiriNo).trim() !== bildiriNo) throw new Error('Haciz detayının bildiri kimliği doğrulanamadı.')
      return { ...detay, durumSinifi: hacizDurumu(detay.durum || kayit.durum, detay.kaldirmaTarihi) }
    })
    return { ...kayit, bildiriNo, detaylar }
  })
  return { tur, kayitlar, toplam: kayitlar.length, bosDogrulandi: kayitlar.length === 0 }
}

module.exports = { hacizDurumu, hacizSonucunuDogrula }
