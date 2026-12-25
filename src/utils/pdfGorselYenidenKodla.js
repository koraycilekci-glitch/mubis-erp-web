// SGK/GİB PDF'lerinde Türkçe karakterler bazı PDF görüntüleyicilerde
// (WhatsApp dahili viewer'ı gibi) bozuk çıkabiliyor. pdf.js ile sayfayı
// canvas'a çizip görsel tabanlı yeni PDF oluştururuz; metin katmanı yerine
// gerçek piksel görüntüsü gönderildiği için font eşleme sorunu kalmaz.
const pdfjsCache = { lib: null, worker: null }

async function pdfjsYukle() {
  if (!pdfjsCache.lib) {
    const [lib, worker] = await Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
    ])
    pdfjsCache.lib = lib
    pdfjsCache.worker = worker
  }
  return pdfjsCache.lib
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
  throw new Error('PDF okunamadi')
}

/**
 * PDF'in her sayfasını yüksek çözünürlüklü canvas'a çizip yeni bir PDF File döner.
 * @param {Blob|File|ArrayBuffer} kaynak
 * @param {string} ad
 * @returns {Promise<File>} gorsel tabanli PDF
 */
export async function pdfiGorseleCevir(kaynak, ad = 'belge.pdf') {
  const pdfjs = await pdfjsYukle()
  if (pdfjsCache.worker?.default) pdfjs.GlobalWorkerOptions.workerSrc = pdfjsCache.worker.default
  const data = new Uint8Array(await dosyadanArrayBuffer(kaynak))
  const doc = await pdfjs.getDocument({ data, useSystemFonts: true }).promise
  const { jsPDF } = await import('jspdf')
  const olcek = 2
  // 2.8.475: Sayfa yonu/boyutu kaynakla ayni olmali. Once A4 portre sabit
  // uretiliyordu; yatay SGK/bordro PDF'leri (841x595 pt) portre sayfaya
  // cizilince sag kenar kesiliyordu ("bordro sayfaya sigmamis").
  let pdf = null
  const ilk = await doc.getPage(1)
  const ilkVp = ilk.getViewport({ scale: 1 })
  const yon = ilkVp.width >= ilkVp.height ? 'landscape' : 'portrait'
  pdf = new jsPDF({ unit: 'pt', format: 'a4', orientation: yon, compress: true })
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const vp = page.getViewport({ scale: olcek })
    const canvas = document.createElement('canvas')
    canvas.width = Math.floor(vp.width)
    canvas.height = Math.floor(vp.height)
    const ctx = canvas.getContext('2d', { alpha: false })
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext: ctx, viewport: vp }).promise
    const kaynakG = vp.width / olcek
    const kaynakY = vp.height / olcek
    if (i > 1) pdf.addPage('a4', kaynakG >= kaynakY ? 'landscape' : 'portrait')
    const sayfaG = pdf.internal.pageSize.getWidth()
    const sayfaY = pdf.internal.pageSize.getHeight()
    const oran = Math.min(1, sayfaG / kaynakG, sayfaY / kaynakY)
    const cizG = kaynakG * oran
    const cizY = kaynakY * oran
    const x = (sayfaG - cizG) / 2
    const y = (sayfaY - cizY) / 2
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', x, y, cizG, cizY)
  }
  return new File([pdf.output('blob')], ad, { type: 'application/pdf' })
}
