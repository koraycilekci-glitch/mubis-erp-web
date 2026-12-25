import { IL_LISTESI, ilIlceleri } from '../data/ilIlce'

// Mükellef kimliği ve adres yardımcıları.
// Kural (mali müşavir tercihi):
//   • Şahıs işletmesi / gerçek kişi  → TCKN ile işlem yapılır (alıcı: ad/soyad)
//   • Şirket / tüzel kişi            → VKN ile işlem yapılır (alıcı: ünvan)

// Sahibinden gelen kayıt hem "tam müşteri" (client.vkn/tc/name/city/...)
/// hem "son kullanılan alıcı" kaydı olabilir
/// (aliciVknTckn/unvan/adi/soyad/vergiDairesi/aliciIl/aliciIlce/adres).
/// Her iki şekli de normalize eder.
function normalizeClient(client = {}) {
  const c = client || {}
  // "Son kullanılan alıcı" kaydında kimlik `vknTckn` alanında tek parça
  // gelir; 10 hane VKN, 11 hane TCKN'dir. Tam müşteri kaydında ayrı
  // `vkn` / `tc` alanları bulunur.
  const kimlik = rakam(c.vkn || c.tax_no || c.vknTckn || c.aliciVknTckn || '')
  const vkn = kimlik.length === 10 ? kimlik : rakam(c.vkn || c.tax_no || '')
  const tc = rakam(c.tc || c.tc_no || '') || (kimlik.length === 11 ? kimlik : '')
  const name = c.name || c.company || c.unvan || [c.adi, c.soyad].filter(Boolean).join(' ')
  const city = c.city || c.il || c.aliciIl || ''
  const district = c.district || c.ilce || c.aliciIlce || ''
  const address = c.address || c.adres || c.aliciAdres || ''
  const tax_office = c.tax_office || c.vergi_dairesi || c.vergiDairesi || c.aliciVergiDairesi || ''
  const type = c.type || c.musteri_sinifi || ''
  return { vkn, tc, name, city, district, address, tax_office, type }
}

const rakam = (v) => String(v ?? '').replace(/\D/g, '')

const sade = (s) => String(s ?? '')
  .toLocaleUpperCase('tr')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/İ/g, 'I')
  .replace(/ı/g, 'I')
  .replace(/[^A-Z0-9]/g, '')

export function sirketMi(client = {}) {
  const c = normalizeClient(client)
  const tip = String(c.type).toLocaleLowerCase('tr')
  if (/^(company|sirket|şirket|kurum|tuzel|tüzel|limited|ltd|anonim)/.test(tip)) return true
  if (/^(individual|sahis|şahıs|gercek|gerçek|serbest)/.test(tip)) return false
  if (c.vkn.length === 10 && c.tc.length !== 11) return true
  if (c.tc.length === 11 && c.vkn.length !== 10) return false
  const ad = String(c.name).toLocaleLowerCase('tr')
  if (/limited|anonim|şirket|sirket|ltd|a\.ş|a\.s/.test(ad)) return true
  return false
}

export const sahisMi = (client) => !sirketMi(client || {})

/** Mükellefin işlem kimliği: şahıs → TCKN, şirket → VKN. */
export function vergiKimligi(client = {}) {
  const c = normalizeClient(client)
  if (sirketMi(c)) return c.vkn || c.tc
  return c.tc || c.vkn
}

/** Ünvanı ad/soyad olarak ayırır (şahıslarda). */
export function adSoyadAyir(unvan = '') {
  const parcalar = String(unvan).trim().split(/\s+/).filter(Boolean)
  if (!parcalar.length) return { ad: '', soyad: '' }
  const soyad = parcalar.length > 1 ? parcalar.pop() : ''
  return { ad: parcalar.join(' '), soyad }
}

export function ilTahmini(adres, mevcutIl = '') {
  const kayitli = String(mevcutIl || '').trim()
  if (kayitli) {
    // "İstanbul", "Istanbul", "istanbul" gibi yazımları listedeki
    // "İSTANBUL" değerine getir; <select> ancak birebir eşleşince dolar.
    const anahtar = sade(kayitli)
    const eslesen = IL_LISTESI.find((il) => sade(il) === anahtar)
    return eslesen || kayitli.toLocaleUpperCase('tr')
  }
  const metin = sade(adres)
  if (!metin) return ''
  const eslesen = IL_LISTESI
    .map((il) => ({ il, anahtar: sade(il) }))
    .filter(({ anahtar }) => anahtar.length >= 3 && metin.includes(anahtar))
    .sort((a, b) => b.anahtar.length - a.anahtar.length)[0]
  return eslesen?.il || ''
}

/**
 * İlçeyi belirler: kayıtlı ilçe varsa onu, yoksa adres metninden tahmin eder.
 * Adres "… BEŞİKTAŞ/İSTANBUL" gibi bitiyorsa il listesindeki gerçek ilçe adıyla
 * eşleştirilir (Türkçe karakter farkı tolere edilir).
 */
export function ilceTahmini(il, adres, mevcutIlce = '') {
  const kayitli = String(mevcutIlce || '').trim()
  const adaylar = ilIlceleri(ilTahmini('', il))
  if (kayitli) {
    const anahtar = sade(kayitli)
    const eslesen = adaylar.find((ad) => sade(ad) === anahtar)
    return eslesen || kayitli.toLocaleUpperCase('tr')
  }
  const metin = sade(adres)
  if (!metin) return ''
  const eslesen = adaylar
    .map((ad) => ({ ad, anahtar: sade(ad) }))
    .filter(({ anahtar }) => anahtar.length >= 3 && metin.includes(anahtar))
    .sort((a, b) => b.anahtar.length - a.anahtar.length)[0]
  if (eslesen) return eslesen.ad
  const sonSatir = String(adres || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean).at(-1) || ''
  const parca = String(sonSatir.split(/[\/,]/)[0] || '').replace(/[0-9]/g, '').replace(/\s+/g, ' ').trim()
  if (!parca) return ''
  const yakin = adaylar.find((ad) => sade(ad) === sade(parca))
  return yakin || parca.toLocaleUpperCase('tr')
}

export { sade as adresSadele }

/** Müşteri kaydından alıcı bilgileri (kurum/şahıs ayrımı VKN uzunluğuna göre). */
export function aliciBilgileri(client = {}) {
  const c = normalizeClient(client)
  const sahis = sahisMi(c)
  const kimlik = vergiKimligi(c)
  const unvan = String(c.name).trim()
  const { ad, soyad } = sahis ? adSoyadAyir(unvan) : { ad: '', soyad: '' }
  const il = ilTahmini(c.address, c.city)
  return {
    aliciVknTckn: kimlik,
    aliciUnvan: sahis ? '' : unvan,
    aliciAd: sahis ? ad : '',
    aliciSoyad: sahis ? soyad : '',
    aliciVergiDairesi: String(c.tax_office).trim(),
    aliciUlke: 'TÜRKİYE',
    aliciIl: il,
    aliciIlce: ilceTahmini(il, c.address, c.district),
    aliciAdres: String(c.address).trim()
  }
}
