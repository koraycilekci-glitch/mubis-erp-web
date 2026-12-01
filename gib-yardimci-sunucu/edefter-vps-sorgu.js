'use strict'

const { edefterOturumuOlustur } = require('./edefter-oturum')
const { edefterSorgusuYurut } = require('./edefter-sorgu-yurut')

async function edefterVpsSorgula(parametreler, bagimliliklar) {
  const p = parametreler || {}
  const { tarayiciAl, dvsGirisYap, iptalKontrol = () => false, ilerleme = () => {}, bekle } = bagimliliklar || {}
  const yil = Number(p.yil)
  const aylar = [...new Set((p.aylar || []).map(Number))].filter(ay => Number.isInteger(ay) && ay >= 1 && ay <= 12).sort((a, b) => a - b)
  const musteriler = Array.isArray(p.musteriler) ? p.musteriler : []
  if (!Number.isInteger(yil) || yil < 2020 || yil > 2100) throw new Error('Geçerli bir defter yılı seçin.')
  if (!aylar.length) throw new Error('Sorgulanacak en az bir ay seçin.')
  if (!p.musteri || !musteriler.length) throw new Error('Sorgulanacak müşteri bilgisi eksik.')
  if (!String(p.kullaniciKodu || '').trim() || !String(p.parola || '').trim()) {
    throw new Error('Müşterinin Dijital Vergi Dairesi kullanıcı adı ve parolası kayıtlı değil.')
  }
  if (typeof tarayiciAl !== 'function' || typeof dvsGirisYap !== 'function') throw new Error('VPS tarayıcı bağlantısı yapılandırılmadı.')

  const browser = await tarayiciAl()
  if (!browser) throw new Error('VPS Chrome oturumu başlatılamadı.')
  return edefterSorgusuYurut({
    browser,
    oturumOlustur: context => edefterOturumuOlustur({
      context,
      dvsGirisYap: async sayfa => dvsGirisYap(sayfa, p.kullaniciKodu, p.parola),
      bekle,
    }),
    musteriId: p.musteri.id,
    musteriler,
    yil,
    aylar,
    iptalKontrol,
    ilerleme,
  })
}

module.exports = { edefterVpsSorgula }
