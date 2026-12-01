'use strict'

const { dvsEdefterGecis, edefterProfilOku } = require('./edefter-dvs-portal')
const { edefterPaketSurucusu } = require('./edefter-paket-surucusu')

function edefterOturumuOlustur({ context, dvsGirisYap, iptalKontrol = () => false, bekle = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  if (!context || typeof context.newPage !== 'function' || typeof context.pages !== 'function' || typeof dvsGirisYap !== 'function' || typeof iptalKontrol !== 'function') throw new Error('DVS oturum sürücüsü doğrulanamadı.')
  let dvsSayfasi = null
  let defterSayfasi = null
  let kimlik = ''
  const kontrol = () => { if (iptalKontrol()) throw new Error('e-Defter sorgusu durduruldu.') }
  const defterKaynakli = sayfa => {
    try { return new URL(sayfa.url()).origin === 'https://edefter.gib.gov.tr' } catch { return false }
  }
  const adresiAc = async yol => {
    kontrol()
    if (!defterSayfasi || !defterKaynakli(defterSayfasi)) throw new Error('e-Defter oturumu doğrulanamadı.')
    await defterSayfasi.goto(`https://edefter.gib.gov.tr${yol}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
    kontrol()
    const adres = new URL(defterSayfasi.url())
    if (adres.origin !== 'https://edefter.gib.gov.tr' || adres.pathname !== yol) throw new Error('e-Defter sayfasına geçiş doğrulanamadı.')
  }
  return {
    async girisYap() {
      kontrol()
      dvsSayfasi = await context.newPage()
      await dvsSayfasi.goto('https://dijital.gib.gov.tr/portal/login', { waitUntil: 'domcontentloaded', timeout: 30000 })
      kontrol()
      kimlik = String(await dvsGirisYap(dvsSayfasi) || '').trim()
      if (!/^\d{10,11}$/.test(kimlik)) throw new Error('DVS mükellef kimliği doğrulanamadı.')
      let gecisBekliyor = 0
      for (let deneme = 0; deneme < 80; deneme++) {
        kontrol()
        const defterSayfalari = (await context.pages()).filter(defterKaynakli)
        if (defterSayfalari.length > 1) throw new Error('e-Defter oturumu tekil doğrulanamadı.')
        if (defterSayfalari.length === 1) { defterSayfasi = defterSayfalari[0]; return kimlik }
        let adres
        try { adres = new URL(dvsSayfasi.url()) } catch { throw new Error('DVS oturumu doğrulanamadı.') }
        if (adres.origin !== 'https://dijital.gib.gov.tr') throw new Error('DVS yönlendirmesi doğrulanamadı.')
        if (gecisBekliyor > 0) gecisBekliyor--
        else {
          const asama = await dvsSayfasi.evaluate(dvsEdefterGecis)
          if (asama !== 'bekleniyor') gecisBekliyor = 3
        }
        await bekle(500)
      }
      throw new Error('DVS üzerinden e-Defter geçişi tamamlanmadı.')
    },
    async profilOku() {
      await adresiAc('/default/user-profile')
      for (let deneme = 0; deneme < 40; deneme++) {
        kontrol()
        try { return await defterSayfasi.evaluate(edefterProfilOku) } catch { await bekle(500) }
      }
      throw new Error('e-Defter profili okunamadı.')
    },
    async paketSayfasiniAc() {
      await adresiAc('/default/list-package')
      return edefterPaketSurucusu({ page: defterSayfasi, kimlik, iptalKontrol, bekle })
    },
  }
}

module.exports = { edefterOturumuOlustur }
