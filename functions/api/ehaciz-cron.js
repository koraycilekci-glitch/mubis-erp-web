// Otomatik e-Haciz sorgulama planı (VPS poller) + bildirim onay kuyruğu
//
// GET    ?sunucu=1  -> VPS: plan + aktif müşterilerin DVS giriş bilgileri (x-mubis-key)
// GET    (JWT)      -> admin: plan + onay bekleyen bildirimler
// POST   (JWT)      -> admin: aksiyon=plan (varsayılan) | onay | sil
// POST   ?sunucu=1  -> VPS: aksiyon=bildirim-talebi (yeni/kalkan hacizler onaya düşer)
// DELETE (JWT)      -> admin: plan iptal
// PATCH  (x-mubis-key) -> VPS sonuçları: ehaciz_sonuclari upsert
import { supabaseAdmin, json, normalizePhone } from './_lib'
import { planJsonOku, planJsonYaz, zamanlariNormalize } from './plan-store'

const PLAN_KEY = 'ehaciz_cron_v1'
// Onay bekleyen haciz bildirimleri (admin onaylayınca seçilen kanallardan gider)
const BEKLEYEN_KEY = 'ehaciz_bekleyen_v1'

function anahtarUydu(env, request) {
  const beklenen = env?.MUBIS_SUNUCU_ANAHTARI
  return Boolean(beklenen) && request.headers.get('x-mubis-key') === beklenen
}

async function jwtProfili(supabase, request) {
  const auth = request.headers.get('Authorization') || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!token) return null
  const { data } = await supabase.auth.getUser(token)
  if (!data?.user) return null
  const { data: prof } = await supabase.from('profiles').select('id, role, client_id, office_id').eq('id', data.user.id).maybeSingle()
  return prof || { id: data.user.id, role: null, client_id: null }
}

const adminMi = (p) => p && ['admin', 'personel', 'super_admin'].includes(String(p.role || ''))

const bekleyenOku = async (supabase) => {
  const deger = await planJsonOku(supabase, BEKLEYEN_KEY)
  return Array.isArray(deger?.kayitlar) ? deger.kayitlar : []
}
const bekleyenYaz = (supabase, kayitlar) =>
  planJsonYaz(supabase, BEKLEYEN_KEY, { kayitlar: Array.isArray(kayitlar) ? kayitlar : [], guncelleme: new Date().toISOString() })

// Basit tekrar anahtarı: aynı müşteri + tür + bildiri + tip tekrar kuyruğa girmez.
const bekleyenAnahtar = (k) => `${k.clientId}|${k.tur}|${k.bildiriNo}|${k.tip}`

function metinKisalt(s, n = 300) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, n)
}

function bildirimMetni(kayit) {
  const ad = kayit.musteri || 'Müşteri'
  const tur = kayit.tur === 'arac' ? 'Araç' : 'Banka'
  if (kayit.tip === 'kaldirildi') {
    return `${ad}: ${tur} haciz bildirisi kaldırıldı (${kayit.bildiriNo}).`
  }
  const tutar = kayit.tutar ? ` — ${kayit.tutar} TL` : ''
  const detay = kayit.ozet ? ` (${kayit.ozet})` : ''
  return `${ad}: yeni ${tur.toLowerCase()} e-Haciz bildirisi (${kayit.bildiriNo})${tutar}${detay}.`
}

async function whatsappGonder(supabase, clientId, telefon, mesaj) {
  const { data: satirlar } = await supabase.from('app_settings')
    .select('key, value')
    .in('key', ['whatsapp_channel', 'whatsapp_access_token', 'whatsapp_phone_number_id'])
  const ayar = {}
  ;(satirlar || []).forEach(r => { if (r.value) ayar[r.key] = r.value })
  if (ayar.whatsapp_channel === 'web') return { atlandi: 'whatsapp-web-kanali' }
  if (!ayar.whatsapp_access_token || !ayar.whatsapp_phone_number_id) return { atlandi: 'whatsapp-ayari-eksik' }
  const tel = normalizePhone(telefon)
  if (!tel || tel.length < 12) return { atlandi: 'telefon-yok' }
  try {
    const r = await fetch(`https://graph.facebook.com/v18.0/${ayar.whatsapp_phone_number_id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ayar.whatsapp_access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp', recipient_type: 'individual', to: tel,
        type: 'text', text: { body: mesaj }
      })
    })
    const j = await r.json().catch(() => ({}))
    await supabase.from('whatsapp_logs').insert({
      client_id: clientId, beyan_type: 'ehaciz', year: new Date().getFullYear(),
      document_type: 'ehaciz_bildirim', phone: tel, email: '', channel: 'whatsapp',
      message_id: j?.messages?.[0]?.id || '', status: r.ok ? 'sent' : 'failed',
      sent_at: new Date().toISOString()
    }).then(() => null, () => null)
    return r.ok ? { gonderildi: true } : { hata: metinKisalt(j?.error?.message || r.status, 160) }
  } catch (e) {
    return { hata: metinKisalt(e?.message, 160) }
  }
}

async function epostaGonder(request, client, konu, mesaj) {
  const eposta = String(client?.email || '').trim()
  if (!eposta) return { atlandi: 'eposta-yok' }
  try {
    const kok = new URL(request.url).origin
    const r = await fetch(`${kok}/api/send-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toEmail: eposta, toName: client?.company_name || client?.name || '', subject: konu, message: mesaj })
    })
    if (!r.ok) return { hata: `smtp-${r.status}` }
    return { gonderildi: true }
  } catch (e) {
    return { hata: metinKisalt(e?.message, 160) }
  }
}

export async function onRequestGet({ env, request }) {
  const supabase = supabaseAdmin(env)
  if (!supabase) return json({ error: 'Supabase kimlik bilgileri eksik' }, 500)
  const url = new URL(request.url)

  // --- VPS poller ---
  if (url.searchParams.get('sunucu') === '1') {
    if (!anahtarUydu(env, request)) return json({ ok: false, error: 'yetkisiz' }, 401)
    const [{ data: musteriler }, plan] = await Promise.all([
      supabase.from('clients')
        .select('id,name,short_name,vkn,tax_no,dvs_username,dvs_password,close_date,transfer_out_date,oda_dernek,type')
        .order('name', { ascending: true }),
      planJsonOku(supabase, PLAN_KEY)
    ])
    const aktifler = (musteriler || [])
      .filter(m => !m.close_date && !m.transfer_out_date && m.dvs_username && m.dvs_password)
      .map(({ close_date, transfer_out_date, dvs_password, ...rest }) => ({ ...rest, parolaVar: true }))
    const { data: sonuclar } = await supabase.from('ehaciz_sonuclari').select('client_id,tur,son_basarili_sorgu,son_hata')
    return json({ ok: true, plan: plan || {}, musteriler: aktifler, sonuclar: sonuclar || [] })
  }

  // --- Admin UI ---
  const prof = await jwtProfili(supabase, request)
  if (!adminMi(prof)) return json({ ok: false, error: 'yetkisiz' }, 401)
  const [plan, bekleyen] = await Promise.all([planJsonOku(supabase, PLAN_KEY), bekleyenOku(supabase)])
  return json({ ok: true, plan: plan || null, bekleyen })
}

export async function onRequestPost({ env, request }) {
  const supabase = supabaseAdmin(env)
  if (!supabase) return json({ error: 'Supabase kimlik bilgileri eksik' }, 500)
  const url = new URL(request.url)
  let govde = {}
  try { govde = await request.json() } catch { return json({ ok: false, error: 'geçersiz gövde' }, 400) }

  // --- VPS: onaya bildirim talebi ekle ---
  if (url.searchParams.get('sunucu') === '1') {
    if (!anahtarUydu(env, request)) return json({ ok: false, error: 'yetkisiz' }, 401)
    if (govde.aksiyon !== 'bildirim-talebi') return json({ ok: false, error: 'geçersiz aksiyon' }, 400)
    const clientId = Number(govde.clientId)
    if (!Number.isSafeInteger(clientId) || clientId <= 0) return json({ ok: false, error: 'geçersiz client_id' }, 400)
    const degisimler = (Array.isArray(govde.degisimler) ? govde.degisimler : [])
      .filter(d => d && d.bildiriNo && ['yeni', 'kaldirildi'].includes(d.tip) && ['arac', 'banka'].includes(d.tur))
      .slice(0, 200)
    if (!degisimler.length) return json({ ok: true, eklenen: 0 })
    const mevcut = await bekleyenOku(supabase)
    const anahtarlar = new Set(mevcut.map(bekleyenAnahtar))
    const eklenen = []
    for (const d of degisimler) {
      const kayit = {
        id: `${clientId}-${d.tur}-${d.bildiriNo}-${d.tip}-${Date.now()}`,
        clientId,
        musteri: metinKisalt(govde.musteri || '', 160),
        tur: d.tur,
        bildiriNo: String(d.bildiriNo).slice(0, 200),
        tip: d.tip,
        tutar: metinKisalt(d.tutar || '', 40),
        vergiDairesi: metinKisalt(d.vergiDairesi || '', 160),
        ozet: metinKisalt(d.ozet || '', 200),
        olusturma: new Date().toISOString()
      }
      const anahtar = bekleyenAnahtar(kayit)
      if (anahtarlar.has(anahtar)) continue
      anahtarlar.add(anahtar)
      eklenen.push(kayit)
    }
    if (!eklenen.length) return json({ ok: true, eklenen: 0 })
    const yeniListe = [...mevcut, ...eklenen].slice(-500)
    const ok = await bekleyenYaz(supabase, yeniListe)
    if (!ok) return json({ ok: false, error: 'Onay kuyruğu kaydedilemedi' }, 500)

    // Personel panelinde görünsün: tek özet bildirim. Bağlantı, bildirimin
    // sahibi müşterinin e-Haciz ekranını açar (Ayarlar değil).
    await supabase.from('notifications').insert({
      client_id: clientId,
      audience: 'admin',
      type: 'ehaciz',
      title: eklenen.some(e => e.tip === 'kaldirildi') ? 'e-Haciz değişikliği (onay bekliyor)' : 'Yeni e-Haciz (onay bekliyor)',
      message: `${metinKisalt(govde.musteri || 'Müşteri', 80)} için ${eklenen.length} haciz bildirimi onayınızı bekliyor.`,
      route: `/admin/sgk-vergi-sorgulamalar/ehaciz?clientId=${clientId}`,
      metadata: { kaynak: 'ehaciz-otomatik', adet: eklenen.length }
    }).then(() => null, () => null)
    return json({ ok: true, eklenen: eklenen.length })
  }

  const prof = await jwtProfili(supabase, request)
  if (!adminMi(prof)) return json({ ok: false, error: 'yetkisiz' }, 401)
  const aksiyon = String(govde.aksiyon || 'plan')

  // --- Onay bekleyen bildirimleri sil (göndermeden) ---
  if (aksiyon === 'sil') {
    const idler = new Set((Array.isArray(govde.idler) ? govde.idler : []).map(String))
    if (!idler.size) return json({ ok: false, error: 'Kayıt seçilmedi' }, 400)
    const mevcut = await bekleyenOku(supabase)
    const kalan = mevcut.filter(k => !idler.has(String(k.id)))
    const ok = await bekleyenYaz(supabase, kalan)
    return ok ? json({ ok: true, silinen: mevcut.length - kalan.length }) : json({ ok: false, error: 'Silinemedi' }, 500)
  }

  // --- Onayla ve seçilen kanallardan gönder ---
  if (aksiyon === 'onay') {
    const idler = new Set((Array.isArray(govde.idler) ? govde.idler : []).map(String))
    if (!idler.size) return json({ ok: false, error: 'Bildirim seçilmedi' }, 400)
    const kanallar = {
      portal: govde.kanallar?.portal !== false,
      whatsapp: govde.kanallar?.whatsapp === true,
      email: govde.kanallar?.email === true
    }
    if (!kanallar.portal && !kanallar.whatsapp && !kanallar.email) {
      return json({ ok: false, error: 'En az bir bildirim kanalı seçin.' }, 400)
    }
    const mevcut = await bekleyenOku(supabase)
    const secilen = mevcut.filter(k => idler.has(String(k.id)))
    if (!secilen.length) return json({ ok: false, error: 'Seçilen bildirimler bulunamadı' }, 404)

    const sonuc = { gonderilen: 0, atlanan: 0, hatalar: [] }
    const istemciOnbellek = new Map()
    for (const kayit of secilen) {
      let client = istemciOnbellek.get(kayit.clientId)
      if (client === undefined) {
        const { data } = await supabase.from('clients')
          .select('id,name,company_name,email,phone,whatsapp,whatsapp_opt_out')
          .eq('id', kayit.clientId).maybeSingle()
        client = data || null
        istemciOnbellek.set(kayit.clientId, client)
      }
      const metin = bildirimMetni(kayit)
      const portalMetni = kayit.tip === 'kaldirildi'
        ? `Hesabınıza ait e-Haciz bildirisi kaldırıldı (${kayit.bildiriNo}). Detay için MUBİS portalınıza giriş yapabilirsiniz.`
        : `Hesabınıza ait yeni e-Haciz bildirisi bulunmaktadır (${kayit.bildiriNo}). Detay için MUBİS portalınıza giriş yapabilirsiniz.`

      if (kanallar.portal) {
        const { error } = await supabase.from('client_messages').insert({
          client_id: kayit.clientId,
          sender: 'admin',
          sender_name: 'MUBİS',
          title: kayit.tip === 'kaldirildi' ? 'e-Haciz kaldırıldı' : 'e-Haciz bildirimi',
          message: portalMetni,
          assistant_message: portalMetni,
          priority: 'onemli',
          action_type: 'bilgi',
          action_label: 'Detayı Gör',
          action_url: '/portal?tab=tebligatlarim',
          channels: ['portal'],
          created_at: new Date().toISOString()
        })
        if (error) sonuc.hatalar.push(`portal: ${metinKisalt(error.message, 120)}`)
        else sonuc.gonderilen++
      }

      if (kanallar.whatsapp) {
        if (client?.whatsapp_opt_out) sonuc.atlanan++
        else {
          const wa = await whatsappGonder(supabase, kayit.clientId, client?.whatsapp || client?.phone, `${metin}\n\nMUBİS ERP`)
          if (wa.gonderildi) sonuc.gonderilen++
          else if (wa.hata) sonuc.hatalar.push(`whatsapp: ${wa.hata}`)
          else sonuc.atlanan++
        }
      }

      if (kanallar.email) {
        const ep = await epostaGonder(request, client,
          kayit.tip === 'kaldirildi' ? 'e-Haciz bildirisi kaldırıldı' : 'Yeni e-Haciz bildirisi',
          `${metin}\n\nBu bilgi GİB e-Haciz sorgusuyla üretilmiştir; hukuki ihtilaflarda vergi dairesi kayıtları esas alınır.`)
        if (ep.gonderildi) sonuc.gonderilen++
        else if (ep.hata) sonuc.hatalar.push(`eposta: ${ep.hata}`)
        else sonuc.atlanan++
      }
    }
    const kalan = mevcut.filter(k => !idler.has(String(k.id)))
    await bekleyenYaz(supabase, kalan)
    return json({ ok: true, ...sonuc, kalan: kalan.length })
  }

  // --- Plan kaydet ---
  const zamanlar = zamanlariNormalize(govde.zamanlar)
  if (!zamanlar.length) return json({ ok: false, error: 'En az bir gün ve saat girin.' }, 400)

  const plan = {
    aktif: govde.aktif !== false,
    zamanlar,
    gunler_ay: zamanlar[0].gunler_ay,
    saat: zamanlar[0].saat,
    // Uyarı kanalları (müşteriye onaydan sonra gönderilir)
    admin_uyari: govde.admin_uyari !== false,
    musteri_uyari: govde.musteri_uyari !== false,
    kanal_portal: govde.kanal_portal !== false,
    kanal_whatsapp: govde.kanal_whatsapp === true,
    kanal_email: govde.kanal_email === true,
    guncelleme: new Date().toISOString()
  }
  const ok = await planJsonYaz(supabase, PLAN_KEY, plan)
  if (!ok) return json({ ok: false, error: 'Plan kaydedilemedi' }, 500)
  return json({ ok: true, plan })
}

export async function onRequestDelete({ env, request }) {
  const supabase = supabaseAdmin(env)
  if (!supabase) return json({ error: 'Supabase kimlik bilgileri eksik' }, 500)
  const prof = await jwtProfili(supabase, request)
  if (!adminMi(prof)) return json({ ok: false, error: 'yetkisiz' }, 401)
  await planJsonYaz(supabase, PLAN_KEY, null)
  return json({ ok: true })
}

// VPS: sonuçları yaz
export async function onRequestPatch({ env, request }) {
  const supabase = supabaseAdmin(env)
  if (!supabase) return json({ error: 'Supabase kimlik bilgileri eksik' }, 500)
  if (!anahtarUydu(env, request)) return json({ ok: false, error: 'yetkisiz' }, 401)
  let govde = {}
  try { govde = await request.json() } catch { return json({ ok: false, error: 'geçersiz gövde' }, 400) }

  const clientId = Number(govde.client_id)
  if (!Number.isSafeInteger(clientId) || clientId <= 0) return json({ ok: false, error: 'geçersiz client_id' }, 400)

  const simdi = new Date().toISOString()
  if (govde.hata) {
    for (const tur of ['arac', 'banka']) {
      await supabase.from('ehaciz_sonuclari')
        .update({ son_hata: String(govde.hata).slice(0, 500) })
        .match({ client_id: clientId, tur })
    }
    return json({ ok: true, hata: true })
  }

  const kayitlar = ['arac', 'banka']
    .filter(tur => govde.sonuc?.[tur]?.ok)
    .map(tur => ({
      client_id: clientId,
      tur,
      kayitlar: Array.isArray(govde.sonuc[tur].kayitlar) ? govde.sonuc[tur].kayitlar : [],
      son_basarili_sorgu: simdi,
      son_hata: null
    }))
  if (kayitlar.length) {
    const { error } = await supabase.from('ehaciz_sonuclari').upsert(kayitlar, { onConflict: 'client_id,tur' })
    if (error) return json({ ok: false, error: error.message }, 502)
  }
  return json({ ok: true, kayit: kayitlar.length })
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization,content-type,x-mubis-key',
      'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS'
    }
  })
}
