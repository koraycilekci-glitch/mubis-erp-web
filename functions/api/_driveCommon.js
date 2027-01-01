// MUBIS - Google Drive ortak yardimcilari (Cloudflare Pages Functions)
// functions/api/_driveCommon.js  -> "_" onekli dosyalar route olarak servis edilmez.
//
// Kimlik: OAuth2 refresh token (Cloudflare env: GOOGLE_REFRESH_TOKEN) veya
// Supabase app_settings tablosundaki 'google_drive_refresh_token' kaydi.

import { createClient } from '@supabase/supabase-js'
import { lisansDurumu } from './_lisansCommon.js'

export const DRIVE_API = 'https://www.googleapis.com/drive/v3'
export const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const SB_URL = 'https://gxuqrxmpgoeyykoolmwv.supabase.co'

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
}

export const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Cache-Control': 'private, no-store', 'Content-Type': 'application/json', ...extra } })

export function supabaseAdmin(env) {
  const key = env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_SERVICE_KEY
  if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY tanimli degil')
  return createClient(SB_URL, key, { auth: { autoRefreshToken: false, persistSession: false } })
}

// Cagiranin oturumunu dogrular; profilini dondurur.
export async function dogrulaKullanici(request, env) {
  const auth = request.headers.get('Authorization') || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!token) return { ok: false, kod: 401, hata: 'Oturum bilgisi bulunamadi' }
  try {
    const r = await fetch(`${SB_URL}/auth/v1/user`, {
      headers: {
        apikey: env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_SERVICE_KEY || '',
        Authorization: `Bearer ${token}`,
      },
    })
    if (!r.ok) return { ok: false, kod: 401, hata: 'Oturum dogrulanamadi' }
    const u = await r.json()
    const admin = supabaseAdmin(env)
    const { data: profil } = await admin
      .from('profiles')
      .select('id, role, office_id, name')
      .eq('id', u?.id || '')
      .maybeSingle()

    // ---- Lisans kontrolü (dış ofisler) ----
    // Muaf ofisler + super_admin her zaman geçer; diğer ofislerde aktif lisans
    // veya açık deneme süresi yoksa 402 döner (API tüm ağır uçlarda korunur).
    if (profil && profil.role !== 'super_admin') {
      try {
        const durum = await lisansDurumu(admin, env, profil.office_id)
        if (durum.gerekli) {
          return { ok: false, kod: 402, hata: 'LISANS_GEREKLI: Ofisinizin lisans süresi dolmuş. Ayarlar > Lisans bölümünden talep kodu üreterek lisans kodu alın.', lisans: durum }
        }
      } catch { /* lisans tabloları yoksa kilitlemeyelim */ }
    }

    return { ok: true, kullanici: u, profil: profil || null, admin }
  } catch (e) {
    return { ok: false, kod: 500, hata: e?.message || 'Oturum kontrol hatasi' }
  }
}

// Refresh token'i okur. Panelden yapilan yeniden yetkilendirme app_settings'e
// yazar ve bu kayit ORTAM DEGISKENINDEN ONCELIKLIDIR. Aksi halde ortamda kalan
// eski/iptal edilmis token her zaman kazanir; kullanici panelden "yeniden
// bagla" yapsa bile baglanti invalid_grant ile calismaya devam eder.
export async function refreshTokenGetir(admin, env) {
  try {
    const { data } = await admin
      .from('app_settings')
      .select('value')
      .eq('office_id', 1)
      .eq('key', 'google_drive_refresh_token')
      .maybeSingle()
    if (data?.value) return data.value
  } catch { /* app_settings okunamazsa ortam degiskenine dus */ }
  return env?.GOOGLE_REFRESH_TOKEN || ''
}

// Baglanti koptugunda (refresh token reddedildi) admin ziline tek seferlik
// bildirim birakir. Kullanici bildirime tiklayinca Ayarlar > Depolama'da
// "Google Drive Bagla" akisi otomatik baslar (2 tikta yeniden baglanti).
// Ayni tip bildirim 24 saatte birden fazla olusturulmaz (spam korumasi).
async function koptuBildirimOlustur(admin, hataMesaji) {
  try {
    const { data: son } = await admin
      .from('notifications')
      .select('created_at')
      .eq('type', 'drive_baglanti')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (son?.created_at && Date.now() - Date.parse(son.created_at) < 24 * 3600 * 1000) return
    await admin.from('notifications').insert({
      audience: 'admin',
      type: 'drive_baglanti',
      title: 'Google Drive bağlantısı koptu',
      message: 'Drive yetki anahtarı Google tarafından reddedildi. Bildirime tıklayıp onay vererek yeniden bağlanabilirsiniz.',
      route: '/admin/ayarlar?drive=koptu',
      metadata: { office_id: 1, hata: String(hataMesaji || '').slice(0, 200) },
    })
  } catch { /* bildirim asil akisi asla bloklamamali */ }
}

// Access token uretir: { ok, token } | { ok:false, hata }
let accessTokenCache = null

export async function accessTokenAl(admin, env) {
  const clientId = env?.GOOGLE_CLIENT_ID
  const clientSecret = env?.GOOGLE_CLIENT_SECRET
  if (!clientId || !clientSecret) {
    return { ok: false, hata: 'GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET tanimli degil' }
  }
  const refreshToken = await refreshTokenGetir(admin, env)
  if (!refreshToken) {
    return { ok: false, hata: 'Google Drive yetkilendirilmedi. /api/drive-auth?action=start ile baglanti kurun.' }
  }

  const cacheKey = JSON.stringify([clientId, clientSecret, refreshToken])
  if (accessTokenCache?.key === cacheKey && accessTokenCache.expiresAt > Date.now()) {
    return { ok: true, token: accessTokenCache.token, expiresIn: Math.floor((accessTokenCache.expiresAt - Date.now()) / 1000) }
  }
  const govde = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  })
  const yanit = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: govde.toString(),
  })
  const j = await yanit.json().catch(() => ({}))
  if (!yanit.ok || !j.access_token) {
    const mesaj = j?.error_description || j?.error || `HTTP ${yanit.status}`
    // Refresh token varken Google reddettiyse baglanti kopmus demektir
    // (invalid_grant / iptal / sure dolusu): zil bildirimi olustur.
    await koptuBildirimOlustur(admin, mesaj)
    return { ok: false, hata: 'Google token yenilenemedi: ' + mesaj }
  }
  const expiresIn = Math.max(0, Number(j.expires_in) || 3300)
  accessTokenCache = { key: cacheKey, token: j.access_token, expiresAt: Date.now() + Math.max(0, expiresIn - 120) * 1000 }
  return { ok: true, token: j.access_token, expiresIn }
}

export const driveHeaders = (token) => ({ Authorization: 'Bearer ' + token })

// Klasoru bulur, yoksa olusturur. parentId bos ise 'root'.
export async function klasorBulVeyaOlustur(token, ad, parentId) {
  const guvenliAd = String(ad || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'")
  const q = [
    `name = '${guvenliAd}'`,
    "mimeType = 'application/vnd.google-apps.folder'",
    'trashed = false',
    parentId ? `'${parentId}' in parents` : "'root' in parents",
  ].join(' and ')

  const ara = await fetch(
    `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=1`,
    { headers: driveHeaders(token) }
  )
  const araJson = await ara.json().catch(() => ({}))
  if (ara.ok && araJson?.files?.[0]?.id) return araJson.files[0].id

  const olustur = await fetch(`${DRIVE_API}/files?fields=id`, {
    method: 'POST',
    headers: { ...driveHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: String(ad || 'klasor'),
      mimeType: 'application/vnd.google-apps.folder',
      parents: parentId ? [parentId] : undefined,
    }),
  })
  const oj = await olustur.json().catch(() => ({}))
  if (!olustur.ok || !oj.id) {
    throw new Error('Klasor olusturulamadi: ' + (oj?.error?.message || `HTTP ${olustur.status}`))
  }
  return oj.id
}

// Klasör adı karşılaştırması için normalleştirme: büyük harf, Türkçe karakter
// sadeleştirme, noktalama ve boşluk atma. "BOAZ" ~ "BOAZ LTD ŞTİ" eşleşsin.
export function klasorAdiNormalize(deger) {
  return String(deger || '')
    .toLocaleUpperCase('tr')
    .replace(/İ/g, 'I').replace(/Ş/g, 'S').replace(/Ğ/g, 'G')
    .replace(/Ü/g, 'U').replace(/Ö/g, 'O').replace(/Ç/g, 'C').replace(/ı/g, 'I')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]/g, '')
}

// MÜŞTERİ KLASÖRÜ: aynı müşteri için İKİNCİ klasör açılmasını engeller.
// Önce tam adla arar; bulamazsa mevcut klasörleri normalize edilmiş adla
// karşılaştırır (biri digerini iceriyorsa ayni musteri sayilir). Aynı adlı
// birden çok klasör varsa EN ÇOK ÖĞE içeren seçilir (asıl klasör odur).
// Eşleşme yoksa yeni klasör açar.
export async function musteriKlasoruBul(token, ad, parentId) {
  const istenen = String(ad || '').trim()
  if (!istenen) return klasorBulVeyaOlustur(token, 'MUSTERI', parentId)

  const q = [
    "mimeType = 'application/vnd.google-apps.folder'",
    'trashed = false',
    parentId ? `'${parentId}' in parents` : "'root' in parents",
  ].join(' and ')
  const liste = await fetch(
    `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name,createdTime)&pageSize=1000`,
    { headers: driveHeaders(token) }
  )
  const lj = await liste.json().catch(() => ({}))
  const klasorler = Array.isArray(lj?.files) ? lj.files : []

  const anahtar = klasorAdiNormalize(istenen)
  const adaylar = anahtar ? klasorler.filter(k => {
    const n = klasorAdiNormalize(k.name)
    if (!n) return false
    // Biri digerini iceriyorsa (en az 4 karakter) ayni musteri kabul edilir.
    if (n === anahtar) return true
    const kisa = n.length <= anahtar.length ? n : anahtar
    const uzun = n.length <= anahtar.length ? anahtar : n
    return kisa.length >= 4 && uzun.startsWith(kisa)
  }) : []

  if (adaylar.length) {
    if (adaylar.length === 1) return adaylar[0].id
    return (await enDoluMusteriKlasoru(token, adaylar, istenen)).id
  }

  // Yeni klasör
  const olustur = await fetch(`${DRIVE_API}/files?fields=id`, {
    method: 'POST',
    headers: { ...driveHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: istenen,
      mimeType: 'application/vnd.google-apps.folder',
      parents: parentId ? [parentId] : undefined,
    }),
  })
  const oj = await olustur.json().catch(() => ({}))
  if (!olustur.ok || !oj.id) {
    throw new Error('Musteri klasoru olusturulamadi: ' + (oj?.error?.message || `HTTP ${olustur.status}`))
  }
  return oj.id
}

// Aynı müşteriye ait birden çok klasör arasından birincil olanı seçer:
// tam ad eşleşmesi > en çok öğe > en eski oluşturulma.
async function enDoluMusteriKlasoru(token, adaylar, istenen) {
  const tamlar = adaylar.filter(k => String(k.name || '').trim() === istenen)
  const havuz = tamlar.length ? tamlar : adaylar
  let enIyi = havuz[0]
  let enIyiSayi = await klasorOgeSayisi(token, enIyi.id)
  for (const k of havuz.slice(1)) {
    const sayi = await klasorOgeSayisi(token, k.id)
    if (sayi > enIyiSayi) { enIyi = k; enIyiSayi = sayi; continue }
    if (sayi === enIyiSayi) {
      const t = Date.parse(k.createdTime || '') || Number.MAX_SAFE_INTEGER
      const mevcut = Date.parse(enIyi.createdTime || '') || Number.MAX_SAFE_INTEGER
      if (t < mevcut) enIyi = k
    }
  }
  return enIyi
}

async function klasorOgeSayisi(token, klasorId) {
  const r = await fetch(
    `${DRIVE_API}/files?q=${encodeURIComponent(`'${klasorId}' in parents and trashed = false`)}&fields=files(id)&pageSize=1000`,
    { headers: driveHeaders(token) }
  )
  const j = await r.json().catch(() => ({}))
  return Array.isArray(j?.files) ? j.files.length : 0
}

// Bir klasörün doğrudan alt öğeleri (dosya + klasör).
async function klasorAltOgreneleri(token, klasorId) {
  const cikti = []
  let pageToken = ''
  for (let sayfa = 0; sayfa < 20; sayfa++) {
    const params = new URLSearchParams({
      q: `'${String(klasorId).replace(/'/g, "\\'")}' in parents and trashed = false`,
      fields: 'files(id,name,mimeType),nextPageToken',
      pageSize: '1000',
    })
    if (pageToken) params.set('pageToken', pageToken)
    const yanit = await fetch(`${DRIVE_API}/files?${params}`, { headers: driveHeaders(token) })
    const j = await yanit.json().catch(() => ({}))
    if (!yanit.ok) throw new Error('Klasor icerigi okunamadi: ' + (j?.error?.message || `HTTP ${yanit.status}`))
    cikti.push(...(j.files || []))
    pageToken = j.nextPageToken
    if (!pageToken) break
  }
  return cikti
}

// Bir öğeyi başka klasöre taşır (tek ebeveyn varsayımıyla removeParents=eski).
async function ogeTasi(token, oge, hedefKlasorId) {
  const params = new URLSearchParams({
    addParents: hedefKlasorId,
    removeParents: String(oge.parentId || ''),
    fields: 'id,name,parents',
  })
  const yanit = await fetch(`${DRIVE_API}/files/${encodeURIComponent(oge.id)}?${params}`, {
    method: 'PATCH',
    headers: { ...driveHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  const j = await yanit.json().catch(() => ({}))
  if (!yanit.ok) throw new Error(`Tasima basarisiz (${oge.name || oge.id}): ` + (j?.error?.message || `HTTP ${yanit.status}`))
  return j
}

// Aynı müşteriye ait DAĞINIK klasörleri TEK klasörde birleştirir.
// 1) parentId altındaki klasörler taranır, normalize ad benzerliğine göre
//    aynı müşteriye ait olanlar gruplanır.
// 2) Birincil klasör seçilir: tam ad eşleşmesi > en çok öğe > en eski.
// 3) Diğer klasörlerdeki TÜM dosya/klasörler birincil klasöre taşınır.
// 4) Boşalan klasörler çöp kutusuna gönderilir (silinmez, geri alınabilir).
// kuruCalistir: true ise hiçbir şey taşınmaz, yalnız plan döner.
export async function musteriKlasorleriniBirlestir(token, { ad = '', parentId = '', kuruCalistir = false } = {}) {
  const q = [
    "mimeType = 'application/vnd.google-apps.folder'",
    'trashed = false',
    parentId ? `'${String(parentId).replace(/'/g, "\\'")}' in parents` : "'root' in parents",
  ].join(' and ')
  const liste = await fetch(
    `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name,createdTime)&pageSize=1000&orderBy=createdTime`,
    { headers: driveHeaders(token) }
  )
  const lj = await liste.json().catch(() => ({}))
  if (!liste.ok) throw new Error('Klasor listesi okunamadi: ' + (lj?.error?.message || `HTTP ${liste.status}`))
  const klasorler = Array.isArray(lj?.files) ? lj.files : []

  const hedefAnahtar = klasorAdiNormalize(ad)
  const gruplar = new Map()
  for (const k of klasorler) {
    const n = klasorAdiNormalize(k.name)
    if (!n) continue
    // Belirli bir müşteri verilmişse yalnız ona benzeyenler; verilmemişse
    // tüm klasörleri kendi normalize adına göre grupla (tam eşleşme).
    if (hedefAnahtar) {
      const kisa = n.length <= hedefAnahtar.length ? n : hedefAnahtar
      const uzun = n.length <= hedefAnahtar.length ? hedefAnahtar : n
      const benzer = n === hedefAnahtar || (kisa.length >= 4 && uzun.startsWith(kisa))
      if (!benzer) continue
    }
    const anahtar = hedefAnahtar || n
    if (!gruplar.has(anahtar)) gruplar.set(anahtar, [])
    gruplar.get(anahtar).push(k)
  }

  const rapor = []
  for (const [anahtar, uyeler] of gruplar) {
    if (uyeler.length < 2) continue
    // Birincil: tam ad eşleşmesi, yoksa en çok öğe, yoksa en eski (createdTime sıralı)
    let birincil = hedefAnahtar
      ? uyeler.find(k => klasorAdiNormalize(k.name) === hedefAnahtar)
      : null
    if (!birincil) {
      const sayilar = []
      for (const k of uyeler) {
        const alt = await klasorAltOgreneleri(token, k.id).catch(() => [])
        sayilar.push({ klasor: k, adet: alt.length })
      }
      sayilar.sort((a, b) => (b.adet - a.adet) || String(a.klasor.createdTime || '').localeCompare(String(b.klasor.createdTime || '')))
      birincil = sayilar[0]?.klasor || uyeler[0]
    }

    const digerleri = uyeler.filter(k => k.id !== birincil.id)
    const detay = { birincil: { id: birincil.id, ad: birincil.name }, tasinan: 0, birlestirilen: [], copKutusu: [], hatalar: [] }

    for (const kaynak of digerleri) {
      const alt = await klasorAltOgreneleri(token, kaynak.id).catch(e => { detay.hatalar.push(`${kaynak.name}: ${e.message}`); return [] })
      if (!kuruCalistir) {
        for (const oge of alt) {
          try {
            await ogeTasi(token, { ...oge, parentId: kaynak.id }, birincil.id)
            detay.tasinan++
          } catch (e) {
            detay.hatalar.push(`${kaynak.name}/${oge.name}: ${e.message}`)
          }
        }
      } else {
        detay.tasinan += alt.length
      }
      detay.birlestirilen.push({ id: kaynak.id, ad: kaynak.name, ogeSayisi: alt.length })

      // Boşalan kaynak klasörü çöp kutusuna gönder (yalnız taşıma başarılıysa)
      if (!kuruCalistir) {
        const kalan = await klasorAltOgreneleri(token, kaynak.id).catch(() => null)
        if (kalan && kalan.length === 0) {
          const sil = await fetch(`${DRIVE_API}/files/${encodeURIComponent(kaynak.id)}`, {
            method: 'PATCH',
            headers: { ...driveHeaders(token), 'Content-Type': 'application/json' },
            body: JSON.stringify({ trashed: true }),
          })
          if (sil.ok) detay.copKutusu.push({ id: kaynak.id, ad: kaynak.name })
          else detay.hatalar.push(`${kaynak.name}: cop kutusuna gonderilemedi`)
        } else if (kalan === null) {
          detay.hatalar.push(`${kaynak.name}: bosaltildi mi dogrulanamadi`)
        }
      }
    }
    rapor.push({ anahtar, ...detay })
  }
  return { ok: true, kuruCalistir, toplamGrup: rapor.length, gruplar: rapor }
}

// Yol parcalarini sirayla olusturup son klasor id'sini dondurur.
// musteriIndeksi verilirse o seviyede "musteri klasoru" aramasi yapilir
// (normalize ad esleşmesi + en dolu klasor), boylece ayni musteri icin
// ikinci klasor acilmaz.
export async function klasorYoluHazirla(token, kokId, parcalar, secenekler = {}) {
  const musteriIndeksi = Number.isInteger(secenekler.musteriIndeksi) ? secenekler.musteriIndeksi : -1
  let parent = kokId || 'root'
  for (let i = 0; i < parcalar.length; i++) {
    const p = parcalar[i]
    if (!p) continue
    parent = i === musteriIndeksi
      ? await musteriKlasoruBul(token, p, parent)
      : await klasorBulVeyaOlustur(token, p, parent)
  }
  return parent
}
