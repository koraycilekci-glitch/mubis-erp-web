'use strict'

const { hacizSonucunuDogrula } = require('./ehaciz-sonuc')

async function ehacizSonucunuKaydet({ supabase, clientId, tur, sorguBaslangici, sonuc }) {
  const baslangic = new Date(sorguBaslangici)
  const zaman = baslangic.getTime()
  if (!supabase || typeof supabase.rpc !== 'function' || !Number.isSafeInteger(clientId) || clientId <= 0 || !Number.isFinite(zaman) || zaman > Date.now() || zaman < Date.now() - 86400000) {
    throw new Error('Haciz kayıt bilgileri doğrulanamadı.')
  }
  const dogrulanmis = hacizSonucunuDogrula(tur, sonuc)
  let yanit
  try {
    yanit = await supabase.rpc('ehaciz_sonucunu_kaydet', {
      p_client_id: clientId,
      p_tur: tur,
      p_sorgu_baslangici: baslangic.toISOString(),
      p_sonuc: dogrulanmis
    })
  } catch {
    throw new Error('Haciz sonucu kaydedilemedi; durumu yeniden doğrulayın.')
  }
  if (yanit?.error || !Number.isSafeInteger(yanit?.data?.toplam) || yanit.data.toplam !== dogrulanmis.toplam || !Number.isSafeInteger(yanit.data.yeni_aktif) || yanit.data.yeni_aktif < 0 || yanit.data.yeni_aktif > dogrulanmis.toplam) {
    throw new Error('Haciz sonucu kaydedilemedi veya kayıt durumu doğrulanamadı.')
  }
  return { toplam: yanit.data.toplam, yeniAktif: yanit.data.yeni_aktif }
}

module.exports = { ehacizSonucunuKaydet }
