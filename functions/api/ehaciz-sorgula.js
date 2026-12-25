import { supabaseAdmin } from './_lib.js'

const yanit = (govde, status = 200) => new Response(JSON.stringify(govde), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
})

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
    .select('id,office_id,auth_user_id,dvs_username,dvs_password,vkn,tax_no')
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

// POST { clientId }         → VPS'te e-Haciz sorgusunu başlatır (isId döner)
// GET  ?id=isId             → durumu döner; bitti ise sonucu ehaciz_sonuclari'na yazar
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

  const m = await musteriGetir(k.supabase, { ...k.profile, __userId: k.user.id }, clientId)
  if (m.hata) return m.hata
  const client = m.client
  if (!client.dvs_username || !client.dvs_password) {
    return yanit({ error: 'Müşteri DVS kullanıcı adı/şifresi kayıtlı değil' }, 400)
  }
  // Mükellef kimliği: e-Haciz sonucunun gerçekten bu müşteriye ait olduğunu
  // VPS tarafında doğrulamak için VKN/TCKN gönderilir (oturum sızıntısını
  // yakalar; uyuşmazsa iş hata verir ve yanlış veri kaydedilmez).
  const beklenenVkn = String(client.vkn || client.tax_no || '').replace(/\D/g, '')

  try {
    const r = await fetch(`${taban}/is`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-mubis-key': anahtar },
      body: JSON.stringify({
        is: 'ehaciz-sorgula', asenkron: true,
        kullaniciKodu: client.dvs_username, parola: client.dvs_password,
        beklenenVkn,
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
  if (!/^is_\d+_[a-z0-9]+$/.test(isId) || !Number.isSafeInteger(clientId) || clientId <= 0) {
    return yanit({ error: 'Geçersiz sorgu' }, 400)
  }
  const m = await musteriGetir(k.supabase, { ...k.profile, __userId: k.user.id }, clientId)
  if (m.hata) return m.hata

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

  // Sonucu veritabanına yaz (service_role)
  const sonuc = j.sonuc || j
  const simdi = new Date().toISOString()
  const kayitlar = ['arac', 'banka']
    .filter(tur => sonuc?.[tur]?.ok)
    .map(tur => ({
      client_id: clientId,
      tur,
      kayitlar: Array.isArray(sonuc[tur].kayitlar) ? sonuc[tur].kayitlar : [],
      son_basarili_sorgu: simdi,
      son_hata: null,
    }))

  // 2.8.5xx: Kayıt yazılamazsa SESSİZCE geçilmiyordu; ama sonuç yine de
  // "başarılı" dönüyor ve arayüz eski (başka müşteriye ait olabilecek)
  // kayıtları göstermeye devam ediyordu. Artık yazma hatası açıkça döner.
  let yazmaHatasi = null
  if (kayitlar.length) {
    const { error } = await k.supabase.from('ehaciz_sonuclari').upsert(kayitlar, { onConflict: 'client_id,tur' })
    if (error) yazmaHatasi = error.message || 'bilinmeyen hata'
  }
  const hatalar = ['arac', 'banka'].filter(tur => !sonuc?.[tur]?.ok).map(tur => sonuc?.[tur]?.hata).filter(Boolean)
  if (yazmaHatasi) {
    return yanit({
      ok: false,
      durum: 'hata',
      error: 'Sorgu yapıldı ancak sonuç kaydedilemedi: ' + yazmaHatasi,
      hatalar,
    }, 502)
  }
  return yanit({ ok: kayitlar.length > 0, durum: 'bitti', hatalar })
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' } })
}
