import { IL_LISTESI, ilIlceleri } from '../data/ilIlce'

// Mükellef kimliği ve adres yardımcıları.
// Kural (mali müşavir tercihi):
//   • Şahıs işletmesi / gerçek kişi  → TCKN ile işlem yapılır
//   • Şirket / tüzel kişi            → VKN ile işlem yapılır

const rakam = (v) => String(v ?? '').replace(/\D/g, '')

const sade = (s) => String(s ?? '')
  .toLocaleUpperCase('tr')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/İ/g, 'I')
  .replace(/ı/g, 'I')
  .replace(/[^A-Z0-9]/g, '')

export function sirketMi(client = {}) {
  const tip = String(client.type || client.musteri_sinifi || '').toLocaleLowerCase('tr')
  if (/^(company|sirket|şirket|kurum|tuzel|tüzel|limited|ltd|anonim)/.test(tip)) return true
  if (/^(individual|sahis|şahıs|gercek|gerçek|serbest)/.test(tip)) return false
  const vkn = rakam(client.vkn || client.tax_no)
  const tc = rakam(client.tc || client.tc_no)
  if (vkn.length === 10 && tc.length !== 11) return true
  if (tc.length === 11 && vkn.length !== 10) return false
  if (/limited|anonim|şirket|sirket|ltd|a\.ş|a\.s/i.test(String(client.name || client.company || ''))) return true
  return false
}

export const sahisMi = (client) => !sirketMi(client || {})

/** Mükellefin işlem kimliği: şahıs → TCKN, şirket → VKN. */
export function vergiKimligi(client = {}) {
  const vkn = rakam(client.vkn || client.tax_no)
  const tc = rakam(client.tc || client.tc_no)
  if (sirketMi(client)) return vkn || tc
  return tc || vkn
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
  if (kayitli) return kayitli.toLocaleUpperCase('tr')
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
  if (kayitli) return kayitli.toLocaleUpperCase('tr')
  const metin = sade(adres)
  if (!metin) return ''
  const adaylar = ilIlceleri(String(il || '').toLocaleUpperCase('tr'))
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
