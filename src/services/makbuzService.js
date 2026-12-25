// Dijital Dönüşüm Katkı Payı (Defter Tasdik) MAKBUZU
// ------------------------------------------------------------------
// Defter tasdik ödemeleri e-SMM faturasına DAHİL EDİLMEZ; bunun yerine
// tahsilat makbuzu düzenlenir. Makbuz A4 PDF olarak üretilir, Supabase
// Storage'a yüklenir ve e-posta ile ek olarak gönderilir.
//
// Neden canvas tabanlı unicodePdf: jsPDF'in standart fontları Türkçe
// karakterleri (ş/ğ/İ/ı) bozuyor. canvas ile çizip PDF'e görüntü olarak
// basmak Türkçe metni birebir korur.
import { supabase } from '../lib/supabase'
import { getAppSetting, setAppSetting } from './settingsService'
import { getMyOfficeId } from './officeService'
import { createUnicodePdf, resimYukle } from '../utils/unicodePdf'
import { ODEME_IMZA, bugunEtiketi, fmtTL } from '../utils/odemeBildirimMetni'

export const MAKBUZ_BUCKET = 'client-documents'
export const LOGO_URL = '/ismmmo-logo.png'

// ---- Tutarı Türkçe yazıyla -----------------------------------------------
const BIRLER = ['', 'Bir', 'İki', 'Üç', 'Dört', 'Beş', 'Altı', 'Yedi', 'Sekiz', 'Dokuz']
const ONLAR = ['', 'On', 'Yirmi', 'Otuz', 'Kırk', 'Elli', 'Altmış', 'Yetmiş', 'Seksen', 'Doksan']
const BASAMAK = ['', 'Bin', 'Milyon', 'Milyar']

const ucluOku = (n) => {
  const yuz = Math.floor(n / 100)
  const on = Math.floor((n % 100) / 10)
  const bir = n % 10
  const parcalar = []
  if (yuz) parcalar.push(yuz === 1 ? 'Yüz' : `${BIRLER[yuz]} Yüz`)
  if (on) parcalar.push(ONLAR[on])
  if (bir) parcalar.push(BIRLER[bir])
  return parcalar.join(' ')
}

function sayiOku(sayi) {
  const n = Math.floor(Math.abs(Number(sayi) || 0))
  if (n === 0) return 'Sıfır'
  const gruplar = []
  let kalan = n
  let basamak = 0
  while (kalan > 0) {
    const grup = kalan % 1000
    if (grup) {
      // "Bir Bin" yerine "Bin"
      let okunus = ucluOku(grup)
      if (basamak === 1 && grup === 1) okunus = ''
      gruplar.unshift([okunus, BASAMAK[basamak]].filter(Boolean).join(' '))
    }
    kalan = Math.floor(kalan / 1000)
    basamak += 1
  }
  return gruplar.join(' ')
}

/** 1750.5 -> "Bin Yedi Yüz Elli TL, Elli Kuruş" */
export function tutarYaziyla(tutar) {
  const deger = Math.round((Number(tutar) || 0) * 100) / 100
  const lira = Math.floor(deger)
  const kurus = Math.round((deger - lira) * 100)
  const ana = `${sayiOku(lira)} TL`
  return kurus > 0 ? `${ana}, ${sayiOku(kurus)} Kuruş` : ana
}

// ---- Makbuz numarası ------------------------------------------------------
// Yıl bazlı sıralı sayaç app_settings'te tutulur (DDL gerekmez).
export async function makbuzNumarasiUret(yil) {
  const y = Number(yil) || new Date().getFullYear()
  const anahtar = `makbuz_sayac_${y}`
  let son = 0
  try {
    const ham = await getAppSetting(anahtar)
    son = Number(String(ham ?? '0').replace(/\D/g, '')) || 0
  } catch { /* sayaç yoksa 1'den başla */ }
  const yeni = son + 1
  try {
    await setAppSetting(anahtar, String(yeni))
  } catch (e) {
    console.warn('Makbuz sayacı kaydedilemedi:', e?.message || e)
  }
  return `DT-${y}-${String(yeni).padStart(4, '0')}`
}

export function odemeSekliEtiketi(tip) {
  if (tip === 'eft' || tip === 'havale') return 'Havale / EFT'
  if (tip === 'kredi_karti' || tip === 'kart') return 'Kredi Kartı'
  if (tip === 'nakit') return 'Nakit'
  return 'Nakit'
}

const dosyaAdiTemizle = (metin) => String(metin || '')
  .toLocaleUpperCase('tr')
  .replace(/[Ç]/g, 'C').replace(/[Ğ]/g, 'G').replace(/[İ]/g, 'I').replace(/[I]/g, 'I')
  .replace(/[Ö]/g, 'O').replace(/[Ş]/g, 'S').replace(/[Ü]/g, 'U')
  .replace(/[^A-Z0-9]+/g, '_')
  .replace(/^_+|_+$/g, '')
  .slice(0, 48)

// ---- PDF üretimi ----------------------------------------------------------
/**
 * Makbuz PDF'i üretir.
 * Dönüş: { blob, dataUrl, dosyaAdi }
 */
export async function makbuzPdfOlustur({
  musteri, yil, tutar, odemeSekli, tarih = new Date(), makbuzNo, kesen = null
}) {
  const logo = await resimYukle(LOGO_URL).catch(() => null)
  const pdf = createUnicodePdf()
  const SOL = 18
  const SAG = 192          // 210 - 18
  const orta = 105

  // --- Üst bant: firma künyesi + logo -------------------------------------
  const unvan = String(kesen?.unvan || ODEME_IMZA).trim() || ODEME_IMZA
  pdf.setTextColor(15, 23, 42)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(13)
  pdf.text(unvan, SOL, 20)

  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(7.6)
  pdf.setTextColor(100, 116, 139)
  const altSatirlar = [
    'Serbest Muhasebeci Mali Müşavir',
    kesen?.adres || 'Mecidiye Mah. Büyükkuyu Sok. No: 8/A Beşiktaş / İstanbul',
    [kesen?.telefon, kesen?.email].filter(Boolean).join('  ·  ')
  ].filter(Boolean)
  altSatirlar.forEach((satir, i) => {
    const bolunmus = pdf.splitTextToSize(satir, 108)
    pdf.text(bolunmus, SOL, 25 + i * 3.6)
  })

  if (logo) {
    // Logo dikey (100x137) — genişliği sabitleyip yüksekliği orandan hesapla.
    const genislik = 22
    const yukseklik = genislik * (logo.naturalHeight / logo.naturalWidth || 1.37)
    pdf.image(logo, SAG - genislik, 14, genislik, yukseklik)
  }

  pdf.setDrawColor(11, 61, 145)
  pdf.setLineWidth(0.8)
  pdf.cizgi(SOL, 50, SAG, 50)

  // --- Başlık -------------------------------------------------------------
  pdf.setTextColor(15, 23, 42)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(19)
  pdf.text('MAKBUZ', orta, 62, { align: 'center' })

  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(8.6)
  pdf.setTextColor(100, 116, 139)
  pdf.text('DİJİTAL DÖNÜŞÜM KATKI PAYI TAHSİLATI', orta, 68, { align: 'center' })

  // --- Makbuz no / tarih --------------------------------------------------
  pdf.setFontSize(9)
  pdf.setTextColor(71, 85, 105)
  pdf.text('Makbuz No', SOL, 80)
  pdf.setTextColor(15, 23, 42)
  pdf.setFont('helvetica', 'bold')
  pdf.text(String(makbuzNo || '-'), SOL + 24, 80)
  pdf.setFont('helvetica', 'normal')
  pdf.setTextColor(71, 85, 105)
  pdf.text('Tarih', SAG - 34, 80)
  pdf.setTextColor(15, 23, 42)
  pdf.setFont('helvetica', 'bold')
  pdf.text(bugunEtiketi(tarih), SAG - 12, 80, { align: 'right' })

  // --- Müşteri bilgileri --------------------------------------------------
  const adSoyad = musteri?.company || musteri?.name || musteri?.unvan || '-'
  const kimlik = musteri?.vkn || musteri?.tc || musteri?.tckn || ''
  const satirlar = [
    ['Adı Soyadı / Ünvan', adSoyad],
    ['VKN / TCKN', kimlik || '—'],
    ['İlgili Yıl', String(yil || '')],
    ['Ödeme Şekli', odemeSekli || 'Nakit']
  ]
  let y = 92
  pdf.setLineWidth(0.2)
  for (const [etiket, deger] of satirlar) {
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(8.8)
    pdf.setTextColor(100, 116, 139)
    pdf.text(etiket, SOL, y)
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(9.4)
    pdf.setTextColor(15, 23, 42)
    const sigan = pdf.splitTextToSize(String(deger), 100)
    pdf.text(sigan, SOL + 46, y)
    y += Math.max(1, sigan.length) * 5 + 4
  }

  // --- Gövde --------------------------------------------------------------
  const govdeY = y + 6
  pdf.setFillColor(248, 250, 252)
  pdf.setDrawColor(226, 232, 240)
  pdf.setLineWidth(0.3)
  pdf.rect(SOL, govdeY, SAG - SOL, 26, 'FD')
  pdf.setFillColor(11, 61, 145)
  pdf.rect(SOL, govdeY, 2.2, 26, 'F')

  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(10.5)
  pdf.setTextColor(15, 23, 42)
  const govdeMetni = `${yil} yılına ait ${fmtTL(tutar)} TL Dijital Dönüşüm Katkı Payı tahsil edilmiştir.`
  const govdeSatirlari = pdf.splitTextToSize(govdeMetni, SAG - SOL - 16)
  pdf.text(govdeSatirlari, SOL + 8, govdeY + 10)

  // --- Tutar kutusu -------------------------------------------------------
  const tutarY = govdeY + 34
  pdf.setFillColor(255, 255, 255)
  pdf.setDrawColor(226, 232, 240)
  pdf.rect(SOL, tutarY, SAG - SOL, 22, 'FD')
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(9.4)
  pdf.setTextColor(100, 116, 139)
  pdf.text('Tahsil Edilen Tutar', SOL + 6, tutarY + 7.5)
  pdf.setFontSize(8.4)
  pdf.setTextColor(60, 72, 90)
  const yaziSatirlari = pdf.splitTextToSize(tutarYaziyla(tutar), SAG - SOL - 70)
  pdf.text(yaziSatirlari, SOL + 6, tutarY + 13)

  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(16)
  pdf.setTextColor(11, 61, 145)
  pdf.text(`${fmtTL(tutar)} TL`, SAG - 6, tutarY + 13, { align: 'right' })

  // --- İmza ---------------------------------------------------------------
  const imzaY = tutarY + 56
  pdf.setDrawColor(148, 163, 184)
  pdf.setLineWidth(0.3)
  pdf.cizgi(SAG - 62, imzaY, SAG, imzaY)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(9.6)
  pdf.setTextColor(15, 23, 42)
  pdf.text(unvan, SAG - 31, imzaY + 5, { align: 'center' })
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(8.6)
  pdf.setTextColor(100, 116, 139)
  pdf.text(bugunEtiketi(tarih), SAG - 31, imzaY + 10.5, { align: 'center' })

  // --- Dipnot -------------------------------------------------------------
  pdf.setDrawColor(226, 232, 240)
  pdf.setLineWidth(0.3)
  pdf.cizgi(SOL, 268, SAG, 268)
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(6.8)
  pdf.setTextColor(120, 132, 150)
  pdf.text([
    'Bu makbuz, ilgili yıla ait dijital dönüşüm katkı payının tahsil edildiğini gösterir; e-SMM/e-Fatura yerine geçmez.',
    'Bilgi amaçlı düzenlenmiştir.'
  ], SOL, 273)

  const blob = pdf.blob()
  const adSlug = dosyaAdiTemizle(adSoyad) || 'MUSTERI'
  const dosyaAdi = `Makbuz_DijitalDonusum_${yil || ''}_${adSlug}${makbuzNo ? `_${dosyaAdiTemizle(makbuzNo)}` : ''}.pdf`
  return { blob, dosyaAdi }
}

// ---- Storage --------------------------------------------------------------
/** Makbuz PDF'ini yükler ve herkese açık URL'ini döndürür (e-posta eki için). */
export async function makbuzKaydet({ clientId, blob, dosyaAdi, yil }) {
  const ofisId = await getMyOfficeId().catch(() => null)
  const klasor = `makbuzlar/${yil || new Date().getFullYear()}/${ofisId || 'ofis'}`
  const path = `${klasor}/${dosyaAdi}`
  const { error } = await supabase
    .storage
    .from(MAKBUZ_BUCKET)
    .upload(path, blob, { upsert: true, contentType: 'application/pdf', cacheControl: '3600' })
  if (error) throw error
  const { data } = supabase.storage.from(MAKBUZ_BUCKET).getPublicUrl(path)
  return { path, url: data?.publicUrl || '' }
}

/**
 * Defter tasdik ödemesi için makbuz üretir + kaydeder.
 * Dönüş: { makbuzNo, tutar, blob, dosyaAdi, path, url, tutarYazi }
 */
export async function defterMakbuzuHazirla({
  musteri, clientId, yil, tutar, odemeSekli, tarih = new Date(), kesen = null
}) {
  const makbuzNo = await makbuzNumarasiUret(yil)
  const { blob, dosyaAdi } = await makbuzPdfOlustur({
    musteri, yil, tutar, odemeSekli, tarih, makbuzNo, kesen
  })
  const kayit = await makbuzKaydet({ clientId, blob, dosyaAdi, yil }).catch((e) => {
    console.warn('Makbuz Storage yüklemesi başarısız:', e?.message || e)
    return { path: '', url: '' }
  })
  return {
    makbuzNo,
    tutar: Number(tutar) || 0,
    tutarYazi: tutarYaziyla(tutar),
    dosyaAdi,
    path: kayit.path,
    url: kayit.url
  }
}
