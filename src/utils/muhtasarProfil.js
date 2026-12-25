// Muhtasar beyan profili yardimcilari.
//
// Profilde her ay icin { period, active } tutulur:
//   'aylik'  : yalniz o ay icin AYLIK muhtasar beyani
//   '3aylik' : icinde bulundugu ceyrek icin 3 AYLIK muhtasar beyani
//   'ikisi'  : hem o ay icin AYLIK hem icinde bulundugu ceyrek icin 3 AYLIK beyan
//   'yok'    : o ay icin beyan yok
//
// Ornek: Ocak='aylik', Subat='3aylik', Mart='3aylik' ->
//   Ocak ayinda "Muhtasar (Aylik)" listesinde Ocak,
//   1. ceyrek (Mart) ayinda "Muhtasar (3 Aylik)" listesinde Ocak-Subat-Mart gorunur.
// Bir ay 'ikisi' ise hem o ayin aylik listesinde hem ceyregin 3 aylik listesinde yer alir.

export const MUHTASAR_PERIYOTLARI = ['aylik', '3aylik', 'ikisi', 'yok']

export function muhtasarAylikMi(muhtasarProfil, month) {
  const md = muhtasarProfil?.[month]
  if (!md) return true // profil kaydi yoksa eski davranis: aylik
  if (md.active === false) return false
  const p = md.period || 'aylik'
  return p === 'aylik' || p === 'ikisi'
}

export function muhtasarUcAylikMi(muhtasarProfil, month) {
  const bas = Math.floor(Number(month) / 3) * 3
  return [bas, bas + 1, bas + 2].some(m => {
    const md = muhtasarProfil?.[m]
    return !!(md && md.active !== false && (md.period === '3aylik' || md.period === 'ikisi'))
  })
}

// Kapanmis/acilmamis donem kontrolunde profil kaydi verilen periyoda uyuyor mu?
export function muhtasarDonemiKapsar(md, period) {
  if (!md || md.active === false) return false
  const p = md.period || 'aylik'
  if (p === 'ikisi') return true
  return p === period
}
