// Bordro Excel dosyalarını WhatsApp ile gönderilebilir PDF'e çevirir.
// Türkçe karakterler DejaVuSans fontu ile gömülür. Bordro (çok sütunlu
// bordro sayfaları) özel düzende, diğer Excel'ler genel tablo düzeninde
// üretilir.
import * as XLSX from 'xlsx'

let _fontPromise
async function trFontBase64() {
  if (!_fontPromise) {
    _fontPromise = (async () => {
      const kaynaklar = ['/fonts/DejaVuSans.ttf', 'https://unpkg.com/dejavu-fonts-ttf@2.37.3/ttf/DejaVuSans.ttf']
      for (const url of kaynaklar) {
        try {
          const r = await fetch(url, { cache: 'force-cache' })
          if (!r.ok) continue
          const bytes = new Uint8Array(await r.arrayBuffer())
          if (bytes.length < 50000) continue
          let s = ''
          for (let i = 0; i < bytes.length; i += 0x8000) {
            s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
          }
          return btoa(s)
        } catch { /* diger kaynak */ }
      }
      return null
    })()
  }
  return _fontPromise
}

function dosyadanArrayBuffer(dosya) {
  if (dosya instanceof ArrayBuffer) return dosya
  if (dosya?.arrayBuffer) return dosya.arrayBuffer()
  if (typeof FileReader !== 'undefined') {
    return new Promise((coz, red) => {
      const r = new FileReader()
      r.onload = () => coz(r.result)
      r.onerror = red
      r.readAsArrayBuffer(dosya)
    })
  }
  throw new Error('Excel okunamadi')
}

const bosMu = (v) => v == null || String(v).trim() === '' || String(v).trim() === '-'

// 33,030.00 -> 33.030,00  /  4624.2 -> 4.624,20
function trSayi(v) {
  if (bosMu(v)) return ''
  const s = String(v).trim()
  if (!/^-?[\d.,\s]+$/.test(s)) return s
  const sayi = Number(s.replace(/\./g, '').replace(',', '.'))
  if (!Number.isFinite(sayi)) return s
  return sayi.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function hucreDeger(v) {
  if (bosMu(v)) return ''
  if (typeof v === 'number') {
    return Number.isInteger(v) ? v.toLocaleString('tr-TR') : trSayi(v)
  }
  return trSayi(v)
}

function satirlariAl(sheet) {
  return XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', blankrows: true, raw: false })
    .map(r => Array.isArray(r) ? r : [])
}

function fontKur(doc, base64) {
  if (!base64) return 'helvetica'
  try {
    doc.addFileToVFS('DejaVuSans.ttf', base64)
    doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal')
    return 'DejaVuSans'
  } catch { return 'helvetica' }
}

function ortakStillar(font) {
  return {
    font, fontStyle: 'normal', fontSize: 7.4,
    cellPadding: 1.4, overflow: 'linebreak', valign: 'middle',
    lineColor: [190, 190, 190], lineWidth: 0.12
  }
}

// --------------------------- BORDRO DÜZENİ ---------------------------
const BORDRO_BASLIKLARI = ['ADI SOYADI', 'GİRİŞ TARİHİ', 'TOPLAM KAZANÇ', 'SSK PRİMİ', 'NET İSTİHKAK']
const BORDRO_SUTUN_GENISLIKLERI = [42, 20, 18, 26, 30, 13, 21, 18, 21, 21, 19, 18, 19, 18, 17, 18, 16, 18, 22, 23]

function bordroMu(satirlar) {
  const birlesik = satirlar.slice(0, 20).flat().map(v => String(v || '').toLocaleUpperCase('tr')).join(' ')
  return BORDRO_BASLIKLARI.every(b => birlesik.includes(b))
}

function bordroCiz(doc, autoTable, satirlar, font, dosyaAdi) {
  const genislik = doc.internal.pageSize.getWidth() - 16
  const headerIndex = satirlar.findIndex(r => r.some(v => String(v || '').trim().toUpperCase() === 'ADI SOYADI'))
  const header = (satirlar[headerIndex] || []).map(v => String(v || '').trim())
  header[6] = 'GÜN'
  header.splice(7, 1) // 7. sutun birim ("Gün") — 6. sutunla birlestirildi
  const basliklar = header.slice(0, 20).map(h => h || '-')

  const topluSatirIndex = satirlar.findIndex((r, i) => i > headerIndex && String(r[0] || '').trim() === '' && String(r[5] || '').trim() !== '' && /^\d+$/.test(String(r[5] || '').trim()))
  const personelSatirlari = []
  for (let i = headerIndex + 1; i < satirlar.length; i++) {
    const r = satirlar[i]
    if (i === topluSatirIndex) continue
    const ad = String(r[0] || '').trim()
    if (!ad || / normal gün/i.test(ad) || /listelenen/i.test(ad)) continue
    const detay = satirlar[i + 1]
    const detayMetni = detay && /normal gün/i.test(String(detay[0] || ''))
      ? String(detay[0]).replace(/^\s*/, '') + ' ' + String(detay[1] || '') + ' / ' + trSayi(detay[2])
      : ''
    personelSatirlari.push([
      detayMetni ? `${ad}\n${detayMetni}` : ad,
      ...r.slice(1, 20).map(hucreDeger)
    ])
  }
  const toplu = topluSatirIndex >= 0
    ? ['TOPLAM', ...satirlar[topluSatirIndex].slice(1, 20).map(hucreDeger)]
    : null
  const listed = satirlar.find(r => /listelenen/i.test(String(r[0] || '')))

  // Ust bilgi (Excel'in 3-8. satirlari)
  const ust = satirlar.slice(0, headerIndex).filter(r => r.some(v => !bosMu(v)))
  const titleRow = ust.find(r => r.some(v => /bordro/i.test(String(v || ''))))
  const title = titleRow ? String(titleRow.find(v => /bordro/i.test(String(v || ''))) || 'ÜCRET BORDRSU').trim() : 'ÜCRET BORDROSU'
  const sol = [], sag = []
  for (const r of ust) {
    const metinler = r.map(v => String(v || '').trim()).filter(Boolean)
    if (!metinler.length) continue
    const birlesik = metinler.join(' ')
    if (/^\s*(İşyeri|İşyeri S|SSK Şube|Vergi D|MERSİS|Ticaret Sicil)/i.test(birlesik)) sol.push(birlesik)
    else if (/^\s*(Adres|Merkez Adresi|Web Adresi|Beşiktaş)/i.test(birlesik)) sag.push(birlesik)
  }

  doc.setFont(font, 'normal')
  doc.setFontSize(12)
  doc.text(title, genislik / 2 + 8, 11, { align: 'center' })
  doc.setDrawColor(60, 60, 60)
  doc.line(8, 13.5, 8 + genislik, 13.5)
  doc.setFontSize(6.4)
  const startY = 16.5
  sol.forEach((s, i) => doc.text(s, 10, startY + i * 3.4))
  sag.forEach((s, i) => doc.text(s, 8 + genislik - 4, startY + i * 3.4, { align: 'right' }))

  const oran = (genislik - 0) / BORDRO_SUTUN_GENISLIKLERI.reduce((a, b) => a + b, 0)
  const columns = basliklar.map((_, i) => ({
    header: basliklar[i],
    dataKey: String(i)
  }))
  const body = personelSatirlari.map(r => Object.fromEntries(r.slice(0, 20).map((v, i) => [String(i), v])))
  if (toplu) body.push(Object.fromEntries(toplu.slice(0, 20).map((v, i) => [String(i), v])))

  const head = [Object.fromEntries(basliklar.map((h, i) => [String(i), h]))]
  const topluIdx = body.length - 1
  autoTable(doc, {
    columns,
    head,
    body,
    startY: startY + Math.max(sol.length, sag.length) * 3.4 + 3,
    theme: 'grid',
    styles: { ...ortakStillar(font), fontSize: 5.1, cellPadding: 0.9 },
    headStyles: { ...ortakStillar(font), fontSize: 4.9, cellPadding: 0.8, fillColor: [225, 228, 232], textColor: [25, 25, 25], halign: 'center', valign: 'middle' },
    alternateRowStyles: { fillColor: [249, 249, 249] },
    columnStyles: Object.fromEntries(BORDRO_SUTUN_GENISLIKLERI.map((w, i) => [String(i), { cellWidth: w * oran, halign: i === 0 ? 'left' : 'right' }])),
    margin: { left: 8, right: 8, top: 8, bottom: 14 },
    didParseCell: (data) => {
      if (data.section === 'body' && data.row.index === topluIdx && toplu) {
        data.cell.styles.fillColor = [45, 55, 72]
        data.cell.styles.textColor = [255, 255, 255]
      }
    },
    didDrawPage: () => {
      doc.setFont(font, 'normal')
      doc.setFontSize(7)
      if (listed) doc.text(String(listed[0]), 10, doc.internal.pageSize.height - 6)
      doc.text(`${dosyaAdi} • ${new Date().toLocaleDateString('tr-TR')}`, doc.internal.pageSize.width - 10, doc.internal.pageSize.height - 6, { align: 'right' })
    }
  })
}

// --------------------------- GENEL DÜZEN ---------------------------
function genelCiz(doc, autoTable, satirlar, font) {
  const dolu = satirlar.filter(r => r.some(v => !bosMu(v)))
  if (!dolu.length) {
    doc.setFont(font, 'normal')
    doc.setFontSize(12)
    doc.text('Bos Excel dosyasi', 14, 20)
    return
  }
  const genis = dolu.reduce((m, r) => Math.max(m, r.length), 0)
  const tablo = dolu.map(r => Array.from({ length: genis }, (_, i) => hucreDeger(r[i])))
  doc.setFont(font, 'normal')
  doc.setFontSize(7)
  autoTable(doc, {
    head: [tablo[0]],
    body: tablo.slice(1),
    startY: 18,
    theme: 'grid',
    styles: ortakStillar(font),
    headStyles: { ...ortakStillar(font), fontSize: 7, fillColor: [225, 228, 232], textColor: [25, 25, 25], halign: 'center' },
    alternateRowStyles: { fillColor: [249, 249, 249] },
    margin: { left: 10, right: 10, top: 12, bottom: 12 }
  })
}

/**
 * Excel (xls/xlsx) dosyasını Türkçe karakterleri koruyarak PDF File yapar.
 */
export async function excelPdfCevir(kaynak, ad = 'Bordro.pdf') {
  const wb = XLSX.read(await dosyadanArrayBuffer(kaynak), { type: 'array', cellDates: true })
  const { jsPDF } = await import('jspdf')
  const autoTableMod = await import('jspdf-autotable')
  const autoTable = autoTableMod.default || autoTableMod.autoTable || autoTableMod
  const base64 = await trFontBase64()

  let ilk = true
  for (const sheetName of wb.SheetNames) {
    const satirlar = satirlariAl(wb.Sheets[sheetName])
    if (!satirlar.some(r => r.some(v => !bosMu(v)))) continue
    if (!ilk) continue // bos yardimci sayfalar PDF'e girmez
    ilk = false
    const bordro = bordroMu(satirlar)
    // 2.8.455: Bordro da A4 yatay düzende üretilir (A3/A2 fazla büyük).
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape', compress: true })
    const font = fontKur(doc, base64)
    if (bordro) bordroCiz(doc, autoTable, satirlar, font, ad)
    else genelCiz(doc, autoTable, satirlar, font)
    return new File([doc.output('blob')], ad.replace(/\.xlsx?$/i, '') + '.pdf', { type: 'application/pdf' })
  }
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape', compress: true })
  const font = fontKur(doc, base64)
  doc.setFont(font, 'normal')
  doc.text('Bos Excel dosyasi', 14, 20)
  return new File([doc.output('blob')], ad.replace(/\.xlsx?$/i, '') + '.pdf', { type: 'application/pdf' })
}
