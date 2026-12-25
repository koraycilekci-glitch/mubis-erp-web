// MUBIS - Cari Bilgi Sorgulama (VKN / TCKN -> unvan, ad-soyad, adres, vergi dairesi)
// POST /api/cari-sorgula  Body: { vkn?: "1234567890", tc?: "12345678901", vknler?: [...], clientId?: 123, saglayici?: "oto"|"gib"|"turmob" }
//
// Kaynaklar:
//  1) TURMOB e-Birlik Entegrasyon Anahtari (SMMM'nin kendi API key'i). Ayarlar >
//     Cari Sorgulama bolumunde saklanir (app_settings.turmob_api_key). Servis
//     adresi env.TURMOB_API_URL veya app_settings.turmob_api_url ile verilir.
//  2) GIB e-Arsiv SICIL_VEYA_MERNISTEN_BILGILERI_GETIR servisi (mevcut
//     /api/vkn-sorgula ile ayni). Musteri kartinda dvs_username/dvs_password
//     yoksa yoneticinin GIB hesabi (admin_gib_kullanici_kodu/admin_gib_parola)
//     kullanilir.
//
// Donus: { success, sonuclar: { [numara]: { vknTckn, unvan, adi, soyadi,
//          vergiDairesi, adres, il, ilce, kaynak } }, hatalar: { [numara]: mesaj } }
import { json, supabaseAdmin } from './_lib.js'

const EARSIV_BASE = 'https://earsivportal.efatura.gov.tr'
const MAX_TOPLU = 50

const rndCallId = () => {
  const p = () => Math.random().toString(16).substring(2, 8)
  return `${p()}${p()}-${p()}`
}
const msgText = (m) => (typeof m === 'string' ? m : m?.text) || ''

const formPost = async (url, params, env = null, token = '') => {
  const govde = new URLSearchParams(params).toString()
  const yardimci = String(env?.YARDIMCI_URL || '').replace(/\/+$/, '')
  const anahtar = String(env?.MUBIS_SUNUCU_ANAHTARI || '')
  if (yardimci && anahtar) {
    try {
      const yol = new URL(url).pathname
      const r = await fetch(yardimci + '/earsiv-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-mubis-key': anahtar },
        body: JSON.stringify({ yol, govde, token }),
        signal: AbortSignal.timeout(30000)
      })
      const j = await r.json().catch(() => null)
      if (!r.ok || !j || typeof j.body !== 'string') {
        throw new Error(j?.error || `e-Arsiv proxy hatasi (HTTP ${r.status})`)
      }
      if (j.status < 200 || j.status > 299) throw new Error(`GIB portal HTTP ${j.status}`)
      try { return JSON.parse(j.body) } catch { throw new Error('GIB portal yaniti okunamadi') }
    } catch (err) {
      if (!/proxy/i.test(String(err?.message || ''))) throw err
    }
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'
    },
    body: govde
  })
  if (!res.ok) throw new Error(`GIB portal HTTP ${res.status}`)
  return res.json()
}

async function portalGirisYap(kullaniciAdi, sifre, env) {
  const data = await formPost(`${EARSIV_BASE}/earsiv-services/assos-login`, {
    assoscmd: 'anologin',
    rtype: 'json',
    userid: kullaniciAdi,
    sifre,
    sifre2: sifre,
    parola: '1'
  }, env)
  if (!data?.token) {
    const msg = (data?.messages || []).map(msgText).filter(Boolean).join('; ') || 'GIB portal girisi basarisiz'
    throw new Error(msg)
  }
  return data.token
}

async function portalCikis(token, env) {
  if (!token) return
  try {
    await formPost(`${EARSIV_BASE}/earsiv-services/assos-login`, { assoscmd: 'logout', rtype: 'json', token }, env, token)
  } catch { /* yoksay */ }
}

const unwrapData = (d) => {
  if (d == null) return null
  let v = d
  if (typeof v === 'string') {
    try { v = JSON.parse(v) } catch { return null }
  }
  if (Array.isArray(v)) v = v[0] ?? null
  if (typeof v === 'string') {
    try { v = JSON.parse(v) } catch { return null }
  }
  return v && typeof v === 'object' ? v : null
}

async function gibSicilSorgula(token, vknTckn, env) {
  const resp = await formPost(`${EARSIV_BASE}/earsiv-services/dispatch`, {
    cmd: 'SICIL_VEYA_MERNISTEN_BILGILERI_GETIR',
    callid: rndCallId(),
    pageName: 'RG_BASITFATURA',
    token,
    jp: JSON.stringify({ vknTcknn: vknTckn })
  }, env, token)
  if (resp?.error) {
    const msg = (resp.messages || []).map(msgText).filter(Boolean).join('; ') || 'GIB sorgusu hata dondu'
    throw new Error(msg)
  }
  return unwrapData(resp?.data)
}

function gibKaydiniNormallestir(kayit, numara) {
  if (!kayit) return null
  const parca = (k) => String(kayit[k] || '').trim()
  const unvan = [kayit.unvan, kayit.unvan2].map(s => String(s || '').trim()).filter(Boolean).join(' ').trim()
  const adi = parca('adi')
  const soyadi = parca('soyadi')
  const adresParcalari = [
    [parca('cadde'), parca('apartmanAdi')].filter(Boolean).join(' '),
    [parca('disKapiNo'), parca('icKapiNo')].filter(Boolean).join('/'),
    [parca('ilce'), parca('il')].filter(Boolean).join(' - '),
    parca('postaKodu')
  ].filter(Boolean)
  const sonuc = {
    vknTckn: String(kayit.vknTcknn || numara),
    unvan: unvan || [adi, soyadi].filter(Boolean).join(' '),
    adi,
    soyadi,
    vergiDairesi: parca('vergiDairesi'),
    adres: adresParcalari.join(', '),
    il: parca('il'),
    ilce: parca('ilce'),
    ulkeAdi: parca('ulkeAdi'),
    kaynak: 'gib'
  }
  if (!sonuc.unvan && !sonuc.adi && !sonuc.vergiDairesi) return null
  return sonuc
}

// TURMOB e-Birlik adaptoru. Servis adresi ve yanit bicimi kurumdan kuruma
// degisebildigi icin esnek normalizasyon yapilir; adres yoksa net hata doner.
async function turmobSorgula(numaralar, apiKey, servisAdresi) {
  const base = String(servisAdresi || '').replace(/\/+$/, '')
  if (!base) throw new Error('TURMOB servis adresi tanimli degil')
  if (!apiKey) throw new Error('TURMOB API anahtari tanimli degil')
  const sonuclar = {}
  const hatalar = {}
  for (const numara of numaralar) {
    try {
      const r = await fetch(base, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'Authorization': 'Bearer ' + apiKey,
          'X-Api-Key': apiKey
        },
        body: JSON.stringify({ apiKey, vknTckn: numara, vkn: numara, tc: numara }),
        signal: AbortSignal.timeout(20000)
      })
      const text = await r.text()
      let j = null
      try { j = JSON.parse(text) } catch { /* html vb. */ }
      if (!r.ok || !j) throw new Error(`TURMOB HTTP ${r.status}`)
      const ham = j?.data ?? j?.result ?? j?.sonuc ?? j
      const kayit = Array.isArray(ham) ? ham[0] : ham
      if (!kayit || typeof kayit !== 'object') throw new Error('Kayit bulunamadi')
      const parca = (k) => String(kayit[k] || '').trim()
      const unvan = [kayit.unvan, kayit.unvan2, kayit.ticaretUnvani, kayit.firmaAdi, kayit.name].map(s => String(s || '').trim()).filter(Boolean).join(' ').trim()
        || [parca('ad'), parca('soyad')].filter(Boolean).join(' ')
        || [parca('adi'), parca('soyadi')].filter(Boolean).join(' ')
      if (!unvan) throw new Error('Kayit bulunamadi')
      sonuclar[numara] = {
        vknTckn: numara,
        unvan,
        adi: parca('adi') || parca('ad'),
        soyadi: parca('soyadi') || parca('soyad'),
        vergiDairesi: parca('vergiDairesi') || parca('vd'),
        adres: parca('adres') || parca('acikAdres'),
        il: parca('il'),
        ilce: parca('ilce'),
        kaynak: 'turmob'
      }
    } catch (err) {
      hatalar[numara] = err?.message || 'TURMOB sorgusu basarisiz'
    }
  }
  return { sonuclar, hatalar }
}

export async function onRequestOptions() {
  return new Response(null, { status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' } })
}

export async function onRequestPost({ request, env }) {
  const sb = supabaseAdmin(env)
  if (!sb) return json({ success: false, error: 'Sunucu yapilandirmasi eksik (service key)' }, 500)

  const authHeader = request.headers.get('authorization') || ''
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null
  if (!bearer) return json({ success: false, error: 'Oturum bilgisi bulunamadi' }, 401)
  let userData, userErr
  try { ({ data: userData, error: userErr } = await sb.auth.getUser(bearer)) } catch { return json({ success: false, error: 'Oturum doğrulama servisine ulaşılamadı' }, 503) }
  if (userErr || !userData?.user) return json({ success: false, error: 'Oturum dogrulanamadi' }, 401)

  let body = {}
  try { body = await request.json() } catch { return json({ success: false, error: 'Gecersiz istek' }, 400) }

  const listeGirdi = Array.isArray(body.vknler) ? body.vknler : [body.vkn, body.tc]
  const numaralar = [...new Set(listeGirdi.map(v => String(v || '').replace(/\D/g, '')).filter(Boolean))]
  if (!numaralar.length || numaralar.length > MAX_TOPLU || numaralar.some(v => !/^\d{10,11}$/.test(v))) {
    return json({ success: false, error: `Geçerli VKN (10 hane) veya TCKN (11 hane) girilmelidir (en fazla ${MAX_TOPLU})` }, 400)
  }

  let profile, pErr
  try {
    ;({ data: profile, error: pErr } = await sb.from('profiles').select('role,office_id').eq('id', userData.user.id).maybeSingle())
  } catch { return json({ success: false, error: 'Kullanıcı yetkisi doğrulanamadı' }, 503) }
  if (pErr || !profile || !['super_admin', 'admin', 'personel'].includes(profile.role)) {
    return json({ success: false, error: 'Bu işlem için yönetici yetkisi gerekli' }, 403)
  }
  const officeId = profile.office_id != null ? profile.office_id : 1

  // Ofis ayarlari
  const ayarlar = {}
  try {
    const { data } = await sb.from('app_settings').select('key,value').eq('office_id', officeId)
      .in('key', ['admin_gib_kullanici_kodu', 'admin_gib_parola', 'turmob_api_key', 'turmob_api_url', 'cari_sorgu_saglayici'])
    ;(data || []).forEach(r => { ayarlar[r.key] = r.value || '' })
  } catch { /* ayarlar okunamazsa GIB icin client bilgisi denenir */ }

  let kullaniciAdi = String(ayarlar.admin_gib_kullanici_kodu || '').trim()
  let sifre = String(ayarlar.admin_gib_parola || '').trim()
  if (body.clientId) {
    try {
      const { data: c } = await sb.from('clients').select('dvs_username,dvs_password,office_id').eq('id', Number(body.clientId)).maybeSingle()
      if (c && c.dvs_username && c.dvs_password && String(c.office_id) === String(officeId)) {
        kullaniciAdi = String(c.dvs_username).trim()
        sifre = String(c.dvs_password).trim()
      }
    } catch { /* yoksay */ }
  }

  const turmobKey = String(ayarlar.turmob_api_key || '').trim()
  const turmobUrl = String(ayarlar.turmob_api_url || env?.TURMOB_API_URL || '').trim()
  const istenen = String(body.saglayici || ayarlar.cari_sorgu_saglayici || 'oto').toLowerCase()
  const sonuclar = {}
  const hatalar = {}
  const notlar = []

  const turmobKullanilabilir = !!turmobKey && !!turmobUrl && istenen !== 'gib'
  if (turmobKullanilabilir) {
    const t = await turmobSorgula(numaralar, turmobKey, turmobUrl)
    Object.assign(sonuclar, t.sonuclar)
    Object.assign(hatalar, t.hatalar)
    notlar.push('TURMOB e-Birlik sorgusu kullanildi')
  }

  const kalan = numaralar.filter(n => !sonuclar[n])
  if (kalan.length && istenen !== 'turmob') {
    if (!kullaniciAdi || !sifre) {
      for (const n of kalan) if (!hatalar[n]) hatalar[n] = 'GIB_SIFRE_YOK: Ayarlar > GIB Bağlantı Merkezi veya müşteri kartındaki Dijital Vergi Dairesi bilgileri girilmemiş'
    } else {
      let token = null
      try {
        token = await portalGirisYap(kullaniciAdi, sifre, env)
        for (const n of kalan) {
          try {
            const kayit = await gibSicilSorgula(token, n, env)
            const norm = gibKaydiniNormallestir(kayit, n)
            if (norm) { sonuclar[n] = norm; delete hatalar[n] }
            else if (!hatalar[n]) hatalar[n] = 'Kayıt bulunamadı'
          } catch (err) {
            if (!hatalar[n]) hatalar[n] = err?.message || 'GIB sorgusu basarisiz'
          }
        }
        notlar.push('GIB e-Arşiv sicil sorgusu kullanildi')
      } catch (err) {
        for (const n of kalan) if (!hatalar[n]) hatalar[n] = err?.message || 'GIB girişi başarısız'
      } finally {
        await portalCikis(token, env)
      }
    }
  }

  return json({ success: true, sonuclar, hatalar, notlar })
}
