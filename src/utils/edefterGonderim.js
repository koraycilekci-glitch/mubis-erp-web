import { edefterAktifYil, lucaBilgileri } from './musteriYilBilgileri.js'

export const EDEFTER_AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']

export function edefterAktif(musteri, yil) {
  if (yil != null) return edefterAktifYil(musteri, yil)
  const deger = musteri?.edefter
  return deger === true || deger === 1 || (typeof deger === 'string' && deger.trim().toLowerCase() === 'true')
}

export function edefterPeriyot(musteri, yil) {
  const yilPeriyotlari = lucaBilgileri(musteri).edefterPeriodYil
  const yilPeriyodu = yil != null && yilPeriyotlari && typeof yilPeriyotlari === 'object' ? yilPeriyotlari[String(yil)] : undefined
  const deger = String(yilPeriyodu ?? musteri?.edefterPeriod ?? musteri?.edefter_period ?? 'aylik').toLocaleLowerCase('tr').replace(/[\s_-]/g, '')
  if (['3aylik', '3aylık', 'ucaylik', 'ucaylık', 'üçaylık', 'üçaylik', '3ay'].includes(deger)) return '3aylik'
  if (['aylik', 'aylık'].includes(deger)) return 'aylik'
  return 'belirsiz'
}

export function edefterDonemEtiketi(periyot, ay) {
  if (!Number.isInteger(ay) || ay < 1 || ay > 12) return '—'
  if (periyot === '3aylik') return `${Math.floor((ay - 1) / 3) + 1}. dönem`
  if (periyot === 'aylik') return 'Aylık'
  return 'Periyot belirsiz'
}

export function edefterAyAraligi(aylar) {
  const gecerli = [...new Set((Array.isArray(aylar) ? aylar : []).filter(ay => Number.isInteger(ay) && ay >= 1 && ay <= 12))].sort((sol, sag) => sol - sag)
  if (!gecerli.length) return []
  return Array.from({ length: gecerli[gecerli.length - 1] - gecerli[0] + 1 }, (_, index) => gecerli[0] + index)
}
