// Fatura sorgulama ve yükleme güvenilirliği yardımcıları
// Luca Masaüstü Otomasyon'dan ilham alınarak MUBiS için uyarlandı.

// --- 1. Sorgu Kapsamı Doğrulama ---
// "Belgeler sorgulandı (DD/MM/YYYY - DD/MM/YYYY)" mesajlarını parse eder,
// eksik günleri tespit eder. Tüm günler kapsanmışsa complete=true döner.
export function sorguKapsamiDogrula(mesaj, donem) {
  const day = (value) => {
    const m = /^(\d{1,2})[.\/](\d{1,2})[.\/](\d{4})$/.exec(value || '')
    if (!m) return NaN
    const n = Date.UTC(+m[3], +m[2] - 1, +m[1])
    const d = new Date(n)
    return d.getUTCFullYear() === +m[3] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[1] ? n : NaN
  }
  const start = day(donem.start)
  const end = day(donem.end)
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) {
    return { complete: false, observed: 0, missing: [{ start: donem.start, end: donem.end }], hata: 'Geçersiz sorgu kapsamı.' }
  }
  const ranges = []
  const clean = String(mesaj || '').toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const pattern = /belgeler\s+sorgulandi\s*\.?\s*\(\s*(\d{1,2}[.\/]\d{1,2}[.\/]\d{4})(?:\s*[-–—]\s*(\d{1,2}[.\/]\d{1,2}[.\/]\d{4}))?\s*\)/g
  for (const match of clean.matchAll(pattern)) {
    const a = day(match[1])
    const b = day(match[2] || match[1])
    if (Number.isFinite(a) && Number.isFinite(b) && a <= b && a <= end && b >= start) {
      ranges.push([Math.max(a, start), Math.min(b, end)])
    }
  }
  const format = (n) => { const d = new Date(n); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}` }
  let cursor = start
  const missing = []
  for (const [a, b] of ranges.sort((x, y) => x[0] - y[0])) {
    if (a > cursor) missing.push({ start: format(cursor), end: format(a - 86400000) })
    cursor = Math.max(cursor, b + 86400000)
  }
  if (cursor <= end) missing.push({ start: format(cursor), end: format(end) })
  return { complete: missing.length === 0, observed: ranges.length, missing }
}

// --- 2. Arşiv Kurtarma (split batch on failure) ---
export async function arsivKurtar(kayitlar, indirFn, { initialError = null } = {}) {
  const parcalar = []
  const hataliFaturalar = []
  let sira = 0

  async function ziyaret(batch, bilinenHata = null) {
    try {
      if (bilinenHata) throw bilinenHata
      const sonuc = await indirFn(batch, ++sira)
      parcalar.push(sonuc)
    } catch (hata) {
      const mesaj = String(hata?.message || hata || '')
      const kurtarilabilir = /Veri al|beklenmeyen hata|null belge|servis hatası|timeout/i.test(mesaj)
      if (!kurtarilabilir) throw hata
      if (batch.length === 1) {
        const satir = batch[0]
        hataliFaturalar.push({ faturaNo: satir.faturaNo || satir.ad || 'Bilinmeyen', ettn: satir.ettn || '', neden: mesaj })
        return
      }
      const orta = Math.ceil(batch.length / 2)
      await ziyaret(batch.slice(0, orta))
      await ziyaret(batch.slice(orta))
    }
  }

  if (kayitlar.length) await ziyaret(kayitlar, initialError)
  return { parcalar, hataliFaturalar }
}

// --- 3. Fatura Yeniden Kullanımı (Reuse with hash verification) ---
export function yenidenKullanmaAnahtari(fatura) {
  if (fatura?.ettn) return `uuid:${String(fatura.ettn).toLowerCase().trim()}`
  if (fatura?.karsi_vkn && fatura?.fatura_no && fatura?.tarih) {
    return JSON.stringify([fatura.karsi_vkn, fatura.fatura_no, fatura.tarih])
  }
  return null
}

export function yenidenKullanilabilirFaturalar(onceki, klasor, satisMi) {
  const sonuc = new Map()
  if (!onceki) return sonuc
  const listelenen = onceki.queryRecords || []
  const kaydedilen = onceki.records || []
  const dosyalar = (onceki.files || []).filter(f => f.path && f.sha256)

  const grupla = (items, anahtarFn) => {
    const map = new Map()
    for (const item of items) {
      const k = anahtarFn(item)
      if (!k) continue
      if (!map.has(k)) map.set(k, [])
      map.get(k).push(item)
    }
    return map
  }

  const dosyaAdi = (fatura) => {
    const unvan = satisMi ? (fatura.buyer || 'Alıcı unvanı okunamadı') : (fatura.issuer || 'Satıcı unvanı okunamadı')
    return `${fatura.fatura_no} - ${unvan}`.replace(/[<>:"/\\|?*]/g, '_') + '.pdf'
  }

  const listelenenAnahtarlar = grupla(listelenen, yenidenKullanmaAnahtari)
  const kaydedilenAnahtarlar = grupla(kaydedilen, yenidenKullanmaAnahtari)
  const dosyaYollari = grupla(dosyalar, f => f.path)

  for (const satir of listelenen) {
    const anahtar = yenidenKullanmaAnahtari(satir)
    if (!anahtar) continue
    if ((listelenenAnahtarlar.get(anahtar) || []).length !== 1) continue
    const eslesen = (kaydedilenAnahtarlar.get(anahtar) || [])
    if (eslesen.length !== 1) continue
    const kayit = eslesen[0]
    if (kayit.downloadError || kayit.matrah == null || kayit.kdv == null) continue

    const ad = dosyaAdi(kayit)
    const dosyaYolu = dosyalar.find(f => f.path && f.path.endsWith(ad))?.path
    if (!dosyaYolu) continue

    // Listede ve kaydedilende aynı metadata olmalı
    const listeImza = JSON.stringify([satir.fatura_no, satir.tarih, satir.issuer, satir.matrah, satir.kdv])
    const kayitImza = JSON.stringify([kayit.fatura_no, kayit.tarih, kayit.issuer, kayit.matrah, kayit.kdv])
    if (listeImza !== kayitImza) continue

    sonuc.set(anahtar, { kayit, dosyaYolu, imza: listeImza })
  }
  return sonuc
}

// --- 4. Sorgu Kapsamı Mesajı Parse ---
export function sorguKapsamiMesajiParse(mesaj) {
  const temiz = String(mesaj || '').toLocaleLowerCase('tr-TR')
  const match = temiz.match(/belgeler\s+sorgulandi\s*\.?\s*\(\s*(\d{1,2}[.\/]\d{1,2}[.\/]\d{4})(?:\s*[-–]\s*(\d{1,2}[.\/]\d{1,2}[.\/]\d{4}))?\s*\)/)
  if (!match) return null
  return {
    baslangic: match[1],
    bitis: match[2] || match[1]
  }
}
