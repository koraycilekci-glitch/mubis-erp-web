'use strict'

const { edefterKimliginiDogrula, edefterTercihiniOku } = require('./edefter-dogrulama')
const { edefterAyiniTopla } = require('./edefter-paket-topla')

async function edefterSorgusuYurut({ browser, oturumOlustur, musteriId, musteriler, yil, aylar, iptalKontrol = () => false }) {
  if (!browser || typeof browser.createIncognitoBrowserContext !== 'function' || typeof oturumOlustur !== 'function') throw new Error('Yalıtılmış e-Defter oturumu kullanılamıyor.')
  if (!Array.isArray(musteriler) || musteriId == null || !String(musteriId).trim()) throw new Error('Müşteri seçimi doğrulanamadı.')
  const eslesenler = musteriler.filter(musteri => String(musteri.id) === String(musteriId))
  if (eslesenler.length !== 1) throw new Error('Müşteri seçimi tekil doğrulanamadı.')
  if (!Number.isInteger(yil) || yil < 2000 || yil > 2099 || !Array.isArray(aylar) || aylar.length < 1 || aylar.length > 12 || new Set(aylar).size !== aylar.length || aylar.some(ay => !Number.isInteger(ay) || ay < 1 || ay > 12)) throw new Error('Yıl veya ay seçimi geçersiz.')
  if (typeof iptalKontrol !== 'function') throw new Error('Durdurma kontrolü geçersiz.')
  const kontrol = () => { if (iptalKontrol()) throw new Error('e-Defter sorgusu durduruldu.') }
  kontrol()
  const context = await browser.createIncognitoBrowserContext()
  try {
    kontrol()
    const oturum = await oturumOlustur(context)
    if (!oturum || typeof oturum.girisYap !== 'function' || typeof oturum.profilOku !== 'function' || typeof oturum.paketSayfasiniAc !== 'function') throw new Error('e-Defter oturum sürücüsü eksik.')
    const portalKimlik = await oturum.girisYap()
    kontrol()
    const profil = await oturum.profilOku()
    kontrol()
    const kimlik = edefterKimliginiDogrula({ portalKimlik, profilKimlik: profil?.identity, musteri: eslesenler[0], musteriler })
    const tercih = edefterTercihiniOku(profil, kimlik)
    const sonuclar = []
    let durduruldu = false
    for (const ay of [...aylar].sort((sol, sag) => sol - sag)) {
      if (iptalKontrol()) { durduruldu = true; break }
      try {
        const surucu = await oturum.paketSayfasiniAc()
        kontrol()
        const sonuc = await edefterAyiniTopla({ surucu, kimlik, yil, ay, iptalKontrol })
        kontrol()
        sonuclar.push({ ay, ...sonuc, sorgulamaZamani: new Date().toISOString() })
      } catch {
        if (iptalKontrol()) { durduruldu = true; break }
        sonuclar.push({ ay, durum: 'kontrol-edilmedi', aciklama: 'GİB paket sorgusu doğrulanamadı.', sorgulamaZamani: new Date().toISOString() })
      }
    }
    return { musteriId: eslesenler[0].id, yil, tercih, sonuclar, durduruldu }
  } finally {
    await context.close()
  }
}

module.exports = { edefterSorgusuYurut }
