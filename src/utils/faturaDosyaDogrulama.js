export async function faturaDosyasiniDogrula(veri, beklenen = {}) {
  const bytes = veri instanceof Uint8Array ? veri : new Uint8Array(veri)
  const ad = String(beklenen.ad || '')
  if (Number.isFinite(Number(beklenen.boyut)) && Number(beklenen.boyut) > 0 && bytes.byteLength !== Number(beklenen.boyut)) {
    throw new Error('Belge boyutu, indirme öncesindeki kaynak dosyayla uyuşmuyor.')
  }
  const imza = (deger) => bytes.subarray(0, deger.length).every((b, i) => b === deger[i])
  const metin = new TextDecoder().decode(bytes.subarray(0, 1024)).replace(/^\uFEFF/, '').trimStart()
  const gecerli = /\.pdf$/i.test(ad) ? imza([0x25, 0x50, 0x44, 0x46, 0x2d]) || metin.startsWith('%PDF-')
    : /\.xlsx$/i.test(ad) ? imza([0x50, 0x4b, 0x03, 0x04]) || imza([0x50, 0x4b, 0x05, 0x06])
      : /\.xls$/i.test(ad) ? imza([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]) || imza([0x50, 0x4b, 0x03, 0x04])
        : /\.xml$/i.test(ad) ? metin.startsWith('<?xml') || metin.startsWith('<')
          : bytes.byteLength > 0
  if (!gecerli) throw new Error('Belge içeriği geçersiz; dosya yerine hata sayfası alınmış olabilir.')
  const beklenenOz = String(beklenen.sha256 || '').toLowerCase()
  if (/^[a-f0-9]{64}$/.test(beklenenOz)) {
    const oz = await crypto.subtle.digest('SHA-256', bytes)
    const gercekOz = [...new Uint8Array(oz)].map(b => b.toString(16).padStart(2, '0')).join('')
    if (gercekOz !== beklenenOz) throw new Error('Belge bütünlüğü doğrulanamadı; kaynak dosya değişmiş veya indirme bozulmuş olabilir.')
  }
  return true
}
