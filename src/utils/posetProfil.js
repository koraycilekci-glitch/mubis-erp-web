// Poşet / GEKAP (3 aylık) beyan profili yardımcıları.
//
// GEKAP poşet beyanı çeyrekliktir. Profilde işaret çeyreğin SON ayında
// tutulur: Mart (2), Haziran (5), Eylül (8), Aralık (11) — { period: '3aylik', active: true }.
// Beyan ve ödeme, çeyreği izleyen ayın SON günüdür:
//   30 Nisan / 31 Temmuz / 31 Ekim / 31 Ocak (hafta sonu/tatilde ileri iş günü).
//
// Durum anahtarı çeyrek sonu ayıdır: `${belongYear}_${qEnd}_poset`
// (örn. Ocak-Mart 2026 -> 2026_2_poset); matris, GİB aktarımı ve ana ekran
// aynı anahtarı kullanır. Eski (aylık) profil kayıtlarında aynı aylarda
// period: 'aylik' bulunabilir — geriye dönük uyumluluk için kabul edilir.

export const POSET_UC_AYLIK_AYLAR = [2, 5, 8, 11]

/** Profilde çeyreklik poşet/GEKAP beyanı açık mı? (month: 0-tablı çeyrek sonu ayı) */
export function posetUcAylikMi(posetProfil, month) {
  const m = Number(month)
  if (!POSET_UC_AYLIK_AYLAR.includes(m)) return false
  const md = posetProfil?.[m]
  if (!md || md.active === false || md.period === 'yok') return false
  return md.period === '3aylik' || md.period === 'aylik'
}

/** Müşterinin yıl içinde en az bir çeyrekte poşet mükellefiyeti var mı? */
export function posetMukellefiMi(posetProfil) {
  return POSET_UC_AYLIK_AYLAR.some(m => posetUcAylikMi(posetProfil, m))
}

/** Çeyrek sonu ayı -> dönem ayları (örn. 8 -> [6, 7, 8]) */
export function posetCeyrekAylari(month) {
  const m = Number(month)
  return POSET_UC_AYLIK_AYLAR.includes(m) ? [m - 2, m - 1, m] : []
}

/** Verilme (filing) ayı -> çeyrek sonu ayı (Nisan->2, Temmuz->5, Ekim->8, Ocak->11) */
export function posetCeyrekSonuAy(filingMonth) {
  const m = Number(filingMonth)
  if (![3, 6, 9, 0].includes(m)) return null
  return (m + 11) % 12
}
