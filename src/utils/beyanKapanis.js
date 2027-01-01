// Kapanış/devir-giden uygulanan beyan türleri. e-Defter de dönem bazında
// kapanır: devir giden 31.12.2026 ise Aralık 2026 e-Defteri (Mart 2027'de
// yüklenir) açık kalır, 2027 Ocak ve sonrası kapanır.
const KAPANIS_UYGULANAN_TURLER = new Set(['kdv', 'kdv2', 'poset', 'muhtasar', 'muhtasar_3aylik', 'gecici_vergi', 'sgk', 'edefter'])

function tarihAyi(value) {
  if (typeof value !== 'string') return null
  const text = value.trim()
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(text)
  const tr = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(text)
  if (!iso && !tr) return null
  const year = Number(iso ? iso[1] : tr[3])
  const month = Number(iso ? iso[2] : tr[2])
  const day = Number(iso ? iso[3] : tr[1])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return year * 12 + month - 1
}

function kapanisAyi(client) {
  // Devir Giden tarihi varsa işyeri kapanışı gibi davranır: bu aydan
  // SONRAKİ dönemler kapalı sayılır.
  const devirGiden = devirGidenTarihi(client)
  if (devirGiden) return tarihAyi(devirGiden)
  return tarihAyi(client?.closeDate !== undefined ? client.closeDate : client?.close_date)
}

function acilisAyi(client) {
  // Devir Gelen tarihi varsa yeni açılış tarihi gibi davranır: beyan listeleri
  // bu aydan itibaren hazırlanır; öncesi "açılmadı" sayılır.
  const devirGelen = devirGelenTarihi(client)
  if (devirGelen) return tarihAyi(devirGelen)
  return tarihAyi(client?.openDate !== undefined ? client.openDate : client?.open_date)
}

/** Müşteri Devir Gelen (başka muhasebeciden devir alınma) — ham metin. */
export function devirGelenTarihi(client) {
  const dogrudan = client?.transferDate !== undefined ? client.transferDate : client?.transfer_date
  return typeof dogrudan === 'string' && dogrudan.trim() ? dogrudan.trim() : ''
}

/** Müşteri Devir Giden (devredilme/ayrılma) — ham metin. */
export function devirGidenTarihi(client) {
  const dogrudan = client?.transferOutDate !== undefined ? client.transferOutDate : client?.transfer_out_date
  if (typeof dogrudan === 'string' && dogrudan.trim()) return dogrudan.trim()
  // Kolon yoksa (eski kurulum) değer beyan_durumlari içinde saklanır.
  const durumlar = client?.beyanDurumlari || client?.beyan_durumlari
  if (durumlar && typeof durumlar === 'object' && !Array.isArray(durumlar)) {
    const kayit = durumlar._devir_giden
    if (typeof kayit === 'string' && kayit.trim()) return kayit.trim()
  }
  return ''
}

export { acilisAyi }

export function acilisOncesiAy(client, year, month) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return false
  const openedMonth = acilisAyi(client)
  return openedMonth !== null && year * 12 + month - 1 < openedMonth
}

export function beyanDonemiAcilmadi(client, year, months) {
  if (!Number.isInteger(year) || !Array.isArray(months) || !months.length) return false
  if (!months.every(month => Number.isInteger(month) && month >= 0 && month <= 11)) return false
  const openedMonth = acilisAyi(client)
  return openedMonth !== null && year * 12 + Math.max(...months) < openedMonth
}

export function kapanisSonrasiAy(client, year, month) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return false
  const closedMonth = kapanisAyi(client)
  return closedMonth !== null && year * 12 + month - 1 > closedMonth
}

export function beyanDonemiKapandi(client, type, year, months) {
  if ((!KAPANIS_UYGULANAN_TURLER.has(type) && !String(type || '').startsWith('sgk_')) || !Number.isInteger(year) || !Array.isArray(months) || !months.length) return false
  if (!months.every(month => Number.isInteger(month) && month >= 0 && month <= 11)) return false
  const closedMonth = kapanisAyi(client)
  return closedMonth !== null && year * 12 + Math.min(...months) > closedMonth
}

/**
 * Matriste tek sutunda gosterilen yillik beyanlar: tip -> ay indeksi.
 * Beyan VERILDIGI ay esas alinir:
 *   - Gelir Vergisi  : Mart  (sonraki yil)
 *   - Kurumlar Vergisi: Nisan (sonraki yil)
 */
export const YILLIK_BEYAN_TEK_AY = { gelir_vergi: 2, kurumlar_vergi: 3 }

/** Bu tip matriste tek bir ayda mi gosteriliyor? (tek ay indeksi veya null) */
export const yillikBeyanTekAyi = type => YILLIK_BEYAN_TEK_AY[type] ?? null

/** Verilen ayda bu beyan tipi gosterilmeli mi? */
export function yillikBeyanBuAyGosterilirMi(type, month) {
  const tekAy = YILLIK_BEYAN_TEK_AY[type]
  return tekAy === undefined ? true : month === tekAy
}

/**
 * GEÇİCİ VERGİ — beyan VERİLDİĞİ ayda gösterilir (dönem sonu ayı değil):
 *   Şubat  -> 4. dönem (Ekim-Aralık, ÖNCEKİ yıl)
 *   Mayıs  -> 1. dönem (Ocak-Mart)
 *   Ağustos-> 2. dönem (Nisan-Haziran)
 *   Kasım  -> 3. dönem (Temmuz-Eylül)
 * Dönen değer: { months: dönem ayları, yilFarki } veya null (gösterilmez).
 */
export const GECICI_VERGI_DONEMLERI = {
  1: { donem: 4, months: [9, 10, 11], yilFarki: -1 },
  4: { donem: 1, months: [0, 1, 2], yilFarki: 0 },
  7: { donem: 2, months: [3, 4, 5], yilFarki: 0 },
  10: { donem: 3, months: [6, 7, 8], yilFarki: 0 }
}

export function geciciVergiDonemi(month) {
  if (!Number.isInteger(month) || month < 0 || month > 11) return null
  return GECICI_VERGI_DONEMLERI[month] || null
}

/** Geçici vergi beyanının dönem yılı (Şubat ayı önceki yılın 4. dönemidir). */
export function geciciVergiDonemYili(month, gosterimYili) {
  const d = geciciVergiDonemi(month)
  return d ? Number(gosterimYili) + d.yilFarki : Number(gosterimYili)
}

export function matrisBeyanAylari(type, month) {
  if (!Number.isInteger(month) || month < 0 || month > 11) return []
  if (!yillikBeyanBuAyGosterilirMi(type, month)) return []
  if (type === 'gecici_vergi') {
    // Beyan verildiği ayda gösterilir; dönem ayları çeyrek aylarıdır.
    const d = geciciVergiDonemi(month)
    return d ? [...d.months] : []
  }
  if (type === 'muhtasar_3aylik' || type === 'poset' || type === 'gekap') {
    // 3 aylık muhtasar ve GEKAP/Poşet: matris hücresi çeyrek SON ayındadır
    // (Mart/Haziran/Eylül/Aralık), dönem o çeyreğin 3 ayıdır.
    return [2, 5, 8, 11].includes(month) ? [month - 2, month - 1, month] : []
  }
  return [month]
}
