// Seri:B Sıra No:21 tecil ödeme planı — TAHMİNİ hesaplama.
//
// Resmî ödeme planını DVS, tecil dosyası oluştuktan sonra üretir. Buradaki
// hesap, taksit seçiminin müşteriye ne kadar yük getireceğini başvurudan önce
// göstermek içindir:
//   * Yıllık %18 tecil faizi (günlük basit faiz, 365 gün)
//   * Taksitler Şubat 2027'den itibaren her ayın SON günü
//   * Aylık EŞİT taksit tutarı (faiz + anapara)
//
// Faiz, ilk taksit döneminin başından (varsayılan 01.02.2027) itibaren her
// taksit vadesine kadar KALAN anapara üzerinden hesaplanır.

export const TECIL_FAIZ_ORANI = 0.18
export const ILK_TAKSIT_YILI = 2027
export const ILK_TAKSIT_AYI = 2 // Şubat

export function aySonuTarih(yil, ay) {
  // ay 1-12; Date(0) bir önceki ayın son gününü verir
  const gun = new Date(Date.UTC(yil, ay, 0)).getUTCDate()
  return `${yil}-${String(ay).padStart(2, '0')}-${String(gun).padStart(2, '0')}`
}

export function taksitVadeleri(adet, { yil = ILK_TAKSIT_YILI, ay = ILK_TAKSIT_AYI } = {}) {
  const liste = []
  let y = yil
  let m = ay
  for (let i = 0; i < Number(adet) || 0; i++) {
    liste.push(aySonuTarih(y, m))
    m += 1
    if (m > 12) { m = 1; y += 1 }
  }
  return liste
}

const gunFarki = (a, b) => Math.max(0, Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000))
const yuvarla = n => Math.round((Number(n) || 0) * 100) / 100
const para = n => (Number(n) || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const tarihYaz = iso => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''))
  return m ? `${m[3]}.${m[2]}.${m[1]}` : String(iso || '')
}

// Eşit taksit tutarını (bisection) bulur; tablo satırlarını üretir.
export function odemePlani({ anapara, taksit, faizOrani = TECIL_FAIZ_ORANI, baslangic = aySonuTarih(ILK_TAKSIT_YILI, ILK_TAKSIT_AYI - 1) } = {}) {
  const P = yuvarla(anapara)
  const n = Math.max(0, Math.round(Number(taksit) || 0))
  if (!(P > 0) || !n) return null

  // baslangic: faizin işlemeye başladığı gün. Şubat taksitleri için 31.01.2027
  // (ilk taksit vadesine 28 gün kalır).
  const bas = baslangic || '2027-01-31'
  const vadeler = taksitVadeleri(n)
  const gunluk = faizOrani / 365

  // Verilen eşit taksit A için son kalan anapara (<=0 ise A yeterli).
  // Faiz her dönem için yalnızca O DÖNEMİN günü kadar işler (önceki dönem
  // faizi taksitle ödenmiş olur).
  const donemGunleri = () => {
    let onceki = bas
    return vadeler.map(vade => {
      const gun = gunFarki(onceki, vade)
      onceki = vade
      return gun
    })
  }
  const gunler = donemGunleri()

  const sonKalan = (A) => {
    let kalan = P
    for (let i = 0; i < vadeler.length; i++) {
      const faiz = kalan * gunluk * gunler[i]
      const ana = A - faiz
      if (ana <= 0) return -kalan
      kalan -= ana
    }
    return kalan
  }

  let lo = P / n
  let hi = P + P * faizOrani * (n / 12 + 1)
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2
    if (sonKalan(mid) > 0) lo = mid
    else hi = mid
  }
  const esitTaksit = yuvarla(hi)

  const satirlar = []
  let kalan = P
  let sonIndex = vadeler.length - 1
  for (let i = 0; i < vadeler.length; i++) {
    const vade = vadeler[i]
    const faiz = yuvarla(kalan * gunluk * gunler[i])
    let ana = yuvarla(esitTaksit - faiz)
    let tutar = esitTaksit
    if (i === sonIndex) {
      // Son taksit: yuvarlama farkını kapat.
      ana = yuvarla(kalan)
      tutar = yuvarla(ana + faiz)
      if (ana > kalan) { ana = yuvarla(kalan); tutar = yuvarla(ana + faiz) }
    }
    if (ana > kalan) ana = yuvarla(kalan)
    kalan = yuvarla(kalan - ana)
    satirlar.push({
      no: i + 1,
      vade,
      vadeYazi: tarihYaz(vade),
      tutar: yuvarla(tutar),
      faiz,
      anapara: ana,
      kalan: Math.max(0, kalan),
    })
  }

  const toplamTutar = yuvarla(satirlar.reduce((t, s) => t + s.tutar, 0))
  const toplamFaiz = yuvarla(satirlar.reduce((t, s) => t + s.faiz, 0))
  return {
    anapara: P,
    taksit: n,
    faizOrani,
    baslangic: bas,
    esitTaksit,
    satirlar,
    toplamTutar,
    toplamFaiz,
    toplamAnapara: yuvarla(satirlar.reduce((t, s) => t + s.anapara, 0)),
  }
}

// KDV / diğer / plaka borçlarını ayrı ayrı planlayıp birleşik özet döndürür.
export function tumOdemePlani({ kdvBorc = 0, kdvTaksit = 0, digerBorc = 0, digerTaksit = 0, plakaBorc = 0, plakaTaksit = 0 } = {}) {
  const kalemler = []
  if (Number(kdvBorc) > 0 && Number(kdvTaksit) > 0) {
    kalemler.push({ anahtar: 'kdv', etiket: 'KDV / BSMV', ...odemePlani({ anapara: kdvBorc, taksit: kdvTaksit }) })
  }
  if (Number(digerBorc) > 0 && Number(digerTaksit) > 0) {
    kalemler.push({ anahtar: 'diger', etiket: 'Diğer Vergiler', ...odemePlani({ anapara: digerBorc, taksit: digerTaksit }) })
  }
  if (Number(plakaBorc) > 0 && Number(plakaTaksit) > 0) {
    kalemler.push({ anahtar: 'plaka', etiket: 'Plakaya Ait Borç', ...odemePlani({ anapara: plakaBorc, taksit: plakaTaksit }) })
  }
  const gecerli = kalemler.filter(k => k && k.satirlar)
  if (!gecerli.length) return null

  // Taksit sayısı en uzun olan plana göre birleşik aylık tablo.
  const uzunluk = Math.max(...gecerli.map(k => k.satirlar.length))
  const aylik = []
  for (let i = 0; i < uzunluk; i++) {
    let tutar = 0
    let faiz = 0
    let anaparaToplam = 0
    let vade = ''
    for (const k of gecerli) {
      const s = k.satirlar[i]
      if (!s) continue
      vade = vade || s.vade
      tutar += s.tutar
      faiz += s.faiz
      anaparaToplam += s.anapara
    }
    aylik.push({
      no: i + 1,
      vade,
      vadeYazi: tarihYaz(vade),
      tutar: yuvarla(tutar),
      faiz: yuvarla(faiz),
      anapara: yuvarla(anaparaToplam),
    })
  }

  return {
    kalemler: gecerli,
    aylik,
    anapara: yuvarla(gecerli.reduce((t, k) => t + k.anapara, 0)),
    toplamFaiz: yuvarla(gecerli.reduce((t, k) => t + k.toplamFaiz, 0)),
    toplamTutar: yuvarla(gecerli.reduce((t, k) => t + k.toplamTutar, 0)),
    enUzunTaksit: uzunluk,
  }
}

export { para as tutarYaz, tarihYaz }

// ---- PDF döküm (canvas tabanlı; Türkçe karakterler doğru basılır) ----------
export function odemePlaniPdf({ plan, musteri, vkn, vergiDairesi, dosyaAdi = 'Tecil_Odeme_Plani.pdf' } = {}) {
  if (!plan || !plan.kalemler?.length) return null
  // Dinamik import: PDF yalnızca istendiğinde yüklenir.
  return import('./unicodePdf').then(({ createUnicodePdf }) => {
    const pdf = createUnicodePdf()
    const solKenar = 14
    const sagKenar = 196
    const satirYuksekligi = 5.4

    const baslikCiz = (devam = false) => {
      pdf.setFontSize(15)
      pdf.setFont('arial', 'bold')
      pdf.setTextColor(15, 23, 42)
      pdf.text(devam ? 'Tecil Ödeme Planı (devam)' : 'Tecil Ödeme Planı (Tahmini)', 105, 16, { align: 'center' })
      pdf.setFontSize(9)
      pdf.setFont('arial', 'normal')
      pdf.setTextColor(71, 85, 105)
      pdf.text('Seri:B Sıra No:21 Tahsilat Genel Tebliği kapsamında', 105, 22, { align: 'center' })

      pdf.setTextColor(15, 23, 42)
      pdf.setFontSize(9)
      pdf.text(`Mükellef: ${musteri || '-'}`, solKenar, 30)
      pdf.text(`VKN/TCKN: ${vkn || '-'}`, solKenar, 35)
      pdf.text(`Vergi Dairesi: ${vergiDairesi || '-'}`, solKenar, 40)
      pdf.text(`Faiz: yıllık %${Math.round((plan.kalemler[0].faizOrani || 0.18) * 100)} (basit, günlük) · İlk taksit: Şubat 2027`, sagKenar, 30, { align: 'right' })
      pdf.text(`Toplam anapara: ${para(plan.anapara)} TL`, sagKenar, 35, { align: 'right' })
      pdf.text(`Toplam faiz: ${para(plan.toplamFaiz)} TL · Genel toplam: ${para(plan.toplamTutar)} TL`, sagKenar, 40, { align: 'right' })
    }

    const tabloBasligi = (y) => {
      pdf.setFontSize(8.5)
      pdf.setFont('arial', 'bold')
      pdf.setTextColor(255, 255, 255)
      pdf.setFillColor(37, 99, 235)
      pdf.rect(solKenar, y, sagKenar - solKenar, 7, 'F')
      const kolon = [
        ['Taksit', 18], ['Vade', 40], ['Taksit Tutarı', 82],
        ['Faiz', 112], ['Anapara', 142], ['Kalan Anapara', 180],
      ]
      for (const [metin, x] of kolon) {
        pdf.text(metin, x, y + 4.7, { align: x === 18 ? 'left' : 'right' })
      }
      pdf.setTextColor(15, 23, 42)
      pdf.setFont('arial', 'normal')
      pdf.setFontSize(8.5)
      return y + 7
    }

    const kalemBasligi = (kalem, y) => {
      if (y > 255) { pdf.addPage(); baslikCiz(true); y = tabloBasligi(55) }
      pdf.setFont('arial', 'bold')
      pdf.setFontSize(10)
      pdf.setTextColor(15, 23, 42)
      pdf.text(`${kalem.etiket} · ${kalem.taksit} taksit · Anapara ${para(kalem.anapara)} TL`, solKenar, y)
      pdf.setFont('arial', 'normal')
      return tabloBasligi(y + 3)
    }

    const satirCiz = (s, y, zebra) => {
      if (y > 272) {
        pdf.addPage(); baslikCiz(true); y = tabloBasligi(55)
      }
      if (zebra) {
        pdf.setFillColor(241, 245, 249)
        pdf.rect(solKenar, y, sagKenar - solKenar, satirYuksekligi, 'F')
      }
      pdf.setFontSize(8.2)
      pdf.setTextColor(30, 41, 59)
      pdf.text(String(s.no), 18, y + 4)
      pdf.text(s.vadeYazi, 40, y + 4, { align: 'right' })
      pdf.text(para(s.tutar), 82, y + 4, { align: 'right' })
      pdf.text(para(s.faiz), 112, y + 4, { align: 'right' })
      pdf.text(para(s.anapara), 142, y + 4, { align: 'right' })
      pdf.text('kalan' in s ? para(s.kalan) : '-', 180, y + 4, { align: 'right' })
      return y + satirYuksekligi
    }

    baslikCiz()
    let y = 50
    for (const kalem of plan.kalemler) {
      y = kalemBasligi(kalem, y + 4)
      kalem.satirlar.forEach((s, i) => { y = satirCiz(s, y, i % 2 === 1) })
      // Kalem toplamı
      pdf.setFont('arial', 'bold')
      pdf.setFontSize(8.4)
      pdf.text(`Toplam: ${para(kalem.toplamTutar)} TL (faiz ${para(kalem.toplamFaiz)} TL)`, sagKenar, y + 4, { align: 'right' })
      pdf.setFont('arial', 'normal')
      y += 10
    }

    // Birleşik aylık özet
    if (plan.kalemler.length > 1 && plan.aylik?.length) {
      if (y > 235) { pdf.addPage(); baslikCiz(true); y = tabloBasligi(55) }
      pdf.setFont('arial', 'bold')
      pdf.setFontSize(10)
      pdf.text(`Aylık Birleşik Ödeme Özeti (${plan.aylik.length} ay)`, solKenar, y + 4)
      pdf.setFont('arial', 'normal')
      y = tabloBasligi(y + 8)
      plan.aylik.forEach((s, i) => { y = satirCiz(s, y, i % 2 === 1) })
    }

    // Dipnot
    if (y > 262) { pdf.addPage(); baslikCiz(true); y = 55 }
    pdf.setFontSize(7.5)
    pdf.setTextColor(100, 116, 139)
    pdf.text('Bu döküm TAHMİNİDİR. Kesin ödeme planını DVS, tecil dosyanız oluştuktan sonra üretir.', solKenar, y + 6)
    pdf.text('Faiz hesabı: kalan anapara üzerinden günlük basit faiz; taksitler ayın son günü ödenir.', solKenar, y + 11)
    pdf.text(`Oluşturma: ${new Date().toLocaleString('tr-TR')}`, sagKenar, y + 11, { align: 'right' })

    return { pdf, dosyaAdi }
  })
}

