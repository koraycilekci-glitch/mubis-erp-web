// 2.8.483: KDV1 tahakkuk fişi (0015 - KDV satırı) okuma yardımcıları.
// Tahakkuk fişi sütunları: TÜRÜ | MATRAH | ORAN | TAHAKKUK EDEN | MAHSUP EDİLEN | ÖDENECEK OLAN | VADESİ
// Örnek satır (düz metin): "0015 - KDV 125.963,30 12.596,33 140.868,26 0,00 28/12/2026"
// KURAL: MAHSUP EDİLEN > TAHAKKUK EDEN ise aradaki fark sonraki aya DEVREDEN KDV'dir.
// TAHAKKUK EDEN >= MAHSUP EDİLEN ise devreden KDV uyarısı YAZILMAZ.
// Yalnız KDV (KDV1) tahakkukları için kullanılır; KDV2 (4017), SGK, Muhtasar vb. kapsam dışıdır.

const AYLAR_TR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']

function trTutarOku(ham) {
  const s = String(ham || '').trim()
  if (!s) return 0
  const temiz = s.replace(/\./g, '').replace(',', '.')
  const n = parseFloat(temiz)
  return Number.isFinite(n) ? n : 0
}

function ikiHane(n) {
  return Math.round((Number(n) || 0) * 100) / 100
}

/**
 * Tahakkuk fişi düz metninden 0015 - KDV satırını okur.
 * Döner: { matrah, tahakkukEden, mahsupEdilen, odenecek, devreden } | null
 * devreden = MAHSUP EDİLEN - TAHAKKUK EDEN (yalnız mahsup > tahakkuk eden ise, aksi halde 0)
 */
export function kdvTahakkukSatiriOku(metin) {
  const t = String(metin || '').replace(/\s+/g, ' ')
  const m = t.match(/0015\s*[-–—]\s*KDV\b/i)
  if (!m || m.index == null) return null
  const pencere = t.slice(m.index, m.index + 180)
  const tutarlar = (pencere.match(/\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}/g) || []).slice(0, 4)
  if (tutarlar.length < 4) return null
  const matrah = trTutarOku(tutarlar[0])
  const tahakkukEden = trTutarOku(tutarlar[1])
  const mahsupEdilen = trTutarOku(tutarlar[2])
  const odenecek = trTutarOku(tutarlar[3])
  // Devreden yorumu için hem tahakkuk eden hem mahsup edilen > 0 olmalı;
  // sütunlar güvenilir okunmadıysa (0/eksik) uyarı yazılmaz.
  if (!(tahakkukEden > 0) || !(mahsupEdilen > 0)) return null
  const fark = ikiHane(mahsupEdilen - tahakkukEden)
  return {
    matrah,
    tahakkukEden,
    mahsupEdilen,
    odenecek,
    devreden: fark > 0 ? fark : 0
  }
}

/** KDV dönemi (0-tabanlı ay) için sonraki ayın adı: Kasım(10) -> Aralık */
export function kdvDevredenAyAdi(month0) {
  const i = Number(month0)
  if (!Number.isInteger(i) || i < 0 || i > 11) return ''
  return AYLAR_TR[(i + 1) % 12]
}
