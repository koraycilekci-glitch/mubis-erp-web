// 2.8.486: DVS "Vergi Borcu Yok / Mükellefiyet" dilekçelerini otomatik kontrol.
//
// VPS yardimcisi her dakika GET ?sunucu=1 ile yoklar. Uc, en son kontrolun
// uzerinden 10 dakika gecmediyse { atlandi: true } doner (10 dk kurali burada
// tutulur; VPS tarafinda durum saklanmaz). Sure dolduysa "Cevap Bekliyor"
// (durum=bekliyor) durumundaki vergi_borcu_yok / mukellefiyet talepleri ve
// ilgili musterilerin DVS kimlik bilgileri VPS'e verilir.
//
// VPS, her musteri icin DVS listesini okur (dvs-dilekce-listele); cevap gelmis
// (Cevaplandı) talepler icin PDF'i indirir (dvs-dilekce-indir) ve sonucu
// PATCH ile buraya yazar. Burasi:
//   - bekleyen satirlari gunceller (dilekce adi / onay tarihi / son kontrol),
//   - cevaplanan talep icin PDF'i Storage'a kaydeder (file_url, dosya_adi),
//   - durumu 'cevaplandi' yapar ve yoneticiye "Borcu yok yazısı cevaplandı"
//     bildirimi (notifications) olusturur.
//
// Kimlik dogrulama: x-mubis-key = MUBIS_SUNUCU_ANAHTARI (diger cron uclariyla ayni).
import { json, supabaseAdmin } from './_lib.js'
import { planJsonOku, planJsonYaz } from './plan-store.js'

const AYAR_KEY = 'borcu_yok_kontrol_v1'
const ARALIK_MS = 10 * 60 * 1000
const BUCKET = 'client-documents'
const DILEKCE_TURLERI = ['vergi_borcu_yok', 'mukellefiyet']

function yetkili(env, request) {
  const beklenen = String(env?.MUBIS_SUNUCU_ANAHTARI || '').trim()
  if (!beklenen) return false
  return request.headers.get('x-mubis-key') === beklenen
}

const guvenliAd = metin => String(metin || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 100)

// DVS tarih metni (gg.aa.yyyy [ss:dd]) -> ISO
function dvsTarihIso(metin) {
  const m = /(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})(?:[ T](\d{1,2}):(\d{2}))?/.exec(String(metin || ''))
  if (!m) return null
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] || 0), Number(m[5] || 0))
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

async function ayarOku(supabase) {
  const v = await planJsonOku(supabase, AYAR_KEY)
  return v && typeof v === 'object' ? v : {}
}

export async function onRequestGet({ env, request }) {
  if (!yetkili(env, request)) return json({ ok: false, error: 'yetkisiz' }, 401)
  const supabase = supabaseAdmin(env)
  if (!supabase) return json({ ok: false, error: 'Supabase credentials missing' }, 500)

  const ayar = await ayarOku(supabase)
  const son = Date.parse(ayar.son_calisma || 0) || 0
  if (son && Date.now() - son < ARALIK_MS) {
    return json({ ok: true, atlandi: true, kalanMs: ARALIK_MS - (Date.now() - son) })
  }

  const { data: talepler, error: tErr } = await supabase
    .from('borcu_yok_talepleri')
    .select('id,client_id,tur,dilekce_adi,onay_tarihi,durum,created_at')
    .eq('durum', 'bekliyor')
    .in('tur', DILEKCE_TURLERI)
    .order('created_at', { ascending: false })
    .limit(50)
  if (tErr) return json({ ok: false, error: tErr.message }, 500)

  if (!talepler || !talepler.length) {
    // Bekleyen dilekce yok: son_calisma guncellenmez; yeni talep acilinca
    // bir sonraki dakika icinde hemen kontrol baslar.
    return json({ ok: true, talepler: [], musteriSayisi: 0 })
  }

  // Son kontrol zamanini hemen yaz (ardisik iki tetiklemede DVS'ye iki kez gidilmesin)
  await planJsonYaz(supabase, AYAR_KEY, { ...ayar, son_calisma: new Date().toISOString() })

  const ids = [...new Set(talepler.map(t => t.client_id))]
  const { data: musteriler, error: mErr } = await supabase
    .from('clients')
    .select('id,name,company,office_id,dvs_username,dvs_password')
    .in('id', ids)
  if (mErr) return json({ ok: false, error: mErr.message }, 500)

  const harita = {}
  for (const m of (musteriler || [])) {
    harita[m.id] = {
      id: m.id,
      ad: m.company || m.name || `Müşteri ${m.id}`,
      office_id: m.office_id || null,
      dvs_username: m.dvs_username || '',
      dvs_password: m.dvs_password || '',
    }
  }
  return json({
    ok: true,
    talepler: talepler.map(t => ({
      id: t.id,
      client_id: t.client_id,
      tur: t.tur,
      dilekce_adi: t.dilekce_adi || '',
      onay_tarihi: t.onay_tarihi || '',
    })),
    musteriler: harita,
    musteriSayisi: ids.length,
  })
}

async function bildirimEkle(supabase, { talep, musteriAd, officeId, satir, pdfVar, indirmeHata }) {
  const mukellefiyet = talep.tur === 'mukellefiyet'
  const dilekce = satir?.dilekceAdi || talep.dilekce_adi || (mukellefiyet ? 'Mükellefiyet yazısı' : 'Vergi borcu yok yazısı')
  const ek = pdfVar
    ? 'Belge hazır; görüntüleyip indirebilirsiniz.'
    : `Belge otomatik indirilemedi${indirmeHata ? ' (' + String(indirmeHata).slice(0, 80) + ')' : ''}; satırdaki Görüntüle/İndir ile alabilirsiniz.`
  const kayit = {
    audience: 'admin',
    type: 'borcu_yok',
    title: mukellefiyet ? 'Mükellefiyet yazısı cevaplandı' : 'Borcu yok yazısı cevaplandı',
    message: `${musteriAd}: ${dilekce} cevaplandı. ${ek}`,
    route: `/admin/sgk-vergi-sorgulamalar/borcu-yok?clientId=${talep.client_id}&sekme=${mukellefiyet ? 'mukellefiyet' : 'vergi'}`,
    metadata: {
      client_id: talep.client_id,
      office_id: officeId ?? null,
      talep_id: talep.id,
      tur: talep.tur,
    },
  }
  try {
    const { error } = await supabase.from('notifications').insert(kayit)
    if (error) {
      // client_id kolonu/FK yoksa minimal alanlarla tekrar dene
      const { error: e2 } = await supabase.from('notifications').insert({
        audience: 'admin', type: 'borcu_yok', title: kayit.title, message: kayit.message, route: kayit.route,
      })
      if (e2) console.error('[borcu-yok-kontrol] bildirim eklenemedi:', e2.message)
    }
  } catch (e) {
    console.error('[borcu-yok-kontrol] bildirim hatasi:', e?.message || e)
  }
}

async function belgeKaydet(env, supabase, { clientId, talepId, pdfBase64, dosyaAdi }) {
  const key = env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_SERVICE_KEY
  if (!key) return null
  let ikili
  try { ikili = Uint8Array.from(atob(pdfBase64), c => c.charCodeAt(0)) } catch { return null }
  if (new TextDecoder().decode(ikili.slice(0, 5)) !== '%PDF-' || ikili.length < 500) return null
  const temizAd = guvenliAd(String(dosyaAdi || '').replace(/\.pdf$/i, '')) || `borcu_yok_${talepId}`
  const yol = `borcu-yok/${clientId}/${temizAd}.pdf`
  const url = env?.VITE_SUPABASE_URL || env?.SUPABASE_URL || 'https://gxuqrxmpgoeyykoolmwv.supabase.co'
  const upload = await fetch(`${url}/storage/v1/object/${BUCKET}/${yol}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/pdf', 'x-upsert': 'true' },
    body: ikili,
  })
  if (!upload.ok) return null
  return { file_url: `${url}/storage/v1/object/public/${BUCKET}/${yol}`, dosya_adi: temizAd + '.pdf' }
}

export async function onRequestPatch({ env, request }) {
  if (!yetkili(env, request)) return json({ ok: false, error: 'yetkisiz' }, 401)
  const supabase = supabaseAdmin(env)
  if (!supabase) return json({ ok: false, error: 'Supabase credentials missing' }, 500)

  let body
  try { body = await request.json() } catch { return json({ ok: false, error: 'geçersiz gövde' }, 400) }
  const sonuclar = Array.isArray(body?.sonuclar) ? body.sonuclar : []
  if (!sonuclar.length) return json({ ok: true, guncellenen: 0, cevaplanan: 0 })

  const ozet = { ok: true, guncellenen: 0, cevaplanan: 0, hatalar: [] }

  for (const s of sonuclar) {
    const id = Number(s?.id)
    if (!Number.isSafeInteger(id) || id <= 0) continue
    try {
      const { data: talep, error: tErr } = await supabase
        .from('borcu_yok_talepleri')
        .select('id,client_id,tur,durum,dilekce_adi,onay_tarihi,file_url,dosya_adi,veri,cevap_eposta')
        .eq('id', id)
        .maybeSingle()
      if (tErr) throw tErr
      if (!talep) continue
      // 2.8.486: ayni talep icin ikinci kez bildirim gitmesin ( iki VPS/manuel
      // "Yenile" ayni anda cevaplandirdiysa satir zaten cevaplandi olur).
      if (talep.durum === 'cevaplandi') continue

      const satir = s.satir && typeof s.satir === 'object' ? s.satir : null
      const satirDurum = String(satir?.durum || s.dvs_durum || '')
      const cevaplandi = s.durum === 'cevaplandi' || /cevapland/i.test(satirDurum)
      const oncekiVeri = talep.veri && typeof talep.veri === 'object' ? talep.veri : {}
      const guncelleme = {
        veri: { ...oncekiVeri, dvsSatir: satir || oncekiVeri.dvsSatir || null, son_kontrol: new Date().toISOString() },
      }
      if (satir?.dilekceAdi && !talep.dilekce_adi) guncelleme.dilekce_adi = satir.dilekceAdi
      if (satir?.eposta) guncelleme.cevap_eposta = satir.eposta
      const iso = satir?.onayTarihi ? dvsTarihIso(satir.onayTarihi) : null
      if (cevaplandi && iso) guncelleme.onay_tarihi = iso

      if (!cevaplandi) {
        await supabase.from('borcu_yok_talepleri').update(guncelleme).eq('id', id)
        ozet.guncellenen++
        continue
      }

      // Cevaplandı: PDF varsa Storage'a kaydet
      guncelleme.durum = 'cevaplandi'
      guncelleme.hata = null
      let pdfVar = false
      let indirmeHata = s.indirme_hata || ''
      if (s.pdf_base64) {
        const kayit = await belgeKaydet(env, supabase, {
          clientId: talep.client_id, talepId: id, pdfBase64: s.pdf_base64, dosyaAdi: s.dosya_adi || satir?.dilekceAdi,
        })
        if (kayit) {
          guncelleme.file_url = kayit.file_url
          guncelleme.dosya_adi = kayit.dosya_adi
          pdfVar = true
        } else {
          indirmeHata = indirmeHata || 'PDF depolamaya kaydedilemedi'
        }
      }
      if (!pdfVar && indirmeHata) {
        guncelleme.veri = { ...guncelleme.veri, indirme_hata: String(indirmeHata).slice(0, 200) }
      }
      const { error: uErr } = await supabase.from('borcu_yok_talepleri').update(guncelleme).eq('id', id)
      if (uErr) throw uErr
      ozet.guncellenen++
      ozet.cevaplanan++

      // Musteri adi (bildirim metni icin)
      let musteriAdi = `Müşteri ${talep.client_id}`
      let officeId = null
      try {
        const { data: c } = await supabase.from('clients').select('name,company,office_id').eq('id', talep.client_id).maybeSingle()
        if (c) { musteriAdi = c.company || c.name || musteriAdi; officeId = c.office_id || null }
      } catch { /* ad yoksa varsayilan */ }

      await bildirimEkle(supabase, {
        talep: { ...talep, dilekce_adi: guncelleme.dilekce_adi || talep.dilekce_adi },
        musteriAd: musteriAdi,
        officeId,
        satir,
        pdfVar,
        indirmeHata,
      })
    } catch (e) {
      ozet.hatalar.push(`#${id}: ${e?.message || e}`)
    }
  }
  return json(ozet)
}

export async function onRequestOptions() {
  return new Response(null, { status: 204 })
}
