// MUBIS - Manuel HATIRLATMALAR (admin + personel ana ekran / Hatırlatmalar sayfası)
// Kayıt ofis bazli app_settings.hatirlatmalar_v1 anahtarinda JSON dizi olarak
// tutulur — yeni tablo/migration gerektirmez (getAppSetting/setAppSetting ofis
// satirina yazar, RLS personelde de acik).
// Kayit sekli:
//   { id, musteriId|null, musteriAd, baslik, not, tarih:'YYYY-MM-DD',
//     olusturan, olusturanAd, olusturmaTs }
import { getAppSetting, setAppSetting } from './settingsService'

export const HATIRLATMA_KEY = 'hatirlatmalar_v1'

// Tarih stringini 'YYYY-MM-DD' bicimine normalize eder (bozuk/eksikse null)
export function hatirlatmaTarihNormalize(t) {
  const s = String(t || '').trim().slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null
}

export async function hatirlatmalariGetir() {
  try {
    const v = await getAppSetting(HATIRLATMA_KEY)
    const dizi = typeof v === 'string' ? JSON.parse(v || '[]') : v
    if (!Array.isArray(dizi)) return []
    return dizi
      .filter(h => h && typeof h === 'object' && h.id && h.baslik)
      .map(h => ({ ...h, tarih: hatirlatmaTarihNormalize(h.tarih) || '', musteriId: h.musteriId ? Number(h.musteriId) : null }))
  } catch { return [] }
}

export async function hatirlatmalariKaydet(liste) {
  await setAppSetting(HATIRLATMA_KEY, JSON.stringify(Array.isArray(liste) ? liste : []))
  return true
}

// Bugun 'YYYY-MM-DD' (cihaz yerel tarihi — ofis Turkiye'de calisir)
export function hatirlatmaBugun() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// 'YYYY-MM-DD' -> '30.12.2026 Salı' (gunKisa=true ise 'Sal')
export function hatirlatmaTarihTR(iso, gunKisa = false) {
  const t = hatirlatmaTarihNormalize(iso)
  if (!t) return iso || '-'
  const [y, m, g] = t.split('-').map(Number)
  const d = new Date(y, m - 1, g)
  if (isNaN(d.getTime())) return t
  const gunler = gunKisa
    ? ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt']
    : ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi']
  return `${String(g).padStart(2, '0')}.${String(m).padStart(2, '0')}.${y} ${gunler[d.getDay()]}`
}
