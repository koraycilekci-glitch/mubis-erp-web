'use strict'

const temizle = value => String(value ?? '').replace(/\s+/g, ' ').trim()
const katla = value => temizle(value).toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i')
const kimlikGecerli = value => /^\d{10,11}$/.test(value)

function edefterKimliginiDogrula({ portalKimlik, profilKimlik, musteri, musteriler }) {
  const portal = temizle(portalKimlik)
  const profil = temizle(profilKimlik)
  if (musteri?.id == null || !temizle(musteri.id)) throw new Error('Seçilen müşteri doğrulanamadı.')
  if (!kimlikGecerli(portal) || !kimlikGecerli(profil)) throw new Error('GİB veya e-Defter oturum kimliği okunamadı.')
  const kayitli = [...new Set([musteri?.vkn, musteri?.taxNo, musteri?.tc].map(temizle).filter(kimlikGecerli))]
  if (!kayitli.includes(portal) || !kayitli.includes(profil)) throw new Error('GİB oturumu seçilen müşterinin kimlik bilgileriyle eşleşmiyor.')
  if (!Array.isArray(musteriler)) throw new Error('Müşteri kimliklerinin tekilliği doğrulanamadı.')
  if (musteriler.some(diger => String(diger.id) !== String(musteri?.id) && [diger.vkn, diger.taxNo, diger.tc].map(temizle).some(kimlik => kimlik && (kimlik === portal || kimlik === profil)))) {
    throw new Error('GİB kimliği birden fazla müşteriyle eşleşiyor.')
  }
  return profil
}

function edefterTercihiniOku(profil, kimlik) {
  if (!kimlikGecerli(kimlik) || temizle(profil?.identity) !== kimlik) throw new Error('e-Defter profil kimliği doğrulanamadı.')
  const deger = katla(profil?.value)
  if (deger === 'aylik') return 'aylik'
  if (deger === 'uc aylik') return '3aylik'
  throw new Error('GİB paket yükleme dönem tercihi okunamadı.')
}

function paketZamani(value) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(temizle(value))
  if (!match) return null
  const [, gun, ay, yil, saat, dakika, saniye] = match
  const tarih = new Date(Date.UTC(+yil, +ay - 1, +gun, +saat, +dakika, +saniye))
  if (tarih.getUTCFullYear() !== +yil || tarih.getUTCMonth() !== +ay - 1 || tarih.getUTCDate() !== +gun || tarih.getUTCHours() !== +saat || tarih.getUTCMinutes() !== +dakika || tarih.getUTCSeconds() !== +saniye) return null
  return tarih.getTime()
}

function edefterPaketSonucu(snapshot, { kimlik, yil, ay }) {
  if (!kimlikGecerli(kimlik) || !Number.isInteger(yil) || yil < 2000 || yil > 2099 || !Number.isInteger(ay) || ay < 1 || ay > 12) throw new Error('Geçersiz müşteri veya dönem.')
  const donem = `${String(ay).padStart(2, '0')}/${yil}`
  if (snapshot?.identity !== kimlik || snapshot?.period !== donem || snapshot?.kind !== 'Defter' || snapshot?.queryVerified !== true || snapshot?.paginationComplete !== true || !Array.isArray(snapshot?.rows)) {
    throw new Error('GİB paket sorgusunun kimliği, dönemi veya sayfa kapsamı doğrulanamadı.')
  }
  if (snapshot.rows.length === 0) {
    if (snapshot.emptyVerified !== true) throw new Error('Boş paket listesi doğrulanamadı.')
    return { durum: 'gonderilmedi', paketSayisi: 0, aciklama: 'Seçilen ayın tamamlanan paket sorgusunda paket bulunamadı.' }
  }
  const tipler = { KB: 'buyuk defter berati', Y: 'yevmiye defteri', YB: 'yevmiye berati', K: 'buyuk defter' }
  const islemler = new Set()
  const sonDenemeler = new Map()
  for (const satir of snapshot.rows) {
    const ad = temizle(satir?.packageName)
    const eslesme = /^(\d{10,11})-(\d{4})(\d{2})-(KB|YB|Y|K)-(\d+)$/.exec(ad)
    if (!eslesme || eslesme[1] !== kimlik || Number(eslesme[2]) !== yil || Number(eslesme[3]) !== ay || katla(satir.documentType) !== tipler[eslesme[4]]) throw new Error('Paket adı, belge türü, müşteri veya dönem doğrulanamadı.')
    const islem = temizle(satir.operationNo)
    const tarih = paketZamani(satir.uploadedAt)
    if (!islem || tarih === null || islemler.has(`${ad}|${islem}`)) throw new Error('Paket işlem numarası, yükleme zamanı veya sayfalama doğrulanamadı.')
    islemler.add(`${ad}|${islem}`)
    const durum = katla(satir.status)
    const sonuc = durum === 'basarili' ? 'basarili' : ['basarisiz', 'hatali', 'hata'].includes(durum) ? 'hatali' : 'belirsiz'
    const onceki = sonDenemeler.get(ad)
    if (!onceki || tarih > onceki.tarih) sonDenemeler.set(ad, { tarih, sonuc })
    else if (tarih === onceki.tarih && sonuc !== onceki.sonuc) sonDenemeler.set(ad, { tarih, sonuc: 'belirsiz' })
  }
  const durumlar = [...sonDenemeler.values()].map(deneme => deneme.sonuc)
  // 2.8.377: tum paketlerin son denemesi basarili ise durum "gonderildi".
  // Eski kod bu durumu da "kontrol-edilmedi" yapiyordu; arayuz bu yuzden
  // paketleri basariyla okundugu halde "Kontrol edilmedi" gosteriyordu.
  const durum = durumlar.includes('belirsiz')
    ? 'kontrol-edilmedi'
    : durumlar.includes('hatali')
      ? 'paket-hatasi'
      : durumlar.length > 0 && durumlar.every(sonuc => sonuc === 'basarili')
        ? 'gonderildi'
        : 'kontrol-edilmedi'
  return { durum, paketSayisi: sonDenemeler.size, aciklama: 'Sonuç listelenen paketlerin son durumudur; beklenen tüm defter ve parçaların eksiksizliğini doğrulamaz.' }
}

module.exports = { edefterKimliginiDogrula, edefterTercihiniOku, edefterPaketSonucu }
