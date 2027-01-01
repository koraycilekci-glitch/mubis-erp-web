// MUBIS - Duyuru Merkezi > Otomatik Mesaj (vergi takvimi odeme hatirlatmasi)
//
// Son odeme gununden BIR GUN ONCE, secili musterilere o gune ait odemeleri
// hatirlatan WhatsApp mesaji gonderir. Kalemler aylik beyan takibindeki
// (beyan_profile) mükellefiyetlere gore belirlenir:
//   KDV (ayin 28'i), KDV2 (25'i), aylik Muhtasar (26'si),
//   Poset / GEKAP (3 aylık: çeyrek sonunu izleyen ayın son günü),
//   Gecici Vergi (17'si), SGK Sigorta Primi (ay sonu), BAGKUR Primi (ay sonu,
//   musteri kartinda BAGKUR = Var ise; beyan_durumlari._bagkur === true),
//   Tecilli Tahsilat (tecilli_plan taksit vadesi gelen gun; musteri kartinda
//   "Tecilli Tahsilat" aciksa). Ayni gun gelen kalemler tek mesajda birlesir.
//
// Ayarlar (app_settings, ofis 1): duyuru_otomatik_v1
//   { aktif:boolean, secili:[clientId...], imza:'...', guncelleme:iso }
// Gonderim kaydi: duyuru_otomatik_log_v1
//   { gonderilen: { '<clientId>|<YYYY-MM-DD son gun>': iso }, kayitlar:[...], son_calisma, son_sonuc }
//
// VPS yardimcisi her dakika /api/hatirlatma-cron?calistir=1 cagirir; orada da
// bu modulun duyuruOtomatikCalistir fonksiyonu tetiklenir. Boylece otomatik
// gonderim icin MUBIS'in acik olmasi gerekmez.
import { json, normalizePhone, whatsappNumaralari } from './_lib.js'
import { planJsonOku, planJsonYaz } from './plan-store.js'

export const DUYURU_AYAR_KEY = 'duyuru_otomatik_v1'
export const DUYURU_LOG_KEY = 'duyuru_otomatik_log_v1'
export const VARSAYILAN_IMZA = 'Smmm Aziz Koray Çilekci\nMUBiS ERP'

const AY_ADLARI = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
const GUN_ADLARI = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi']
export const KALEM_ETIKETLERI = {
  kdv: 'KDV',
  kdv2: 'KDV2',
  muhtasar: 'Muhtasar',
  poset: 'Poşet / GEKAP',
  gecici_vergi: 'Geçici Vergi',
  sgk: 'Sigorta Primi',
  bagkur: 'BAGKUR Primi',
  tecilli: 'Tecilli Tahsilat'
}
const KALEM_SIRASI = ['kdv', 'kdv2', 'muhtasar', 'poset', 'gecici_vergi', 'sgk', 'bagkur', 'tecilli']

// ---- Tatil / is gunu yardimcilari (UTC uzerinden; sunucu saat diliminden bagimsiz) ----
const RESMI_TATILLER = {
  '2025-01-01': 1, '2025-03-30': 1, '2025-03-31': 1, '2025-04-01': 1, '2025-04-23': 1,
  '2025-05-01': 1, '2025-05-19': 1, '2025-06-06': 1, '2025-06-07': 1, '2025-06-08': 1, '2025-06-09': 1,
  '2025-07-15': 1, '2025-08-30': 1, '2025-10-29': 1,
  '2026-01-01': 1, '2026-03-20': 1, '2026-03-21': 1, '2026-03-22': 1, '2026-04-23': 1,
  '2026-05-01': 1, '2026-05-19': 1, '2026-05-27': 1, '2026-05-28': 1, '2026-05-29': 1, '2026-05-30': 1,
  '2026-07-15': 1, '2026-08-30': 1, '2026-10-29': 1,
  '2027-01-01': 1, '2027-03-10': 1, '2027-03-11': 1, '2027-03-12': 1, '2027-04-23': 1,
  '2027-05-01': 1, '2027-05-16': 1, '2027-05-17': 1, '2027-05-18': 1, '2027-05-19': 1,
  '2027-07-15': 1, '2027-08-30': 1, '2027-10-29': 1
}
const pad2 = (n) => String(n).padStart(2, '0')
const utc = (y, m, d) => new Date(Date.UTC(y, m, d))
const vergiHaftaSonu = (d) => d.getUTCDay() === 0 || d.getUTCDay() === 6
const tatil = (d) => RESMI_TATILLER[`${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`] !== undefined
const isoGun = (d) => `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`
// Beyan son gunu: hafta sonu / resmi tatile denk gelirse takip eden ilk is gunune ILERI erteleme
const beyanSonGunu = (y, m, gun) => {
  const d = utc(y, m, gun)
  while (vergiHaftaSonu(d) || tatil(d)) d.setUTCDate(d.getUTCDate() + 1)
  return d
}
// SGK / BAGKUR prim odeme gunu: ayin son gunu; hafta sonu / tatile denk gelirse ileri erteleme
const sgkOdemeGunu = (y, m) => {
  const d = utc(y, m + 1, 0)
  while (vergiHaftaSonu(d) || tatil(d)) d.setUTCDate(d.getUTCDate() + 1)
  return d
}
const gunEkle = (d, gun) => {
  const y = utc(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + gun)
  return y
}
export function trZaman() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(new Date())
  const al = (t) => Number(parts.find(p => p.type === t).value)
  const yil = al('year'), ay = al('month'), gun = al('day')
  return {
    yil, ay, gun, ayIdx: ay - 1,
    saat: `${pad2(al('hour'))}:${pad2(al('minute'))}`,
    anahtar: `${yil}-${pad2(ay)}-${pad2(gun)}`
  }
}

const safeObj = (v) => {
  if (v && typeof v === 'object') return v
  if (typeof v === 'string' && v.trim()) {
    try { const p = JSON.parse(v); return p && typeof p === 'object' ? p : {} } catch { return {} }
  }
  return {}
}

// ---- Mükellefiyet (aylik beyan takibi kurallariyla ayni) ----
const profilAcik = (profile, tur, belongM) => {
  const p = profile?.[tur]?.[belongM]
  if (!p) return { active: true, period: 'aylik' }
  return { active: p.active !== false && p.period !== 'yok', period: p.period || 'aylik' }
}
function muhtasarAylikMi(muhtasarProfil, month) {
  const md = muhtasarProfil?.[month]
  if (!md) return true
  if (md.active === false) return false
  const p = md.period || 'aylik'
  return p === 'aylik' || p === 'ikisi'
}
function sgkAktifMi(client, M) {
  const profile = safeObj(client.beyan_profile)
  const anahtarlar = Object.keys(profile).filter(k => k === 'sgk' || k.startsWith('sgk_'))
  if (!anahtarlar.length) return Object.keys(profile).length === 0 // profil yoksa eski davranis: aktif say
  return anahtarlar.some(k => {
    const tp = profile[k]
    if (!tp || typeof tp !== 'object') return false
    const md = tp[M]
    if (!md) return true
    return md.active !== false && md.period !== 'yok'
  })
}
export function bagkurVar(client) {
  const dm = safeObj(client?.beyan_durumlari ?? client?.beyanDurumlari)
  return dm._bagkur === true || dm._bagkur === 'var' || dm._bagkur === 'true'
}
export function musteriAktifMi(client, zaman) {
  const bugunIso = zaman.anahtar
  const kapanis = String(client.close_date || '').slice(0, 10)
  if (kapanis && kapanis <= bugunIso) return false
  const devir = String(client.transfer_out_date || '').slice(0, 10)
  if (devir && devir <= bugunIso) return false
  return true
}
function donemAcilmadi(client, MY, M) {
  const acilis = String(client.open_date || client.transfer_date || '').slice(0, 7)
  const m = /^(\d{4})-(\d{2})$/.exec(acilis)
  if (!m) return false
  return Number(m[1]) * 12 + Number(m[2]) - 1 > MY * 12 + M
}
function donemKapandi(client, MY, M) {
  const kapanis = String(client.close_date || client.transfer_out_date || '').slice(0, 7)
  const m = /^(\d{4})-(\d{2})$/.exec(kapanis)
  if (!m) return false
  return Number(m[1]) * 12 + Number(m[2]) - 1 < MY * 12 + M
}
const donemGecerli = (client, MY, M) => !donemAcilmadi(client, MY, M) && !donemKapandi(client, MY, M)

const GECICI_DONEMLER = {
  1: { donem: 4, qMonths: [9, 10, 11], qEnd: 11, yilFarki: -1 },
  4: { donem: 1, qMonths: [0, 1, 2], qEnd: 2, yilFarki: 0 },
  7: { donem: 2, qMonths: [3, 4, 5], qEnd: 5, yilFarki: 0 },
  10: { donem: 3, qMonths: [6, 7, 8], qEnd: 8, yilFarki: 0 }
}

// Verilen TAKVIM ayinda (Y, F 0-tabanli) son odeme gunu olan yukumlulukler.
// Aylik beyanlarda M = bir onceki ay (F-1) donemi; SGK/BAGKUR ayin sonunda.
export function ayinVadeleri(Y, F) {
  const M = (F + 11) % 12
  const MY = F === 0 ? Y - 1 : Y
  const liste = []
  const ekle = (tur, etiket, sonGun, dM, dMY, ek = {}) => liste.push({ tur, etiket, sonGun, M: dM, MY: dMY, ...ek })
  ekle('kdv', KALEM_ETIKETLERI.kdv, beyanSonGunu(Y, F, 28), M, MY)
  ekle('kdv2', KALEM_ETIKETLERI.kdv2, beyanSonGunu(Y, F, 25), M, MY)
  ekle('muhtasar', KALEM_ETIKETLERI.muhtasar, beyanSonGunu(Y, F, 26), M, MY)
  // Poşet / GEKAP (3 aylık): verilme ayı Nisan/Temmuz/Ekim/Ocak, son gün
  // çeyrek sonu ayını izleyen ayın SON günü (30 Nisan/31 Temmuz/31 Ekim/31 Ocak).
  if ([0, 3, 6, 9].includes(F)) {
    // F = ödeme/verilme ayı (Nisan/Temmuz/Ekim/Ocak): son gün ayın son iş günü
    ekle('poset', KALEM_ETIKETLERI.poset, sgkOdemeGunu(Y, F), M, MY)
  }
  if (GECICI_DONEMLER[F]) {
    const gd = GECICI_DONEMLER[F]
    ekle('gecici_vergi', KALEM_ETIKETLERI.gecici_vergi, beyanSonGunu(Y, F, 17), gd.qEnd, Y + gd.yilFarki, { geciciDonem: gd.donem })
  }
  ekle('sgk', KALEM_ETIKETLERI.sgk, sgkOdemeGunu(Y, F), M, MY, { aySonu: true })
  return liste
}

// Bu mükellef icin vade gecerli mi? (aylik beyan takibindeki beyan profile gore)
export function kalemGecerliMi(client, v) {
  const profile = safeObj(client.beyan_profile)
  if (v.tur === 'sgk') {
    // SGK prim odemesi: aylik beyanname listesinde sigorta (aktif isyeri/ay) varsa
    if (!donemGecerli(client, v.MY, v.M)) return false
    return sgkAktifMi(client, v.M)
  }
  if (v.tur === 'gecici_vergi') {
    if (v.geciciDonem && !Number.isInteger(v.geciciDonem)) return false
    return profilAcik(profile, 'gecici_vergi', v.M).active
  }
  if (!donemGecerli(client, v.MY, v.M)) return false
  if (v.tur === 'kdv') return profilAcik(profile, 'kdv', v.M).active
  // KDV2 opt-in turdur (AylikBeyanTakip kdv2ProfilAktifMi ile ayni): beyan
  // profilinde o ay icin ACIKCA secili degilse KDV2 yukumlulugu yoktur.
  // (Eski varsayilan "profil kaydi yoksa aktif" kurali KDV2'ye uygulanmaz.)
  if (v.tur === 'kdv2') {
    const md = profile.kdv2?.[v.M]
    return !!(md && md.active !== false && md.period !== 'yok')
  }
  if (v.tur === 'muhtasar') return muhtasarAylikMi(profile.muhtasar, v.M)
  if (v.tur === 'poset') {
    // 3 aylık GEKAP: profil işareti çeyrek SON ayındadır (2/5/8/11).
    if (![2, 5, 8, 11].includes(v.M)) return false
    const md = profile.poset?.[v.M]
    return !!(md && md.active !== false && (md.period === '3aylik' || md.period === 'aylik'))
  }
  return false
}

// Mükellefin verilen SON ODEME GUNU (UTC Date) icin odeme kalemleri.
// Ayni gune denk gelen kalemler tek satirda birlestirilir (or. KDV + Muhtasar,
// Sigorta Primi + BAGKUR Primi).
export function mukellefVadeKalemleri(client, sonGunDate) {
  const Y = sonGunDate.getUTCFullYear(), F = sonGunDate.getUTCMonth()
  const hedef = isoGun(sonGunDate)
  const kalemler = []
  for (const v of ayinVadeleri(Y, F)) {
    if (isoGun(v.sonGun) !== hedef) continue
    if (!kalemGecerliMi(client, v)) continue
    kalemler.push({ tur: v.tur, etiket: v.etiket })
  }
  if (isoGun(sgkOdemeGunu(Y, F)) === hedef && bagkurVar(client)) {
    kalemler.push({ tur: 'bagkur', etiket: KALEM_ETIKETLERI.bagkur })
  }
  kalemler.sort((a, b) => KALEM_SIRASI.indexOf(a.tur) - KALEM_SIRASI.indexOf(b.tur))
  return kalemler
}

function birlestirVe(liste) {
  const temiz = liste.filter(Boolean)
  if (temiz.length <= 1) return temiz.join('')
  if (temiz.length === 2) return `${temiz[0]} ve ${temiz[1]}`
  return `${temiz.slice(0, -1).join(', ')} ve ${temiz[temiz.length - 1]}`
}

export function vadeSatiri(sonGunDate, kalemler) {
  const tarih = `${sonGunDate.getUTCDate()} ${AY_ADLARI[sonGunDate.getUTCMonth()]} ${GUN_ADLARI[sonGunDate.getUTCDay()]}`
  return `${tarih} ${birlestirVe(kalemler.map(k => k.etiket))} ödemesi son günüdür.`
}

export function hatirlatmaMesaji({ ad, satirlar, imza }) {
  const imzaMetni = String(imza || VARSAYILAN_IMZA).trim()
  return [
    `Sayın ${ad},`,
    '',
    ...satirlar,
    'Ödemelerinizi yapmayı unutmayınız.',
    'Ödeme yaptıysanız bu mesajı dikkate almayın.',
    '',
    imzaMetni
  ].join('\n')
}

const musteriAdi = (c) => c?.company || c?.name || c?.short_name || `Müşteri #${c?.id}`

// ---- Ayar / log okuma-yazma (app_settings, ofis 1) ----
export const VARSAYILAN_SAAT = '09:00'
const saatNormalize = (v) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || '').trim())
  if (!m) return null
  const sa = Number(m[1]), dk = Number(m[2])
  if (sa < 0 || sa > 23 || dk < 0 || dk > 59) return null
  return `${pad2(sa)}:${pad2(dk)}`
}
export async function ayarOku(supabase) {
  const ham = safeObj(await planJsonOku(supabase, DUYURU_AYAR_KEY))
  const secili = Array.isArray(ham.secili) ? [...new Set(ham.secili.map(Number).filter(n => Number.isSafeInteger(n) && n > 0))] : []
  return {
    aktif: ham.aktif === true,
    secili,
    imza: typeof ham.imza === 'string' && ham.imza.trim() ? ham.imza : VARSAYILAN_IMZA,
    // Gonderim saati (TR): hatirlatma gunu bu saatten sonraki ilk kontrolde gonderilir. Varsayilan 09:00.
    gonderimSaati: saatNormalize(ham.gonderimSaati) || VARSAYILAN_SAAT,
    guncelleme: ham.guncelleme || null
  }
}
export async function ayarYaz(supabase, ayar) {
  const yazilacak = {
    aktif: ayar.aktif === true,
    secili: Array.isArray(ayar.secili) ? [...new Set(ayar.secili.map(Number).filter(n => Number.isSafeInteger(n) && n > 0))] : [],
    imza: String(ayar.imza || VARSAYILAN_IMZA),
    gonderimSaati: saatNormalize(ayar.gonderimSaati) || VARSAYILAN_SAAT,
    guncelleme: new Date().toISOString()
  }
  const ok = await planJsonYaz(supabase, DUYURU_AYAR_KEY, yazilacak)
  return ok ? yazilacak : null
}
async function logOku(supabase) {
  const ham = safeObj(await planJsonOku(supabase, DUYURU_LOG_KEY))
  return {
    gonderilen: safeObj(ham.gonderilen),
    kayitlar: Array.isArray(ham.kayitlar) ? ham.kayitlar : [],
    son_calisma: ham.son_calisma || null,
    son_sonuc: ham.son_sonuc || null
  }
}
async function logYaz(supabase, log) {
  // 60 gunden eski "gonderildi" isaretlerini temizle
  // (claim:<iso> / hata:<iso> bicimindeki isaretlerin zaman damgasi onekten okunur)
  const sinir = Date.now() - 60 * 86400000
  const gonderilen = {}
  for (const [k, v] of Object.entries(safeObj(log.gonderilen))) {
    const s = String(v || '')
    const iso = /^(claim|hata):/.test(s) ? s.slice(s.indexOf(':') + 1) : s
    const t = Date.parse(iso)
    if (Number.isFinite(t) && t >= sinir) gonderilen[k] = s
  }
  await planJsonYaz(supabase, DUYURU_LOG_KEY, {
    gonderilen,
    kayitlar: (log.kayitlar || []).slice(0, 150),
    son_calisma: new Date().toISOString(),
    son_sonuc: log.son_sonuc || null
  })
}

const MUSTERI_KOLONLARI = 'id, name, company, short_name, phone, whatsapp, phonenumbers, whatsapp_opt_out, close_date, transfer_out_date, open_date, transfer_date, beyan_profile, beyan_durumlari, tecilli_tahsilat, tecilli_plan'

// Tecilli tahsilat planini (clients.tecilli_plan) normalize eder:
// [{ belgeNo, vergiDairesi, pdfVar, pdfAd, taksitler: [{ no, vade(YYYY-MM-DD), tutar, odenen }] }]
export function tecilliBelgeler(client) {
  const planDeger = client?.tecilli_plan
  let arr = planDeger
  if (!Array.isArray(arr)) {
    const parsed = safeObj(planDeger)
    arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.belgeler) ? parsed.belgeler : [])
  }
  return arr.map(b => ({
    belgeNo: String(b?.belgeNo || '').trim(),
    vergiDairesi: String(b?.vergiDairesi || '').trim(),
    pdfVar: !!b?.pdfYol,
    pdfAd: String(b?.pdfAd || '').slice(0, 120),
    taksitler: (Array.isArray(b?.taksitler) ? b.taksitler : [])
      .map(t => ({
        no: t?.no,
        vade: String(t?.vade || '').slice(0, 10),
        tutar: Number(t?.toplam ?? t?.tutar ?? 0) || 0,
        odenen: t?.odenen === true
      }))
  })).filter(b => b.taksitler.length)
}

// Tecilli tahsilat planindan (musteri kartindaki tecilli_plan) verilen GUNE
// denk gelen taksitler. Müşteri kartinda "Tecilli Tahsilat" kapaliysa bos doner;
// "Odendi" isaretli taksitler hatirlatmaya girmez.
export function tecilliVadeTaksitleri(client, sonGunDate) {
  if (client?.tecilli_tahsilat === false) return []
  const hedef = isoGun(sonGunDate)
  const liste = []
  for (const belge of tecilliBelgeler(client)) {
    for (const taksit of belge.taksitler) {
      if (taksit.odenen || taksit.vade !== hedef || taksit.tutar <= 0) continue
      liste.push({ belgeNo: belge.belgeNo, vergiDairesi: belge.vergiDairesi, no: taksit.no, tutar: taksit.tutar })
    }
  }
  return liste
}
const tecilliPara = (n) => Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export function tecilliVadeSatiri(sonGunDate, taksitler) {
  if (!taksitler.length) return ''
  const detaylar = taksitler.map(t => {
    const once = [t.vergiDairesi, t.belgeNo].filter(Boolean).join(' ')
    return `${once ? once + ' ' : ''}${t.no ? t.no + '. taksit' : 'taksit'} ${tecilliPara(t.tutar)} TL`
  })
  const toplam = taksitler.reduce((s, t) => s + t.tutar, 0)
  const tarih = `${sonGunDate.getUTCDate()} ${AY_ADLARI[sonGunDate.getUTCMonth()]} ${GUN_ADLARI[sonGunDate.getUTCDay()]}`
  return `${tarih} tecilli tahsilat ödemesi (${birlestirVe(detaylar)} — toplam ${tecilliPara(toplam)} TL) son günüdür.`
}
// Vade satirlari: normal kalemler + tecilli taksitleri (tek mesajda birlestirilir)
function mesajSatirlari(sonGunDate, kalemler, teciller) {
  const satirlar = []
  if (kalemler.length) satirlar.push(vadeSatiri(sonGunDate, kalemler))
  if (teciller.length) satirlar.push(tecilliVadeSatiri(sonGunDate, teciller))
  return satirlar
}
function kalemAdlariBirlestir(kalemler, teciller) {
  return [...kalemler.map(k => k.etiket), ...(teciller.length ? [KALEM_ETIKETLERI.tecilli] : [])]
}

// ---- WhatsApp gonderim (VPS yardimcisi / Meta API) ----
async function ayarlariYukle(supabase) {
  const ayar = {}
  try {
    const { data } = await supabase.from('app_settings').select('key, value')
      .in('key', ['whatsapp_channel', 'whatsapp_phone_number_id', 'whatsapp_access_token'])
      .eq('office_id', 1)
    ;(data || []).forEach(r => { ayar[r.key] = r.value })
  } catch { /* varsayilan: VPS yardimcisi */ }
  return ayar
}
async function whatsappGonder(env, ayar, telefon, mesaj) {
  const to = normalizePhone(telefon)
  if (!to) return { ok: false, error: 'Geçersiz telefon numarası' }
  if (ayar.whatsapp_channel !== 'web' && ayar.whatsapp_phone_number_id && ayar.whatsapp_access_token) {
    try {
      const r = await fetch(`https://graph.facebook.com/v18.0/${ayar.whatsapp_phone_number_id}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ayar.whatsapp_access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { body: mesaj } })
      })
      const j = await r.json().catch(() => ({}))
      if (r.ok && j?.messages?.[0]?.id) return { ok: true, yol: 'api' }
      return { ok: false, error: j?.error?.message || `WhatsApp API hatası (${r.status})` }
    } catch (e) {
      return { ok: false, error: e?.message || 'WhatsApp API gönderilemedi' }
    }
  }
  const hedef = String(env?.YARDIMCI_URL || '').replace(/\/+$/, '')
  const anahtar = String(env?.MUBIS_SUNUCU_ANAHTARI || '')
  if (!hedef || !anahtar) return { ok: false, error: 'VPS yardımcı adresi yapılandırılmamış' }
  try {
    const r = await fetch(`${hedef}/is`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-mubis-key': anahtar },
      body: JSON.stringify({ is: 'whatsapp-web-gonder', telefon: to, mesaj }),
      signal: AbortSignal.timeout(3 * 60 * 1000)
    })
    const j = await r.json().catch(() => ({}))
    if (j?.success && j?.ok !== false) return { ok: true, yol: 'web', teslim: j.teslimDurumu || j.durum || '' }
    return { ok: false, error: j?.error || j?.reason || j?.not || `WhatsApp hata (${r.status})` }
  } catch (e) {
    return { ok: false, error: e?.message || 'WhatsApp gönderilemedi' }
  }
}

// ---- Eszamanli tetik kilidi (VPS dakikalik tetigi + elle "Simdi Gonder" ust uste binmesin) ----
const KILIT_KEY = 'duyuru_otomatik_kilit_v1'
const KILIT_MS = 10 * 60 * 1000
const kilitAl = async (supabase) => {
  const sahip = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  const mevcut = safeObj(await planJsonOku(supabase, KILIT_KEY))
  const t = Date.parse(mevcut.ts || '')
  if (mevcut.sahip && Number.isFinite(t) && Date.now() - t < KILIT_MS) return null
  const okYaz = await planJsonYaz(supabase, KILIT_KEY, { sahip, ts: new Date().toISOString() })
  if (!okYaz) return null
  await new Promise((r) => setTimeout(r, 400))
  const dogrula = safeObj(await planJsonOku(supabase, KILIT_KEY))
  return dogrula.sahip === sahip ? sahip : null
}
const kilitBirak = async (supabase, sahip) => {
  try {
    const m = safeObj(await planJsonOku(supabase, KILIT_KEY))
    if (m.sahip === sahip) await planJsonYaz(supabase, KILIT_KEY, { sahip: '', ts: new Date().toISOString() })
  } catch { /* yoksay */ }
}

// ---- Otomatik calistirma (VPS tetikleyicisi her dakika cagirir) ----
// secenekler: { zorla:boolean, manuel:boolean, sadeceIdler:[...], butceMs:number }
export async function duyuruOtomatikCalistir(env, supabase, zamanGirdi = null, secenekler = {}) {
  const zaman = zamanGirdi || trZaman()
  const ayar = await ayarOku(supabase)
  // manuel: elle "Simdi Gonder" — otomatik anahtar kapali olsa da, saat beklenmeden calisir
  if (!ayar.aktif && !secenekler.manuel) return { ok: true, atlandi: 'pasif' }
  // Gonderim saati: hatirlatma gunu, ayarda belirtilen saatten (varsayilan 09:00 TR)
  // sonraki ilk tetikleyicide gonderilir. Once tetiklenirse saat gelince gonderilir.
  if (!secenekler.manuel && zaman.saat < ayar.gonderimSaati) {
    return { ok: true, atlandi: 'saat-bekleniyor', gonderimSaati: ayar.gonderimSaati, saat: zaman.saat }
  }
  const secili = Array.isArray(secenekler.sadeceIdler) && secenekler.sadeceIdler.length
    ? secenekler.sadeceIdler.map(Number).filter(n => Number.isSafeInteger(n) && n > 0)
    : ayar.secili
  if (!secili.length) return { ok: true, atlandi: 'musteri-secilmemis' }

  // Ayni anda ikinci bir tetik calismasin (mukerrer mesaj engeli)
  const kilimSahibi = await kilitAl(supabase)
  if (!kilimSahibi) return { ok: true, atlandi: 'baska-gonderim-suruyor' }
  try {
    return await duyuruOtomatikCalistirGovde(env, supabase, zaman, secenekler, secili, ayar)
  } finally {
    await kilitBirak(supabase, kilimSahibi)
  }
}

async function duyuruOtomatikCalistirGovde(env, supabase, zaman, secenekler, secili, ayar) {
  const bugun = utc(zaman.yil, zaman.ayIdx, zaman.gun)
  const yarin = gunEkle(bugun, 1)
  const yarinKey = isoGun(yarin)

  let clients
  try {
    const { data, error } = await supabase.from('clients').select(MUSTERI_KOLONLARI).in('id', secili)
    if (error) throw error
    clients = data || []
  } catch (e) {
    return { ok: false, error: e?.message || 'Mükellefler alınamadı' }
  }

  const log = await logOku(supabase)
  const gonderilen = { ...log.gonderilen }
  const yeniKayitlar = []
  const hatalar = []
  const atlananlar = []
  let gonderilenAdet = 0
  let planlananAdet = 0
  const ayarRows = await ayarlariYukle(supabase)

  // 2.8.484: Gonderim iki asamali "claim" (sahiplik) ile yapilir: gonderimden
  // ONCE kayda 'claim:<iso>' yazilir; boylece ust uste binen tetikleyiciler
  // (VPS her dakika + elle tetik) ayni musteriye ikinci kez mesaj atmaz.
  // Claim 15 dakikadan eskiyse (yarida kalmis tetik) yeniden denenir.
  const CLAIM_MS = 15 * 60 * 1000
  const claimDurumu = (v) => {
    if (!v) return ''
    const s = String(v)
    if (s.startsWith('claim:')) {
      const t = Date.parse(s.slice(6))
      return Number.isFinite(t) && Date.now() - t < CLAIM_MS ? 'islemde' : 'eski'
    }
    if (s.startsWith('hata:')) return 'hata'
    return 'gonderildi'
  }
  // Worker tek tetikte cok uzun suremesin: butce dolunca kalanlar sonraki
  // dakika tetiklemesine kalir.
  const BUTCE_MS = Number.isFinite(Number(secenekler.butceMs)) && secenekler.butceMs !== null && secenekler.butceMs !== undefined
    ? Math.max(0, Number(secenekler.butceMs))
    : (secenekler.manuel ? 90000 : 45000)
  const baslangic = Date.now()
  const kaydet = async (sonSonuc) => {
    await logYaz(supabase, {
      gonderilen,
      kayitlar: [...yeniKayitlar, ...log.kayitlar].slice(0, 150),
      son_sonuc: sonSonuc || log.son_sonuc
    })
  }
  let butceDoldu = false
  let sirada = 0

  for (const c of clients) {
    if (!musteriAktifMi(c, zaman)) continue
    const kalemler = mukellefVadeKalemleri(c, yarin)
    const teciller = tecilliVadeTaksitleri(c, yarin)
    if (!kalemler.length && !teciller.length) continue
    const ad = musteriAdi(c)
    const anahtar = `${c.id}|${yarinKey}`
    const oncekiDurum = claimDurumu(gonderilen[anahtar])
    if (oncekiDurum === 'gonderildi' && !secenekler.zorla) { atlananlar.push({ clientId: c.id, ad, neden: 'zaten-gonderildi' }); continue }
    if (oncekiDurum === 'islemde') { atlananlar.push({ clientId: c.id, ad, neden: 'gonderiliyor' }); continue }
    if (oncekiDurum === 'hata' && !secenekler.manuel) { atlananlar.push({ clientId: c.id, ad, neden: 'onceki-deneme-basarisiz' }); continue }
    if (c.whatsapp_opt_out) { atlananlar.push({ clientId: c.id, ad, neden: 'whatsapp-otomatik-bildirim-kapali' }); continue }
    const telefonlar = whatsappNumaralari(c)
    if (!telefonlar.length) { atlananlar.push({ clientId: c.id, ad, neden: 'telefon-yok' }); continue }
    // Butce dolduysa gonderime baslamadan birak; sonraki tetikte devam eder
    if (Date.now() - baslangic > BUTCE_MS) { butceDoldu = true; sirada += 1; continue }
    const mesaj = hatirlatmaMesaji({ ad, satirlar: mesajSatirlari(yarin, kalemler, teciller), imza: ayar.imza })
    const kalemAdlari = kalemAdlariBirlestir(kalemler, teciller)
    planlananAdet += 1
    gonderilen[anahtar] = 'claim:' + new Date().toISOString()
    // Claim'i hemen kalici yaz (eszamanli ikinci tetik gormeden yola cikmasin)
    await kaydet(null)
    let basarili = 0
    let sonHata = ''
    for (const tel of telefonlar) {
      const sonuc = await whatsappGonder(env, ayarRows, tel, mesaj)
      if (sonuc.ok) basarili += 1
      else sonHata = sonuc.error || 'WhatsApp gönderilemedi'
      try {
        await supabase.from('whatsapp_logs').insert({
          client_id: c.id, beyan_type: 'hatirlatma', year: yarin.getUTCFullYear(), month: yarin.getUTCMonth() + 1,
          document_type: 'hatirlatma_otomatik', phone: tel, email: '', channel: 'whatsapp',
          message_id: '', status: sonuc.ok ? 'sent' : 'failed', error_message: sonuc.ok ? '' : (sonuc.error || ''),
          sent_at: new Date().toISOString()
        })
      } catch { /* log yazilamazsa gonderimi bozma */ }
    }
    const durum = basarili ? 'gonderildi' : 'basarisiz'
    if (basarili) { gonderilen[anahtar] = new Date().toISOString(); gonderilenAdet += 1 }
    else { gonderilen[anahtar] = 'hata:' + new Date().toISOString(); hatalar.push(`${ad}: ${sonHata || 'gönderilemedi'}`) }
    yeniKayitlar.push({
      ts: new Date().toISOString(), clientId: c.id, ad, sonGun: yarinKey,
      kalemler: kalemAdlari, durum, hata: basarili ? '' : (sonHata || ''), mesaj, adet: basarili
    })
    await kaydet(null)
  }

  const sonuc = {
    ok: true, tarih: zaman.anahtar, yarin: yarinKey, saat: zaman.saat,
    gonderilen: gonderilenAdet, denenen: planlananAdet, sirada, hatalar: hatalar.slice(0, 20), atlananlar: atlananlar.slice(0, 40),
    toplamSecili: secili.length
  }
  if (yeniKayitlar.length || planlananAdet > 0 || hatalar.length) {
    await kaydet(sonuc)
  }
  if (gonderilenAdet > 0) {
    try {
      await supabase.from('notifications').insert({
        audience: 'admin',
        type: 'duyuru_otomatik_mesaj',
        title: 'Otomatik ödeme hatırlatması gönderildi',
        message: `${zaman.anahtar}: ${gonderilenAdet} mükellefe ödeme hatırlatma mesajı gönderildi` + (hatalar.length ? `, ${hatalar.length} hata.` : '.'),
        route: '/admin/duyuru-merkezi?sekme=otomatik'
      })
    } catch { /* bildirim kritik degil */ }
  }
  return sonuc
}

// ---- UI icin durum: ayar + bu ayin hatirlatma takvimi + son gonderimler ----
export async function duyuruOtomatikDurum(supabase, zamanGirdi = null) {
  const zaman = zamanGirdi || trZaman()
  const ayar = await ayarOku(supabase)
  const bugun = utc(zaman.yil, zaman.ayIdx, zaman.gun)
  const bugunKey = isoGun(bugun)
  const yarin = gunEkle(bugun, 1)
  const yarinKey = isoGun(yarin)
  const Y = zaman.yil, F = zaman.ayIdx

  let clients = []
  try {
    const { data, error } = await supabase.from('clients').select(MUSTERI_KOLONLARI).order('name', { ascending: true })
    if (error) throw error
    clients = data || []
  } catch (e) {
    return { ok: false, error: e?.message || 'Mükellefler alınamadı' }
  }
  const log = await logOku(supabase)
  const seciliSet = new Set(ayar.secili.map(String))

  // Bu takvim ayinda son odeme gunu olan TARIHler:
  //  - bu ayin takvimi (Y, F)
  //  - bir onceki ayin takviminden bu aya tasan (hafta sonu nedeniyle ileri atilan) gunler
  // Ayni gune denk gelen kalemler (or. KDV + aylik Muhtasar) TEK grupta toplanir.
  const oncekiY = F === 0 ? Y - 1 : Y
  const oncekiF = (F + 11) % 12
  const gunMap = new Map() // isoGun -> Date
  const ekleGun = (d) => { const k = isoGun(d); if (!gunMap.has(k)) gunMap.set(k, d) }
  for (const v of ayinVadeleri(Y, F)) ekleGun(v.sonGun)
  for (const v of ayinVadeleri(oncekiY, oncekiF)) {
    if (v.sonGun.getUTCFullYear() === Y && v.sonGun.getUTCMonth() === F) ekleGun(v.sonGun)
  }

  const gruplar = []
  for (const [sonGunKey, sonGun] of gunMap.entries()) {
    const hatirlatmaGunu = gunEkle(sonGun, -1)
    const hatirlatmaKey = isoGun(hatirlatmaGunu)
    const musteriler = []
    const gunKalemleri = new Set()
    for (const c of clients) {
      if (!musteriAktifMi(c, zaman)) continue
      const kalemler = mukellefVadeKalemleri(c, sonGun)
      const teciller = tecilliVadeTaksitleri(c, sonGun)
      if (!kalemler.length && !teciller.length) continue
      kalemler.forEach(k => gunKalemleri.add(k.tur))
      if (teciller.length) gunKalemleri.add('tecilli')
      const anahtar = `${c.id}|${sonGunKey}`
      const tels = whatsappNumaralari(c)
      musteriler.push({
        id: c.id,
        ad: musteriAdi(c),
        bagkur: bagkurVar(c),
        whatsappOptOut: !!c.whatsapp_opt_out,
        telefonlar: tels,
        kalemler: kalemAdlariBirlestir(kalemler, teciller),
        mesaj: hatirlatmaMesaji({ ad: musteriAdi(c), satirlar: mesajSatirlari(sonGun, kalemler, teciller), imza: ayar.imza }),
        gonderildi: typeof log.gonderilen[anahtar] === 'string' && !/^(claim|hata):/.test(log.gonderilen[anahtar]),
        gonderimZamani: typeof log.gonderilen[anahtar] === 'string' && !/^(claim|hata):/.test(log.gonderilen[anahtar]) ? log.gonderilen[anahtar] : null
      })
    }
    if (!musteriler.length) continue
    musteriler.sort((a, b) => a.ad.localeCompare(b.ad, 'tr'))
    const gunEtiketleri = [...gunKalemleri].sort((a, b) => KALEM_SIRASI.indexOf(a) - KALEM_SIRASI.indexOf(b)).map(t => KALEM_ETIKETLERI[t] || t)
    gruplar.push({
      sonGun: sonGunKey,
      sonGunMetni: `${sonGun.getUTCDate()} ${AY_ADLARI[sonGun.getUTCMonth()]} ${GUN_ADLARI[sonGun.getUTCDay()]}`,
      etiket: birlestirVe(gunEtiketleri),
      hatirlatmaGunu: hatirlatmaKey,
      hatirlatmaGunuMetni: `${hatirlatmaGunu.getUTCDate()} ${AY_ADLARI[hatirlatmaGunu.getUTCMonth()]} ${GUN_ADLARI[hatirlatmaGunu.getUTCDay()]}`,
      bugunMu: hatirlatmaKey === bugunKey,
      gectiMi: hatirlatmaKey < bugunKey,
      yarinMi: hatirlatmaKey === yarinKey,
      musteriler: musteriler.map(m => ({ ...m, secili: seciliSet.has(String(m.id)) }))
    })
  }
  gruplar.sort((a, b) => a.sonGun.localeCompare(b.sonGun))

  // Secili olup bu ay hicbir vade grubunda olmayanlar (bilgi amacli)
  const gorulen = new Set(gruplar.flatMap(g => g.musteriler.map(m => String(m.id))))
  const seciliBos = ayar.secili.filter(id => !gorulen.has(String(id)))

  // Tecilli Tahsilat Odeme Plani: kartinda plan kaydi olan musteriler.
  // Hatirlatma koşullari: musteri secili listesinde + kartta "Tecilli Tahsilat" acik
  // + taksit vadesinden bir gun once. Rozetler eksigi gosterir.
  const tecilliPlanlari = []
  for (const c of clients) {
    const belgeler = tecilliBelgeler(c)
    if (!belgeler.length) continue
    let kalanAdet = 0
    let kalanTutar = 0
    let gecenAdet = 0
    let sonrakiVade = null
    let sonrakiTutar = 0
    for (const b of belgeler) {
      for (const t of b.taksitler) {
        if (t.odenen || t.tutar <= 0 || !t.vade) continue
        if (t.vade < bugunKey) { gecenAdet += 1; continue }
        kalanAdet += 1
        kalanTutar += t.tutar
        if (!sonrakiVade || t.vade < sonrakiVade) { sonrakiVade = t.vade; sonrakiTutar = t.tutar }
      }
    }
    tecilliPlanlari.push({
      clientId: c.id,
      ad: musteriAdi(c),
      secili: seciliSet.has(String(c.id)),
      kartAcik: c.tecilli_tahsilat !== false,
      kalanAdet, kalanTutar, gecenAdet, sonrakiVade, sonrakiTutar,
      telefonlar: whatsappNumaralari(c),
      belgeler
    })
  }
  tecilliPlanlari.sort((a, b) => String(a.sonrakiVade || '9999-99-99').localeCompare(String(b.sonrakiVade || '9999-99-99')) || a.ad.localeCompare(b.ad, 'tr'))

  // Otomatik sorgu (Dijital Vergi Dairesi) adaylari: DVS kullanici adi/parolasi
  // kayitli, is aktif musteriler. Arayuz "DVD'den Cek" icin bu listeyi kullanir.
  let tecilliAdaylar = []
  try {
    const { data: adayRows } = await supabase
      .from('clients')
      .select('id, name, company, short_name, dvs_username')
      .not('dvs_username', 'is', null)
      .is('close_date', null)
      .limit(600)
    const planliSet = new Set(tecilliPlanlari.map(t => String(t.clientId)))
    tecilliAdaylar = (adayRows || [])
      .filter(r => String(r.dvs_username || '').trim())
      .map(r => ({ clientId: r.id, ad: musteriAdi(r), planVar: planliSet.has(String(r.id)) }))
      .sort((a, b) => a.ad.localeCompare(b.ad, 'tr'))
  } catch { /* aday listesi kritik degil */ }

  // Kime ne mesaj gitti: whatsapp_logs (hatirlatma_otomatik) kayitlari.
  // Otomatik gonderim kaydi sifirlansa bile gecmis buradan gorunur.
  let gecmis = []
  try {
    const { data: wrows } = await supabase
      .from('whatsapp_logs')
      .select('id, client_id, phone, status, error_message, sent_at')
      .eq('document_type', 'hatirlatma_otomatik')
      .order('sent_at', { ascending: false })
      .limit(200)
    const adHaritasi = new Map(clients.map(c => [Number(c.id), musteriAdi(c)]))
    const grupMesaj = new Map()
    const grupKalem = new Map()
    for (const g of gruplar) {
      for (const m of g.musteriler) {
        if (!grupMesaj.has(String(m.id))) grupMesaj.set(String(m.id), m.mesaj)
        if (!grupKalem.has(String(m.id))) grupKalem.set(String(m.id), m.kalemler)
      }
    }
    const kayitlarListesi = log.kayitlar || []
    for (const w of (wrows || [])) {
      const ts = w.sent_at ? new Date(w.sent_at).getTime() : 0
      const yakin = kayitlarListesi.find(k => String(k.clientId) === String(w.client_id) && Math.abs(new Date(k.ts).getTime() - ts) < 5 * 60 * 1000)
      const kalemler = (yakin && yakin.kalemler?.length ? yakin.kalemler : grupKalem.get(String(w.client_id))) || []
      const mesaj = (yakin && yakin.mesaj) || grupMesaj.get(String(w.client_id)) || ''
      gecmis.push({
        id: w.id, clientId: w.client_id,
        ad: adHaritasi.get(Number(w.client_id)) || `Müşteri #${w.client_id}`,
        telefon: w.phone || '',
        durum: w.status === 'sent' ? 'gonderildi' : 'basarisiz',
        hata: w.error_message || '',
        ts: w.sent_at, kalemler, mesaj, sonGun: yakin?.sonGun || ''
      })
    }
  } catch { gecmis = [] }

  return {
    ok: true,
    bugun: bugunKey,
    yarin: yarinKey,
    ay: `${AY_ADLARI[F]} ${Y}`,
    ayBasi: isoGun(utc(Y, F, 1)),
    ayar: { aktif: ayar.aktif, secili: ayar.secili, imza: ayar.imza, gonderimSaati: ayar.gonderimSaati },
    gonderimSaati: ayar.gonderimSaati,
    varsayilanSaat: VARSAYILAN_SAAT,
    gruplar,
    seciliBos,
    tecilliPlanlari,
    tecilliAdaylar,
    gecmis,
    kayitlar: log.kayitlar.slice(0, 60),
    son_calisma: log.son_calisma,
    son_sonuc: log.son_sonuc,
    varsayilanImza: VARSAYILAN_IMZA
  }
}

// Test / elle gonderim: bugunun hatirlatmasini (son gunu YARIN olan) secili
// musterilere hemen gonderir. Ayar pasif olsa da calisir.
export async function duyuruOtomatikSimdiGonder(env, supabase, secenekler = {}) {
  const zaman = trZaman()
  const ayar = await ayarOku(supabase)
  const sadeceIdler = Array.isArray(secenekler.sadeceIdler) && secenekler.sadeceIdler.length
    ? secenekler.sadeceIdler
    : ayar.secili
  return await duyuruOtomatikCalistir(env, supabase, zaman, { ...secenekler, manuel: true, sadeceIdler })
}

export async function duyuruOtomatikJwtProfili(supabase, request) {
  const auth = request.headers.get('Authorization') || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!token) return null
  const { data } = await supabase.auth.getUser(token)
  if (!data?.user) return null
  const { data: prof } = await supabase.from('profiles').select('id, role, client_id, office_id').eq('id', data.user.id).maybeSingle()
  return prof || null
}
export const duyuruAdminMi = (prof) => !!(prof && ['admin', 'personel', 'super_admin'].includes(String(prof.role || '')))

export { json }
