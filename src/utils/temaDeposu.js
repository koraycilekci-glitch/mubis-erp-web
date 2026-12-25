// MUBiS ERP — Özel Günler Tema Sistemi: istemci deposu
// Tema ayarı app_settings tablosunda `ozel_gun_temalari` anahtarıyla ofis
// bazında tutulur (DDL gerektirmez). Müşteri oturumlarında app_settings
// doğrudan yazılamadığı için "tema" anahtarı da her zaman /api/app-settings
// köprüsü üzerinden yazılır; okuma anonim Supabase istemcisiyle yapılır.
import { supabase } from '../lib/supabase'
import { temaListesiniCoz, aktifTemayiBul, temaAyarlariJson, VARSAYILAN_TEMALAR } from '../config/temalar'

export const TEMA_AYAR_ANAHTARI = 'ozel_gun_temalari'
const OFIS_ANAHTARI = 'mubis_tema_office_v1'
const YEREL_KOPYA = 'mubis_tema_ayar_v1'

// İlk boyamada tema hazır olsun diye son bilinen ayarın yerel kopyası okunur;
// sunucudan okuma tamamlanınca bu kopya tazelenir.
let _ham = (() => {
  try { return localStorage.getItem(YEREL_KOPYA) || null } catch { return null }
})()
let _yuklendi = false
let _ofisId = null

function yerelKopyaYaz(ham) {
  try {
    if (ham == null) localStorage.removeItem(YEREL_KOPYA)
    else localStorage.setItem(YEREL_KOPYA, ham)
  } catch { /* yoksay */ }
}

// Sayfa ilk açılışında, React yüklenmeden önce olası titremeyi azaltmak için
// oturumun ofis ipucu son bilinen ofis kimliğiyle okunur.
function ipucuOfisId() {
  try {
    const v = localStorage.getItem(OFIS_ANAHTARI)
    return v ? Number(v) : null
  } catch { return null }
}

export function temaOfisId(officeId) {
  if (officeId != null && Number.isFinite(Number(officeId))) {
    _ofisId = Number(officeId)
    try { localStorage.setItem(OFIS_ANAHTARI, String(_ofisId)) } catch { /* yoksay */ }
  }
  return _ofisId ?? ipucuOfisId() ?? 1
}

async function oturumTokeni() {
  try {
    const { data } = await supabase.auth.getSession()
    return data?.session?.access_token || ''
  } catch { return '' }
}

// Sunucudan (app_settings) tema ayarını okur. Bulunamazsa null döner.
// app_settings satırları oturum açmamış ziyaretçilere kapalı olabildiğinden
// (RLS) doğrudan okuma boş/hata dönerse herkese açık /api/tema köprüsü denenir.
export async function temaAyariniGetir(ofisId) {
  const ofis = temaOfisId(ofisId)
  try {
    let sorgu = supabase
      .from('app_settings')
      .select('value')
      .eq('key', TEMA_AYAR_ANAHTARI)
    try { sorgu = sorgu.eq('office_id', ofis) } catch { /* eski şema: office_id yok */ }
    const { data, error } = await sorgu.limit(1)
    if (!error && Array.isArray(data) && data.length) return data[0]?.value ?? null
  } catch { /* köprüye düş */ }
  try {
    const r = await fetch(`/api/tema?office_id=${encodeURIComponent(ofis)}`, { cache: 'no-store', signal: AbortSignal.timeout(8000) })
    if (r.ok) {
      const j = await r.json()
      if (j && j.ok) return j.deger ?? null
    }
  } catch { /* tema kapalı kalır */ }
  return null
}

export async function temaAyarlariniYukle(ofisId) {
  try {
    _ham = await temaAyariniGetir(ofisId)
  } catch {
    // office_id kolonu olmayan eski kurulumlarda anahtarsız dene
    try {
      const { data } = await supabase.from('app_settings').select('value').eq('key', TEMA_AYAR_ANAHTARI).limit(1)
      _ham = Array.isArray(data) && data.length ? data[0]?.value : null
    } catch { _ham = null }
  }
  _yuklendi = true
  yerelKopyaYaz(_ham)
  return _ham
}

export function temaDepoListesi() {
  return temaListesiniCoz(_ham)
}

export function temaDepoAktif(tarih = new Date()) {
  return aktifTemayiBul(temaDepoListesi(), tarih)
}

export function temaDepoYuklendi() {
  return _yuklendi
}

// Tema yönetimi (admin/personel): /api/app-settings köprüsüyle sunucuya yazar
// (RLS izni olmayan oturumlarda da çalışır), ardından yerel önbelleği günceller
// ve dinleyicilere haber verir.
export async function temaAyarlariniKaydet(liste, ofisId) {
  const ofis = temaOfisId(ofisId)
  const deger = temaAyarlariJson(liste)
  const token = await oturumTokeni()
  const r = await fetch('/api/app-settings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify({ key: TEMA_AYAR_ANAHTARI, value: deger, office_id: ofis })
  })
  let j = {}
  try { j = await r.json() } catch { /* boş */ }
  if (!r.ok || j.error) throw new Error(j.error || `Tema ayarı kaydedilemedi (${r.status})`)
  _ham = deger
  _yuklendi = true
  yerelKopyaYaz(_ham)
  try {
    window.dispatchEvent(new CustomEvent('mubis-tema-degisti', { detail: { liste: temaDepoListesi() } }))
  } catch { /* yoksay */ }
  return temaDepoListesi()
}

// Tüm efektler kapalı, tüm temalar pasif: yönetim panelini sıfırlamak için
export function varsayilanTemaListesi() {
  return VARSAYILAN_TEMALAR.map(k => ({ ...k, aktif: false, zamanli: true, bas: k.donem ? { ay: k.donem.bas[0], gun: k.donem.bas[1] } : null, bit: k.donem ? { ay: k.donem.bit[0], gun: k.donem.bit[1] } : null, efektler: { ...k.efektler } }))
}

// Sayfa açılmadan önce (main.jsx) tema ayarını arka planda ısıt: ilk boyamada
// tema hazır olsun. Hata olursa sessizce geçilir (tema kapalı kalır).
export function temaOnIsit(ofisId) {
  temaAyarlariniYukle(ofisId).catch(() => {})
}
