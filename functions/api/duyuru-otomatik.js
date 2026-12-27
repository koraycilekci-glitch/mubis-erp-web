// MUBIS - Duyuru Merkezi > Otomatik Mesaj (admin/personel ucu)
//   GET  -> ayar + bu ayin hatirlatma takvimi (vade gruplari, musteri listeleri, mesaj onizlemeleri, son gonderimler)
//   POST {aksiyon:'ayar', aktif?, secili?, imza?} -> ayari kaydet
//   POST {aksiyon:'gonder'} -> bugunun hatirlatmalarini (son gunu YARIN olan) secili musterilere simdi gonder
//   POST {aksiyon:'sifirla'} -> gonderim kayitlarini temizle (test sonrasi tekrar gonderebilmek icin)
//
// Otomatik gonderim VPS yardimcisinin her dakika cagirdigi
// /api/hatirlatma-cron?calistir=1 uzerinden _duyuru-otomatik.js icindeki
// duyuruOtomatikCalistir ile yapilir.
import { json, supabaseAdmin } from './_lib.js'
import {
  ayarOku, ayarYaz, duyuruOtomatikDurum, duyuruOtomatikSimdiGonder,
  duyuruOtomatikJwtProfili, duyuruAdminMi, trZaman, DUYURU_LOG_KEY
} from './_duyuru-otomatik.js'
import { planJsonYaz } from './plan-store.js'

async function yetkili(env, request) {
  const supabase = supabaseAdmin(env)
  if (!supabase) return { hata: json({ ok: false, error: 'Supabase kimlik bilgileri eksik' }, 500) }
  const prof = await duyuruOtomatikJwtProfili(supabase, request)
  if (!duyuruAdminMi(prof)) return { hata: json({ ok: false, error: 'yetkisiz' }, 401) }
  return { supabase, prof }
}

export async function onRequestGet({ env, request }) {
  const { supabase, hata } = await yetkili(env, request)
  if (hata) return hata
  const durum = await duyuruOtomatikDurum(supabase, trZaman())
  return json(durum, durum.ok ? 200 : 500)
}

export async function onRequestPost({ env, request }) {
  const { supabase, hata } = await yetkili(env, request)
  if (hata) return hata
  let govde = {}
  try { govde = await request.json() } catch { govde = {} }
  const aksiyon = String(govde.aksiyon || '')

  if (aksiyon === 'ayar') {
    const mevcut = await ayarOku(supabase)
    const yeni = {
      aktif: govde.aktif !== undefined ? govde.aktif === true : mevcut.aktif,
      secili: Array.isArray(govde.secili) ? govde.secili : mevcut.secili,
      imza: typeof govde.imza === 'string' && govde.imza.trim() ? govde.imza : mevcut.imza,
      gonderimSaati: typeof govde.gonderimSaati === 'string' && govde.gonderimSaati.trim() ? govde.gonderimSaati : mevcut.gonderimSaati
    }
    const yazilan = await ayarYaz(supabase, yeni)
    if (!yazilan) return json({ ok: false, error: 'Ayar kaydedilemedi' }, 500)
    return json({ ok: true, ayar: { aktif: yazilan.aktif, secili: yazilan.secili, imza: yazilan.imza, gonderimSaati: yazilan.gonderimSaati } })
  }

  if (aksiyon === 'gonder') {
    const sonuc = await duyuruOtomatikSimdiGonder(env, supabase, {})
    return json(sonuc, sonuc.ok ? 200 : 500)
  }

  if (aksiyon === 'sifirla') {
    await planJsonYaz(supabase, DUYURU_LOG_KEY, { gonderilen: {}, kayitlar: [], son_calisma: null, son_sonuc: null })
    return json({ ok: true })
  }

  // "Kime Ne Mesaj Gitti?" listesinden kayıt silme (whatsapp_logs, hatirlatma_otomatik).
  // Yalnızca otomatik hatırlatma kayıtları silinebilir; başka log türlerine dokunulmaz.
  if (aksiyon === 'gecmis-sil') {
    const id = Number(govde.id)
    if (!Number.isSafeInteger(id) || id <= 0) return json({ ok: false, error: 'Geçersiz kayıt' }, 400)
    const { data, error } = await supabase
      .from('whatsapp_logs')
      .delete()
      .eq('id', id)
      .eq('document_type', 'hatirlatma_otomatik')
      .select('id')
    if (error) return json({ ok: false, error: 'Kayıt silinemedi: ' + (error.message || 'bilinmeyen hata') }, 500)
    if (!data || !data.length) return json({ ok: false, error: 'Kayıt bulunamadı veya silinemedi' }, 404)
    return json({ ok: true, silinen: data.length })
  }

  if (aksiyon === 'gecmis-temizle') {
    const { data, error } = await supabase
      .from('whatsapp_logs')
      .delete()
      .eq('document_type', 'hatirlatma_otomatik')
      .select('id')
    if (error) return json({ ok: false, error: 'Kayıtlar silinemedi: ' + (error.message || 'bilinmeyen hata') }, 500)
    return json({ ok: true, silinen: (data || []).length })
  }

  return json({ ok: false, error: 'bilinmeyen aksiyon' }, 400)
}
