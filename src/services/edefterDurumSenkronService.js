import { supabase } from '../lib/supabase'
import { getAppSetting } from './settingsService'

// e-Defter Kontrol (GİB paket sorgusu) sonuçlarını Aylık Beyan Takip'teki
// e-Defter durumuna aktarır.
//
// Kaynak : app_settings > "edefter_kontrol_sonuclari"
//          { "<musteriId>:<yil>": { sonuclar: [{ ay: 1..12, durum: 'gonderildi' }] } }
// Hedef  : clients.beyan_durumlari["<yil>_<ay-1>_edefter"] = 'yuklendi'
//          (Aylık Beyan Takip 0 tabanlı ay indeksi kullanır)
const KONTROL_ANAHTARI = 'edefter_kontrol_sonuclari'
const HEDEF_DURUM = 'yuklendi' // ekranda "Yüklendi" = gönderildi
// Kullanıcının elle verdiği ayırt edici durumlar korunur (üzerine yazılmaz).
const KORUNAN_DURUMLAR = new Set(['eksik', 'hazir'])

export function edefterDurumAnahtari(yil, ay1Tabanli) {
  const ay = Number(ay1Tabanli)
  if (!(ay >= 1 && ay <= 12)) return null
  return `${String(yil)}_${ay - 1}_edefter`
}

// Kontrol sonuçlarından { musteriId: { anahtar: 'yuklendi' } } üretir.
export function edefterDurumPatchleri(veri, { clientIds = null } = {}) {
  const patchler = new Map()
  const kaynak = veri && typeof veri === 'object' ? veri : {}
  for (const [anahtar, sonuc] of Object.entries(kaynak)) {
    const [musteriId, yil] = String(anahtar).split(':')
    if (!musteriId || !yil) continue
    if (clientIds && !clientIds.includes(musteriId)) continue
    if (!Array.isArray(sonuc?.sonuclar)) continue
    for (const aySonucu of sonuc.sonuclar) {
      if (aySonucu?.durum !== 'gonderildi') continue
      const hedefAnahtar = edefterDurumAnahtari(yil, aySonucu.ay)
      if (!hedefAnahtar) continue
      if (!patchler.has(musteriId)) patchler.set(musteriId, {})
      patchler.get(musteriId)[hedefAnahtar] = HEDEF_DURUM
    }
  }
  return patchler
}

// Sonuçları okuyup müşteri kayıtlarına uygular.
// Donus: { ok, okunan, guncellenen, korunan, musteriSayisi, ayrinti }
export async function edefterKontrolSonuclariniUygula({ clientIds = null, kuru = false } = {}) {
  let ham = null
  try {
    ham = await getAppSetting(KONTROL_ANAHTARI)
  } catch (hata) {
    return { ok: false, error: 'e-Defter kontrol sonuçları okunamadı: ' + (hata?.message || 'bilinmeyen hata') }
  }
  if (!ham) return { ok: true, okunan: 0, guncellenen: 0, korunan: 0, musteriSayisi: 0, ayrinti: 'Kayıtlı e-Defter kontrol sonucu yok.' }

  let veri = ham
  if (typeof ham === 'string') {
    try { veri = JSON.parse(ham) } catch { return { ok: false, error: 'e-Defter kontrol sonuçları bozuk (JSON okunamadı).' } }
  }

  const patchler = edefterDurumPatchleri(veri, { clientIds })
  let guncellenen = 0
  let korunan = 0
  let musteriSayisi = 0
  const ayrinti = []

  for (const [musteriId, patch] of patchler.entries()) {
    let satir = null
    try {
      const { data, error } = await supabase
        .from('clients')
        .select('beyan_durumlari')
        .eq('id', musteriId)
        .maybeSingle()
      if (error) throw error
      satir = data
    } catch (hata) {
      ayrinti.push(`${musteriId}: okunamadı (${hata?.message || 'hata'})`)
      continue
    }
    if (!satir) continue

    const mevcut = { ...(satir.beyan_durumlari || {}) }
    const uygulanacak = {}
    for (const [anahtar, deger] of Object.entries(patch)) {
      const simdiki = mevcut[anahtar]
      if (simdiki === HEDEF_DURUM) continue
      if (KORUNAN_DURUMLAR.has(simdiki)) { korunan += 1; continue }
      uygulanacak[anahtar] = deger
    }
    const adet = Object.keys(uygulanacak).length
    if (!adet) continue

    if (kuru) {
      guncellenen += adet
      musteriSayisi += 1
      continue
    }
    try {
      const { error } = await supabase
        .from('clients')
        .update({ beyan_durumlari: { ...mevcut, ...uygulanacak } })
        .eq('id', musteriId)
      if (error) throw error
      guncellenen += adet
      musteriSayisi += 1
      ayrinti.push(`${musteriId}: ${adet} ay "Yüklendi" işaretlendi`)
    } catch (hata) {
      ayrinti.push(`${musteriId}: yazılamadı (${hata?.message || 'hata'})`)
    }
  }

  return {
    ok: true,
    okunan: patchler.size,
    guncellenen,
    korunan,
    musteriSayisi,
    ayrinti: guncellenen
      ? `${musteriSayisi} müşteride ${guncellenen} e-Defter dönemi "Yüklendi" olarak işaretlendi${korunan ? `, ${korunan} elle işaretli dönem korundu` : ''}.`
      : korunan
        ? `Aktarılacak yeni dönem yok (${korunan} elle işaretli dönem korundu).`
        : 'Aktarılacak yeni dönem yok.'
  }
}
