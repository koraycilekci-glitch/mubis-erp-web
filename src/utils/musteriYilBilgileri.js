// Musteri sinifi ve e-Defter durumunu YIL bazinda tutan yardimcilar.
//
// Veriler clients.luca_bilgileri (JSONB) icinde saklanir:
//   {
//     sinifYil:        { "2026": "2. Sinif", "2027": "1. Sinif" },
//     edefterYil:      { "2026": true, "2027": false },
//     edefterPeriodYil:{ "2026": "aylik", "2027": "3aylik" }
//   }
//
// Yil icin kayit yoksa eski (legacy) alanlara dusulur; boylece mevcut
// musterilerin davranisi degismeden kalir ve kullanici yil secince kayit
// o yila ozel olur.

const simdikiYil = () => new Date().getFullYear()

export function sayiYil(deger) {
  const y = parseInt(String(deger ?? ''), 10)
  return Number.isFinite(y) && y >= 1901 && y <= 2199 ? y : null
}

export function lucaBilgileri(client) {
  return (client && (client.lucaBilgileri || client.luca_bilgileri)) || {}
}

function harita(client, anahtar) {
  const m = lucaBilgileri(client)[anahtar]
  return m && typeof m === 'object' && !Array.isArray(m) ? m : {}
}

function boolDeger(v) {
  return v === true || v === 1 || (typeof v === 'string' && v.trim().toLowerCase() === 'true')
}

export function eimzaKullanimi(client) {
  const deger = lucaBilgileri(client).eimzaKullanimi
  return deger === 'musavir' || deger === 'mukellef' ? deger : ''
}

export function eimzaKullaniminiAyarla(client, deger) {
  return { ...lucaBilgileri(client), eimzaKullanimi: deger === 'musavir' || deger === 'mukellef' ? deger : '' }
}

export function sinifYilHaritasi(client) {
  return harita(client, 'sinifYil')
}

// Secilen yil icin musteri sinifi. Yil kaydi varsa onu, yoksa eski
// musteri_sinifi alanini dondurur.
export function musteriSinifiYil(client, yil) {
  const y = sayiYil(yil) || simdikiYil()
  const map = sinifYilHaritasi(client)
  const key = String(y)
  if (Object.prototype.hasOwnProperty.call(map, key)) {
    const deger = map[key]
    return deger != null && String(deger).trim() !== '' ? String(deger) : ''
  }
  return client?.musteriSinifi || client?.musteri_sinifi || ''
}

// Yeni lucaBilgileri nesnesi dondurur (client'i degistirmez).
export function sinifYiliniAyarla(client, yil, sinif) {
  const y = sayiYil(yil) || simdikiYil()
  const lb = { ...lucaBilgileri(client) }
  const map = { ...sinifYilHaritasi(client) }
  if (sinif != null && String(sinif).trim() !== '') map[String(y)] = sinif
  else map[String(y)] = null
  lb.sinifYil = map
  return lb
}

export function edefterYilHaritasi(client) {
  return harita(client, 'edefterYil')
}

// Secilen yilda e-Defter mukellefi mi? Yil kaydi varsa onu, yoksa eski
// edefter bayragini kullanir.
export function edefterAktifYil(client, yil) {
  const y = sayiYil(yil) || simdikiYil()
  const map = edefterYilHaritasi(client)
  const key = String(y)
  if (Object.prototype.hasOwnProperty.call(map, key)) return boolDeger(map[key])
  return boolDeger(client?.edefter)
}

export function edefterPeriyotYil(client, yil) {
  const y = sayiYil(yil) || simdikiYil()
  const map = harita(client, 'edefterPeriodYil')
  const key = String(y)
  const normalize = (p) => {
    const s = String(p || '').toLowerCase().replace(/[\s_-]/g, '')
    return s === '3aylik' || s === 'ucaylik' || s === '3ay' ? '3aylik' : 'aylik'
  }
  if (map[key]) return normalize(map[key])
  return normalize(client?.edefterPeriod || 'aylik')
}

// Yeni lucaBilgileri nesnesi dondurur (client'i degistirmez).
export function edefterYiliniAyarla(client, yil, aktif, periyot) {
  const y = sayiYil(yil) || simdikiYil()
  const lb = { ...lucaBilgileri(client) }
  const map = { ...edefterYilHaritasi(client) }
  map[String(y)] = !!aktif
  lb.edefterYil = map
  if (periyot) {
    const pmap = { ...harita(client, 'edefterPeriodYil') }
    pmap[String(y)] = periyot === '3aylik' ? '3aylik' : 'aylik'
    lb.edefterPeriodYil = pmap
  }
  return lb
}

// Mükellef türü: 'kurumlar' | 'gelir' | ''
// Kaynak sirasi: tax_type (Vergi Türü) -> sınıf -> müşteri türü.
// Admin panelindeki kurumlar/gelir sayaclari da tax_type'i esas alir.
export function vergiMukellefTuru(client, yil) {
  const taxType = String(client?.taxType || client?.tax_type || '').toLocaleLowerCase('tr')
  if (taxType.includes('kurum')) return 'kurumlar'
  if (taxType.includes('gelir')) return 'gelir'
  const sinif = String(musteriSinifiYil(client, yil)).toLocaleLowerCase('tr')
  if (sinif.includes('serbest meslek') || sinif.includes('basit usul')) return 'gelir'
  if (client?.type === 'company') return 'kurumlar'
  if (['individual', 'adi_ortaklik', 'personal', 'apartman_yonetimi', 'dernek'].includes(client?.type)) return 'gelir'
  return ''
}

// Yil secim kutulari icin: merkez yil -2 ... +2
export function yilSecenekleri(merkez) {
  const y = sayiYil(merkez) || simdikiYil()
  return [y - 2, y - 1, y, y + 1, y + 2]
}
