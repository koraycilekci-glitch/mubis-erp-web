// Toplu ödeme (Ödeme Takip): aynı mükellefe girilen ödemeleri biriktirip
// WhatsApp ödeme bilgi mesajını tek seferde gönderme yardımcıları.
// Bekleyen liste ve "Toplu ödeme" kutusu tercihi mükellef bazında tarayıcıda
// (localStorage) tutulur; sayfa yenilense de kaybolmaz.
import { fmtTL, bugunEtiketi, ODEME_IMZA, aylarEtiketi } from './odemeBildirimMetni'

const BEKLEYEN_ONEK = 'mubis-toplu-odeme-bekleyen-v1:'
const TERCIH_ONEK = 'mubis-toplu-odeme-tercih-v1:'

const oku = (anahtar, varsayilan) => {
  try {
    const ham = localStorage.getItem(anahtar)
    if (ham == null) return varsayilan
    const v = JSON.parse(ham)
    return v ?? varsayilan
  } catch { return varsayilan }
}
const yaz = (anahtar, deger) => {
  try { localStorage.setItem(anahtar, JSON.stringify(deger)) } catch { /* depolama kapalı/taşmış */ }
}

export function topluBekleyenOku(clientId) {
  if (clientId == null) return []
  const liste = oku(BEKLEYEN_ONEK + String(clientId), [])
  return Array.isArray(liste) ? liste.filter(x => x && typeof x === 'object') : []
}

export function topluBekleyenYaz(clientId, liste) {
  if (clientId == null) return
  const temiz = (Array.isArray(liste) ? liste : []).filter(x => x && typeof x === 'object')
  if (!temiz.length) { try { localStorage.removeItem(BEKLEYEN_ONEK + String(clientId)) } catch { /* yoksay */ } return }
  yaz(BEKLEYEN_ONEK + String(clientId), temiz)
}

export function topluBekleyenTemizle(clientId) {
  topluBekleyenYaz(clientId, [])
}

export function topluTercihOku(clientId) {
  if (clientId == null) return false
  return oku(TERCIH_ONEK + String(clientId), false) === true
}

export function topluTercihYaz(clientId, deger) {
  if (clientId == null) return
  yaz(TERCIH_ONEK + String(clientId), deger === true)
}

// Aylık ödemede kapsanan aylar (tutar birden fazla ayı karşılıyorsa) —
// odemeBildirimMetni'ndeki kapsananAylar ile aynı mantık; burada döngü
// bağımlılığı olmasın diye yerel kopya.
function kapsananAylarYerel(baslangicAy, tutar, aylikTutarlar = {}) {
  const ay = Number(baslangicAy)
  if (!Number.isInteger(ay) || ay < 1 || ay > 12) return []
  let kalan = Number(tutar) || 0
  const aylar = []
  for (let m = ay; m <= 12; m++) {
    const bedel = Number(aylikTutarlar[m]) || 0
    aylar.push(m)
    if (bedel <= 0) continue
    kalan -= bedel
    if (kalan <= 0) break
  }
  return aylar
}

// Tek ödeme kaydını mesaj satırına dönüştürür:
//  - aylık    -> { tur:'aylik', yil, ay, aylar:[...], tutar }
//  - defter   -> { tur:'defter', yil, tutar }         ("2027 dijital katılım ücreti")
//  - önceki   -> { tur:'onceki', yil, tutar }
//  - diğer    -> { tur:'diger', etiket, tutar }
export function topluOdemeKalemi(odeme, { aylikTutarlar = {} } = {}) {
  const tutar = Math.round((Number(odeme?.tutar) || 0) * 100) / 100
  const donem = String(odeme?.donem || '').trim()
  const aciklama = String(odeme?.aciklama || '').trim()

  const aylikEs = /^([1-9]\d{3})-(0[1-9]|1[0-2])$/.exec(donem)
  if (aylikEs) {
    const yil = Number(aylikEs[1])
    const baslangicAy = Number(aylikEs[2])
    const kapsanan = kapsananAylarYerel(baslangicAy, tutar, aylikTutarlar)
    return { tur: 'aylik', yil, ay: baslangicAy, aylar: kapsanan.length ? kapsanan : [baslangicAy], tutar, aciklama }
  }

  const defterEs = /^Defter Tasdik(?:\s+([1-9]\d{3}))?$/i.exec(donem)
  if (defterEs) {
    const yil = Number(defterEs[1]) || Number(odeme?.yil) || Number(String(odeme?.odeme_tarihi || '').slice(0, 4)) || null
    return { tur: 'defter', yil, tutar, aciklama }
  }

  const oncekiEs = /^(?:Onceki|Önceki)\s+(?:Donem|Dönem)(?:\s+([1-9]\d{3}))?$/i.exec(donem)
  if (oncekiEs) {
    const yil = oncekiEs[1] ? Number(oncekiEs[1]) : null
    return { tur: 'onceki', yil, tutar, aciklama }
  }

  const etiket = aciklama || donem || 'Ödeme'
  return { tur: 'diger', etiket, tutar, aciklama }
}

// Toplu ödeme mesaj satırları (örnek):
//   2026 Ekim, Kasım muhasebe ücreti: 5.000,00 TL
//   2027 dijital katılım ücreti: 1.500,00 TL
export function topluOdemeSatirlari(odemeler = [], { aylikTutarlar = {} } = {}) {
  const kalemler = (Array.isArray(odemeler) ? odemeler : []).map(o => topluOdemeKalemi(o, { aylikTutarlar }))
    .filter(k => k.tutar > 0)
  const satirlar = []

  // Aylık ücretler: yıla göre grupla; aynı yıldaki aylar tek satırda toplanır.
  const yilGruplari = new Map()
  for (const k of kalemler.filter(x => x.tur === 'aylik')) {
    if (!yilGruplari.has(k.yil)) yilGruplari.set(k.yil, [])
    yilGruplari.get(k.yil).push(k)
  }
  for (const yil of [...yilGruplari.keys()].sort((a, b) => a - b)) {
    const grup = yilGruplari.get(yil)
    const aylar = [...new Set(grup.flatMap(g => g.aylar))].sort((a, b) => a - b)
    const toplam = Math.round(grup.reduce((t, g) => t + g.tutar, 0) * 100) / 100
    if (aylar.length > 1) {
      satirlar.push(`${yil} ${aylarEtiketi(aylar)} muhasebe ücreti: ${fmtTL(toplam)} TL`)
    } else {
      // Tek ay ama birden fazla ödeme satırı olabilir; aynı ay/satırları birleştir.
      const ay = aylar[0]
      satirlar.push(`${yil} ${aylarEtiketi([ay])} muhasebe ücreti: ${fmtTL(toplam)} TL`)
    }
  }

  // Dijital katılım (defter tasdik) ücretleri: yıla göre topla.
  const defterler = new Map()
  for (const k of kalemler.filter(x => x.tur === 'defter')) {
    const anahtar = k.yil || 'genel'
    defterler.set(anahtar, Math.round(((defterler.get(anahtar) || 0) + k.tutar) * 100) / 100)
  }
  for (const [yil, tutar] of [...defterler.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])))) {
    satirlar.push(`${yil === 'genel' ? '' : `${yil} `}dijital katılım ücreti: ${fmtTL(tutar)} TL`)
  }

  // Önceki dönem muhasebe ücretleri.
  const oncekiler = new Map()
  for (const k of kalemler.filter(x => x.tur === 'onceki')) {
    const anahtar = k.yil || 'genel'
    oncekiler.set(anahtar, Math.round(((oncekiler.get(anahtar) || 0) + k.tutar) * 100) / 100)
  }
  for (const [yil, tutar] of [...oncekiler.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])))) {
    satirlar.push(`${yil === 'genel' ? '' : `${yil} yılı `}önceki dönem muhasebe ücreti: ${fmtTL(tutar)} TL`)
  }

  // Diğer kalemler (serbest açıklama).
  const digerleri = new Map()
  for (const k of kalemler.filter(x => x.tur === 'diger')) {
    digerleri.set(k.etiket, Math.round(((digerleri.get(k.etiket) || 0) + k.tutar) * 100) / 100)
  }
  for (const [etiket, tutar] of digerleri) {
    satirlar.push(`${etiket}: ${fmtTL(tutar)} TL`)
  }

  const toplam = Math.round(kalemler.reduce((t, k) => t + k.tutar, 0) * 100) / 100
  return { satirlar, toplam }
}

// Toplu ödeme WhatsApp mesajı.
export function topluOdemeBilgiMesaji({ ad, odemeler = [], aylikTutarlar = {}, ozet = {}, tarih = new Date() }) {
  const isim = String(ad || 'Değerli Müşterimiz').trim()
  const { satirlar, toplam } = topluOdemeSatirlari(odemeler, { aylikTutarlar })
  if (!satirlar.length) return ''
  const mesaj = [`Sayın ${isim},`, '']
  mesaj.push('Aşağıdaki ödemeleriniz kayıtlara işlenmiştir:')
  mesaj.push('')
  mesaj.push(...satirlar.map(s => `• ${s}`))
  if (satirlar.length > 1) {
    mesaj.push('')
    mesaj.push(`Toplam: ${fmtTL(toplam)} TL`)
  }
  const borcSatirlari = []
  if (ozet && ozet.kalanBorc != null) {
    borcSatirlari.push(`Güncel borcunuz: ${fmtTL(ozet.kalanBorc)} TL'dir.`)
    const donem = Number(ozet.aylikKalan) || 0
    const defter = Number(ozet.defterKalan) || 0
    const onceki = Number(ozet.oncekiKalan) || 0
    if (defter > 0) borcSatirlari.push(`• Defter (dijital dönüşüm katkı payı): ${fmtTL(defter)} TL`)
    if (onceki > 0) borcSatirlari.push(`• Önceki dönem borcu: ${fmtTL(onceki)} TL`)
    if (donem > 0) borcSatirlari.push(`• Dönem borcu: ${fmtTL(donem)} TL`)
    if (donem <= 0 && defter <= 0 && onceki <= 0) borcSatirlari.push('• Borcunuz bulunmamaktadır.')
  }
  if (borcSatirlari.length) { mesaj.push(''); mesaj.push(...borcSatirlari) }
  mesaj.push('')
  mesaj.push(bugunEtiketi(tarih))
  mesaj.push('')
  mesaj.push('Ödeme için teşekkür ederiz.')
  mesaj.push(ODEME_IMZA)
  return mesaj.join('\n')
}

// Tek kalemin kısa etiketi (bekleyen liste rozetleri için).
export function topluOdemeEtiketi(kalem) {
  if (!kalem) return ''
  if (kalem.tur === 'aylik') return `${kalem.yil} ${aylarEtiketi(kalem.aylar?.length ? kalem.aylar : [kalem.ay])} muhasebe ücreti`
  if (kalem.tur === 'defter') return `${kalem.yil ? `${kalem.yil} ` : ''}dijital katılım ücreti`
  if (kalem.tur === 'onceki') return `${kalem.yil ? `${kalem.yil} yılı ` : ''}önceki dönem muhasebe ücreti`
  return kalem.etiket || ''
}

// Tüm mükelleflerde toplu mesajda bekleyen ödemeler: [{ clientId, odemeler }]
export function topluBekleyenTumu() {
  const liste = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k || !k.startsWith(BEKLEYEN_ONEK)) continue
      try {
        const v = JSON.parse(localStorage.getItem(k) || '[]')
        if (Array.isArray(v) && v.length) liste.push({ clientId: k.slice(BEKLEYEN_ONEK.length), odemeler: v })
      } catch { /* bozuk kayıt: yoksay */ }
    }
  } catch { /* yoksay */ }
  return liste
}

// Aynı mükellefe girilen ödeme için bekleyen listeye eklenecek kayıt.
export function topluOdemeKaydi({ kalem, donem, tutar, yil, defterYil, odemeTarihi, aciklama }) {
  return {
    id: `toplu_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    kalem,
    donem: String(donem || ''),
    tutar: Number(tutar) || 0,
    yil: defterYil || yil || null,
    odeme_tarihi: odemeTarihi || new Date().toISOString().split('T')[0],
    aciklama: String(aciklama || ''),
    eklendi: new Date().toISOString()
  }
}
