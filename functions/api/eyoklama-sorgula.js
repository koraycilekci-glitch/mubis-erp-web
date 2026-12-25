import { supabaseAdmin } from './_lib.js'

const yanit = (govde, status = 200) => new Response(JSON.stringify(govde), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
})

const BUCKET = 'client-documents'
const guvenliAd = metin => String(metin || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 120)

async function kimlik(env, request) {
  const token = (request.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return { hata: yanit({ error: 'Oturum gerekli' }, 401) }
  const supabase = supabaseAdmin(env)
  if (!supabase) return { hata: yanit({ error: 'Sunucu kimlik doğrulaması yapılandırılmamış' }, 503) }
  const { data: userData, error: userError } = await supabase.auth.getUser(token).catch(() => ({ data: null, error: true }))
  if (userError || !userData?.user) return { hata: yanit({ error: 'Oturum geçersiz' }, 401) }
  const { data: profile } = await supabase.from('profiles').select('role,office_id').eq('id', userData.user.id).maybeSingle()
  if (!profile) return { hata: yanit({ error: 'Yetkiniz yok' }, 403) }
  return { supabase, user: userData.user, profile }
}

function yardimciTaban(env) {
  try {
    const u = new URL(String(env?.YARDIMCI_URL || ''))
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) return null
    return u.href.replace(/\/+$/, '')
  } catch { return null }
}

async function musteriGetir(supabase, profile, clientId) {
  const { data: client, error } = await supabase.from('clients')
    .select('id,office_id,auth_user_id,dvs_username,dvs_password,vkn,tc,tax_no')
    .eq('id', clientId).maybeSingle()
  if (error) return { hata: yanit({ error: 'Müşteri doğrulanamadı' }, 503) }
  if (!client) return { hata: yanit({ error: 'Müşteri bulunamadı' }, 404) }
  const sahibi = String(client.auth_user_id || '') === String(profile.__userId || '')
  const personel = ['admin', 'personel', 'super_admin'].includes(profile.role)
  if (profile.role !== 'super_admin' && !personel && !sahibi) {
    return { hata: yanit({ error: 'Bu müşteri için yetkiniz yok' }, 403) }
  }
  if (profile.role !== 'super_admin' && personel && String(client.office_id) !== String(profile.office_id)) {
    return { hata: yanit({ error: 'Bu müşteri için yetkiniz yok' }, 403) }
  }
  return { client }
}

const TUR_ESLEME = { yoklama: 'eyoklama', denetim: 'edenetim' }

// POST { clientId, tur: 'yoklama'|'denetim' } → VPS'te e-Yoklama/e-Denetim sorgusunu başlatır (isId döner)
// GET  ?id=isId&clientId=..&tur=..          → durumu döner; bitti ise PDF'leri depolamaya yükler,
//                                              sonucu ehaciz_sonuclari tablosuna (tur=eyoklama|edenetim) yazar
export async function onRequestPost({ env, request }) {
  const k = await kimlik(env, request)
  if (k.hata) return k.hata
  const taban = yardimciTaban(env)
  const anahtar = String(env?.MUBIS_SUNUCU_ANAHTARI || '').trim()
  if (!taban || !anahtar) return yanit({ error: 'Sunucu yardımcısı yapılandırılmamış' }, 503)

  let govde
  try { govde = await request.json() } catch { return yanit({ error: 'Geçersiz istek' }, 400) }
  const clientId = Number(govde?.clientId)
  if (!Number.isSafeInteger(clientId) || clientId <= 0) return yanit({ error: 'Geçersiz müşteri' }, 400)
  const tur = govde?.tur === 'denetim' ? 'denetim' : 'yoklama'

  const m = await musteriGetir(k.supabase, { ...k.profile, __userId: k.user.id }, clientId)
  if (m.hata) return m.hata
  const client = m.client
  if (!client.dvs_username || !client.dvs_password) {
    return yanit({ error: 'Müşteri DVS kullanıcı adı/şifresi kayıtlı değil' }, 400)
  }
  // Mükellef kimliği: sonucun bu müşteriye ait olduğunu VPS tarafında doğrulamak için
  // VKN ve TCKN birlikte gönderilir (DVS user-info hangisini döndürürse eşleşir).
  const kimlikAdaylari = [...new Set([client.vkn, client.tc, client.tax_no]
    .map(v => String(v || '').replace(/\D/g, '')).filter(Boolean))]
  const beklenenVkn = kimlikAdaylari[0] || ''

  try {
    const r = await fetch(`${taban}/is`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-mubis-key': anahtar },
      body: JSON.stringify({
        is: 'eyoklama-sorgula', asenkron: true,
        kullaniciKodu: client.dvs_username, parola: client.dvs_password,
        beklenenVkn, kimlikAdaylari, tur,
      }),
    })
    const j = await r.json()
    if (!r.ok || !j?.isId) return yanit({ error: j?.error || 'Sorgu başlatılamadı' }, 502)
    return yanit({ ok: true, isId: j.isId })
  } catch {
    return yanit({ error: 'Sunucu yardımcısına ulaşılamadı' }, 502)
  }
}

export async function onRequestGet({ env, request }) {
  const k = await kimlik(env, request)
  if (k.hata) return k.hata
  const taban = yardimciTaban(env)
  const anahtar = String(env?.MUBIS_SUNUCU_ANAHTARI || '').trim()
  if (!taban || !anahtar) return yanit({ error: 'Sunucu yardımcısı yapılandırılmamış' }, 503)

  const url = new URL(request.url)
  const isId = url.searchParams.get('id') || ''
  const clientId = Number(url.searchParams.get('clientId'))
  const tur = url.searchParams.get('tur') === 'denetim' ? 'denetim' : 'yoklama'
  if (!Number.isSafeInteger(clientId) || clientId <= 0) {
    return yanit({ error: 'Geçersiz sorgu' }, 400)
  }
  const m = await musteriGetir(k.supabase, { ...k.profile, __userId: k.user.id }, clientId)
  if (m.hata) return m.hata

  // id yoksa: kayıtlı sonucu döndür (arayüz listeyi buradan okur).
  if (!isId) {
    const dbTur = TUR_ESLEME[tur]
    const { data: satir, error: okumaHatasi } = await k.supabase.from('ai_data')
      .select('data,updated_at').eq('client_id', clientId).eq('data_type', dbTur)
      .order('updated_at', { ascending: false }).limit(1).maybeSingle()
    if (okumaHatasi) return yanit({ error: 'Kayıtlı sonuçlar okunamadı' }, 503)
    const d = satir?.data || {}
    return yanit({
      ok: true,
      tur,
      kayitlar: Array.isArray(d.kayitlar) ? d.kayitlar : [],
      son_basarili_sorgu: d.son_basarili_sorgu || null,
      unvan: d.unvan || '',
    })
  }
  if (!/^is_\d+_[a-z0-9]+$/.test(isId)) {
    return yanit({ error: 'Geçersiz sorgu' }, 400)
  }

  let j
  try {
    const r = await fetch(`${taban}/is-sonuc?id=${encodeURIComponent(isId)}`, {
      headers: { 'x-mubis-key': anahtar },
    })
    j = await r.json()
    if (!r.ok) return yanit({ error: j?.error || 'Sorgu durumu alınamadı' }, 502)
  } catch {
    return yanit({ error: 'Sunucu yardımcısına ulaşılamadı' }, 502)
  }

  if (j?.durum === 'calisiyor') return yanit({ ok: true, durum: 'calisiyor', adim: j.adim || null, yuzde: j.yuzde ?? null })
  if (j?.durum === 'hata') return yanit({ ok: false, durum: 'hata', error: j.error || 'Sorgu tamamlanamadı' })
  if (j?.durum !== 'bitti') return yanit({ ok: false, durum: 'hata', error: 'Beklenmeyen yanıt' })

  const sonuc = j.sonuc || j
  const kayitlar = Array.isArray(sonuc?.kayitlar) ? sonuc.kayitlar : []
  const hatalar = Array.isArray(sonuc?.hatalar) ? [...sonuc.hatalar] : []
  const unvan = String(sonuc?.unvan || '')
  const depoUrl = String(env?.VITE_SUPABASE_URL || env?.SUPABASE_URL || 'https://gxuqrxmpgoeyykoolmwv.supabase.co').replace(/\/+$/, '')
  const servisKey = String(env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_SERVICE_KEY || '').trim()

  const temiz = []
  for (const kk of kayitlar) {
    const meta = { ...(kk || {}) }
    const base64 = meta.base64
    delete meta.base64
    let file_url = null
    if (base64 && servisKey) {
      try {
        const ikili = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
        if (ikili.length < 500 || new TextDecoder().decode(ikili.slice(0, 5)) !== '%PDF-') {
          hatalar.push((meta.dosyaAdi || 'belge') + ': geçersiz PDF')
        } else {
          const ad = guvenliAd(String(meta.dosyaAdi || 'belge.pdf').replace(/\.pdf$/i, '')) + '.pdf'
          const yol = `eyoklama/${clientId}/${ad}`
          const up = await fetch(`${depoUrl}/storage/v1/object/${BUCKET}/${yol}`, {
            method: 'POST',
            headers: { apikey: servisKey, Authorization: `Bearer ${servisKey}`, 'Content-Type': 'application/pdf', 'x-upsert': 'true' },
            body: ikili,
          })
          if (up.ok) file_url = `${depoUrl}/storage/v1/object/public/${BUCKET}/${yol}`
          else hatalar.push((meta.dosyaAdi || 'belge') + ': depolamaya yüklenemedi')
        }
      } catch {
        hatalar.push((meta.dosyaAdi || 'belge') + ': yükleme hatası')
      }
    } else if (meta.belgeHatasi) {
      hatalar.push((meta.dosyaAdi || 'belge') + ': ' + meta.belgeHatasi)
    }
    delete meta.belgeHatasi
    meta.file_url = file_url
    meta.dosyaAdi = meta.dosyaAdi || 'belge.pdf'
    temiz.push(meta)
  }

  const dbTur = TUR_ESLEME[tur]
  const simdi = new Date().toISOString()
  const veri = { kayitlar: temiz, son_basarili_sorgu: simdi, unvan }
  let yazmaHatasi = null
  try {
    const { data: mevcut, error: okumaHatasi } = await k.supabase.from('ai_data')
      .select('id').eq('client_id', clientId).eq('data_type', dbTur).limit(1)
    if (okumaHatasi) yazmaHatasi = okumaHatasi
    else if (Array.isArray(mevcut) && mevcut.length) {
      const { error } = await k.supabase.from('ai_data').update({ data: veri, updated_at: simdi }).eq('id', mevcut[0].id)
      if (error) yazmaHatasi = error
    } else {
      const { error } = await k.supabase.from('ai_data').insert({ client_id: clientId, data_type: dbTur, data: veri, updated_at: simdi })
      if (error) yazmaHatasi = error
    }
  } catch (e) {
    yazmaHatasi = { message: String(e?.message || e) }
  }
  if (yazmaHatasi) {
    return yanit({
      ok: false,
      durum: 'hata',
      error: 'Sorgu yapıldı ancak sonuç kaydedilemedi: ' + (yazmaHatasi.message || 'bilinmeyen hata'),
      hatalar,
    }, 502)
  }
  return yanit({ ok: true, durum: 'bitti', tur, kayitSayisi: temiz.length, hatalar })
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' } })
}
