// Beyan onayından sonra tahakkuk gönderim kuyruğu.
//
// AMAÇ: Aynı müşterinin SGK ve Muhtasar tahakkukları ART ARDA onaylandığında
// müşteriye iki ayrı mesaj yerine TEK üst yazı ve tek gönderim gitsin.
//
// ÇALIŞMA: Onaydan sonra kalem kuyruğa yazılır. BİRLEŞTİRME_MS boyunca aynı
// müşteri için yeni kalem gelirse aynı mesaja eklenir; süre dolunca (veya
// kullanıcı "Şimdi Gönder"e basınca) tek seferde gönderilir. Kuyruk
// localStorage'da tutulur; sayfa yenilenirse kaybolmaz.

const ANAHTAR = 'mubis_tahakkuk_kuyrugu_v1'

// Aynı müşterinin ikinci beyanı bu süre içinde onaylanırsa tek mesaja eklenir.
export const BIRLESTIRME_MS = 90 * 1000

function oku() {
  try {
    const ham = localStorage.getItem(ANAHTAR)
    if (!ham) return []
    const liste = JSON.parse(ham)
    return Array.isArray(liste) ? liste.filter(k => k && k.id && k.clientId) : []
  } catch { return [] }
}

function yaz(liste) {
  try { localStorage.setItem(ANAHTAR, JSON.stringify(liste)) } catch { /* kota */ }
}

export function kuyrukListesi() {
  return oku()
}

export function musteriKalemleri(clientId) {
  return oku().filter(k => String(k.clientId) === String(clientId))
}

export function bekleyenMusteriSayisi() {
  return new Set(oku().map(k => String(k.clientId))).size
}

// Kalem ekle (aynı id varsa güncellenir, eklenme zamanı KORUNUR ki
// birleştirme penceresi ikinci eklemede sıfırlanmasın).
export function kuyrugaEkle(kalem) {
  if (!kalem?.clientId || !kalem?.id) return oku()
  const liste = oku()
  const mevcut = liste.find(k => k.id === kalem.id)
  if (mevcut) {
    Object.assign(mevcut, kalem, { eklenme: mevcut.eklenme || Date.now() })
  } else {
    liste.push({ ...kalem, eklenme: Date.now() })
  }
  // 6 saatten eski kalemler (gönderilemeyen artıklar) temizlenir.
  const sinir = Date.now() - 6 * 60 * 60 * 1000
  yaz(liste.filter(k => (k.eklenme || 0) > sinir))
  return oku()
}

export function kuyruktanSil(idler) {
  const silinecek = new Set((Array.isArray(idler) ? idler : [idler]).filter(Boolean).map(String))
  if (!silinecek.size) return oku()
  yaz(oku().filter(k => !silinecek.has(String(k.id))))
  return oku()
}

// Birleştirme penceresi doldu mu? (ilk kalemin eklenme zamanına göre)
export function birlestirmeBittiMi(clientId, simdi = Date.now()) {
  const kalemler = musteriKalemleri(clientId)
  if (!kalemler.length) return false
  const ilk = Math.min(...kalemler.map(k => Number(k.eklenme) || simdi))
  return simdi - ilk >= BIRLESTIRME_MS
}

// Kuyruktaki kalemleri toplu gönderim girdisine çevirir.
// Kalem: { id, clientId, clientName, beyan, tahakkukBelgeleri }
export function topluGonderimGirdisi(clientId) {
  return musteriKalemleri(clientId)
    .sort((a, b) => (Number(a.eklenme) || 0) - (Number(b.eklenme) || 0))
    .map(k => ({ beyan: k.beyan, tahakkukBelgeleri: Array.isArray(k.tahakkukBelgeleri) ? k.tahakkukBelgeleri : [] }))
}

export default {
  BIRLESTIRME_MS,
  kuyrukListesi,
  musteriKalemleri,
  bekleyenMusteriSayisi,
  kuyrugaEkle,
  kuyruktanSil,
  birlestirmeBittiMi,
  topluGonderimGirdisi
}
