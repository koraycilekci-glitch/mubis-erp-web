// Asgari ücret (brüt) yıllık değerleri.
// Kaynak: Resmî Gazete / ÇSGB asgari ücret duyuruları. Ocak ayında yeni yıl
// değeri yayımlandığında bu tablodaki ilgili satır güncellenmelidir.
// Not: Tutar BRÜT asgari ücrettir (işçi SGK + işsizlik + gelir/damga vergisi
// düşülmeden önceki tutar).
export const ASGARI_BRUT_UCRETLER = {
  2024: 20002.50,
  2025: 26005.50,
  2026: 33030.00,
}

// Verilen yıl için brüt asgari ücret. Tabloda yoksa en yakın (en yeni) değer
// kullanılır; böylece yeni yılda tablo güncellenmese bile makul bir değer kalır.
export function asgariBrutUcret(yil = new Date().getFullYear()) {
  const hedef = Number(yil) || new Date().getFullYear()
  if (ASGARI_BRUT_UCRETLER[hedef]) return ASGARI_BRUT_UCRETLER[hedef]
  const yillar = Object.keys(ASGARI_BRUT_UCRETLER).map(Number).sort((a, b) => a - b)
  const kucukEsit = yillar.filter(y => y <= hedef)
  if (kucukEsit.length) return ASGARI_BRUT_UCRETLER[kucukEsit[kucukEsit.length - 1]]
  return ASGARI_BRUT_UCRETLER[yillar[yillar.length - 1]]
}

// "33.030,00" biçiminde gösterim
export function asgariBrutUcretMetni(yil) {
  return asgariBrutUcret(yil).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export default asgariBrutUcret
