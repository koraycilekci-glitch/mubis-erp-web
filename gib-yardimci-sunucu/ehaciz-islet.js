'use strict'

const { ehacizSorgula } = require('./ehaciz-sorgu')
const { ehacizSonucunuKaydet } = require('./ehaciz-kaydet')

async function ehacizIslet({ surucu, kimlik, clientId, supabase, durduruldu = () => false }) {
  if (!Number.isSafeInteger(clientId) || clientId <= 0 || !supabase || typeof supabase.rpc !== 'function') throw new Error('Haciz kayıt hizmeti hazır değil.')
  if (typeof durduruldu !== 'function') throw new Error('Durdurma kontrolü hazır değil.')
  const sorguBaslangici = new Date().toISOString()
  const hataKaydet = async tur => {
    try {
      const yanit = await supabase.rpc('ehaciz_hatayi_kaydet', { p_client_id: clientId, p_tur: tur, p_sorgu_baslangici: sorguBaslangici })
      return !yanit?.error && typeof yanit?.data === 'boolean'
    } catch {
      return false
    }
  }
  let sonuclar
  try {
    sonuclar = await ehacizSorgula({ surucu, kimlik, durduruldu })
  } catch (error) {
    await Promise.all(['arac', 'banka'].map(hataKaydet))
    throw error
  }
  const kayitDurumu = {}
  for (const tur of ['arac', 'banka']) {
    if (durduruldu()) {
      await Promise.all(['arac', 'banka'].filter(kalanTur => !Object.hasOwn(kayitDurumu, kalanTur)).map(hataKaydet))
      throw new Error('e-Haciz sorgusu durduruldu; kalan sonuçlar kaydedilmedi.')
    }
    if (!sonuclar[tur]?.ok) {
      const hataIslendi = await hataKaydet(tur)
      kayitDurumu[tur] = { ok: false, hata: hataIslendi ? 'Haciz sorgusu doğrulanamadı; önceki sonuç korundu.' : 'Haciz sorgusu ve hata durumu doğrulanamadı.' }
      continue
    }
    try {
      const kayit = await ehacizSonucunuKaydet({ supabase, clientId, tur, sorguBaslangici, sonuc: sonuclar[tur] })
      kayitDurumu[tur] = { ok: true, ...kayit }
    } catch {
      await hataKaydet(tur)
      kayitDurumu[tur] = { ok: false, hata: 'Haciz sonucu kaydedilemedi veya durumu doğrulanamadı.' }
    }
  }
  return kayitDurumu
}

module.exports = { ehacizIslet }
