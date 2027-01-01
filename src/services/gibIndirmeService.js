// GIB'den belge indirme koprusu:
// 1. Yerel yardimci programa "tahakkuk-indir" / "beyanname-indir" / "makbuz-indir" isi gonderilir
// 2. Yardimci program Dijital VD'yi acip giris bilgilerini doldurur (kullanici yalniz guvenlik kodu girer)
// 3. Kullanici belgeyi indirdiginde dosya yardimcinin "indirilenler" klasorune duser
// 4. Yeni dosya algilanir, Blob olarak cekilir ve musteri klasorune (Supabase Storage) yuklenir
// 5. beyan_durumlari'na URL yazilir; belge takip ekranlarinda aninda gorunur

import { gibYardimciIs, yardimciIsYerel, yardimciIsSunucu, sunucuModuAktif, gibDosyalariListele, gibDosyaGetir, arsivDosyaGetir, musteriGirisBilgileriGetir, edevletKimlikGetir } from '../utils/gibOdemeHelper'

// 2.8.476: Son arsiv listeleme cagrisinda YEREL yardimcinin cevap verip vermedigi.
// Yerel yardimci mesgulse (ornek: uzun e-Defter kopyalama isi kuyrugu tutuyorsa)
// onay akisindaki belge indirme yerel kuyrukta beklemesin, Istanbul sunucusuna (VPS)
// yonlendirilir.
let sonArsivListelemeYerelCevap = true
import { uploadClientDocument, uploadMakbuz } from './documentService'
import { extractTahakkukBilgileri } from './tahakkukService'
import { pdfMetniOku, kdvBelgeAltTuru } from './documentIntelligenceEngine'
import { kdvTahakkukSatiriOku, kdvDevredenAyAdi } from '../utils/kdvTahakkuk'
import { isBusinessDay, isVergiHaftaSonu, isResmiTatil, getNextVergiWorkDay, resmiOdemeSonGunu } from '../utils/dateUtils'
import { getSettings, kayitKlasorleriGetir } from './settingsService'
import { sendDocumentViaWhatsAppChannel, sendEmail, openWhatsAppWeb } from './whatsappService'
import { odemeGonderimAdresleri } from '../utils/odemeGonderimKuyrugu'
import { sgkTuruMu } from '../utils/sgkIsyerleri'
import { pdfiGorseleCevir } from '../utils/pdfGorselYenidenKodla'
import { excelPdfCevir } from '../utils/excelPdfCevir'
import { supabase } from '../lib/supabase'

const AYLAR_TR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
// Google Drive musteri klasorlerindeki ay klasor adlari (driveYolOlustur ile ayni)
const AYLAR_DRIVE = ['OCAK', 'SUBAT', 'MART', 'NISAN', 'MAYIS', 'HAZIRAN', 'TEMMUZ', 'AGUSTOS', 'EYLUL', 'EKIM', 'KASIM', 'ARALIK']

// 2.8.463: Tahakkuk URL'lerini karsilastirilabilir anahtara cevirir.
// `/api/drive-dosya?id=XXX&v=...` biciminde `?` sonrasi onemli oldugu icin
// sadece `?` atilinca TUM Drive URL'leri ayni gorunuyordu; id cikarilir.
function tahakkukUrlAnahtar(u) {
  const s = String(u || '').trim()
  if (!s) return ''
  const dm = s.match(/\/api\/drive-dosya\?[^#]*?[?&]?id=([^&]+)/i) || s.match(/[?&]id=([^&]+)/i)
  if (/\/api\/drive-dosya/i.test(s) && dm) return 'drive:' + decodeURIComponent(dm[1])
  return s.split('?')[0]
}

// 2.8.464: Dosya adi bir AY adiyla basliyorsa (or. `ekim_sgk.pdf`,
// `wa_1797769352339_ekim_sgk_tr.pdf`) ve bu ay gonderilecek donemin ayindan
// farkliysa belge YANLIS DONEME aittir; gonderim listesine alinmaz.
// (Mustafa Unaldi Kasim SGK gonderiminde Ekim'in ekim_sgk.pdf'i de gitmisti.)
const AY_ADLARI_DOSYA = [
  ['ocak', 'ocak'], ['subat', 'şubat'], ['mart', 'mart'], ['nisan', 'nisan'],
  ['mayis', 'mayıs'], ['haziran', 'haziran'], ['temmuz', 'temmuz'],
  ['agustos', 'ağustos'], ['eylul', 'eylül'], ['ekim', 'ekim'],
  ['kasim', 'kasım'], ['aralik', 'aralık'],
]
function belgeFarkliAyAdliMi(ad, monthIdx) {
  if (!Number.isInteger(monthIdx) || monthIdx < 0 || monthIdx > 11) return false
  const s = String(ad || '').toLocaleLowerCase('tr')
    .replace(/^wa_\d+_/, '')
  const m = s.match(/^([a-zçğıöşü]+)[_\-\s]/)
  if (!m) return false
  const kelime = m[1]
  const idx = AY_ADLARI_DOSYA.findIndex(([a, b]) => kelime === a || kelime === b)
  if (idx < 0) return false
  return idx !== monthIdx
}

function driveFileIdCikar(url) {
  const s = String(url || '').trim()
  if (!s) return ''
  if (s.startsWith('drive:')) return s.slice(6).split(/[?&#]/)[0]
  const m = s.match(/\/api\/drive-dosya\?id=([\w-]+)/) || s.match(/[?&]id=([\w-]+)/)
  return m ? m[1] : ''
}

function driveTrNorm(s) {
  return String(s || '')
    .toLocaleUpperCase('tr')
    .replace(/İ/g, 'I').replace(/Ş/g, 'S').replace(/Ğ/g, 'G')
    .replace(/Ü/g, 'U').replace(/Ö/g, 'O').replace(/Ç/g, 'C').replace(/ı/g, 'I')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]/g, '')
}

/**
 * Belge URL'si gerçekten indirilebiliyor mu? (hızlı sağlık kontrolü)
 * Google Drive bağlantısı kopmuşsa /api/drive-dosya 4xx döner; o kayıtlar
 * "yüklü" sayılmaz, G: arşivinden yeniden yüklenir.
 */
async function belgeUrlErisilebilirMi(url) {
  const u = String(url || '').trim()
  if (!u) return false
  if (/^drive:/i.test(u)) return false
  const mutlak = /^https?:\/\//i.test(u)
    ? u
    : `${typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'https://mubiserp.com'}${u.startsWith('/') ? '' : '/'}${u}`
  try {
    const r = await fetch(mutlak, { method: 'GET', headers: { Range: 'bytes=0-0' }, cache: 'no-store' })
    return r.ok || r.status === 206
  } catch {
    return false
  }
}

// WhatsApp Web yardımcısı yalnız PDF/JPG/PNG gönderebilir; diğerleri (xls vb.)
// WhatsApp listesinden çıkarılır, e-postada kalır.
function whatsappGonderilebilirBelgeMi(ad) {
  const s = String(ad || '').trim()
  if (!s) return true
  const uzanti = (/\.([a-z0-9]+)$/i.exec(s) || [])[1]?.toLowerCase()
  if (!uzanti) return true
  return ['pdf', 'jpg', 'jpeg', 'png'].includes(uzanti)
}

// 2.8.454: Aynı dönemde hem Excel bordro hem PDF bordro varsa WhatsApp'a
// yalnızca PDF olanı gönderilir (kullanıcı Excel'i "PDF olarak kaydetti"
// diye manuel düzelttiğinde dönüştürülmüş kopyanın gitmemesi için).
function bordroPdfTercihEt(belgeler) {
  const liste = Array.isArray(belgeler) ? belgeler : []
  const excelBordro = liste.filter(b => /\.(xlsx?|csv)$/i.test(String(b?.ad || b?.name || '')))
  const pdfBordro = liste.filter(b => /\.pdf$/i.test(String(b?.ad || b?.name || '')) && /bordro|bordero/i.test(String(b?.ad || b?.name || '')))
  if (!excelBordro.length || !pdfBordro.length) return liste
  return liste.filter(b => !excelBordro.includes(b))
}

// 2.8.453: WhatsApp'a gönderilmeden önce belgeyi dönüştür:
//  - Bordro Excel (xls/xlsx) -> Türkçe karakterli PDF (DejaVuSans)
//  - SGK tahakkuk/hizmet PDF'i -> görsel tabanlı PDF (pdf.js canvas)
//    (bazı PDF viewer'ları GİB/SGK font /Differences eşlemesini yanlış okuyor)
// 2.8.456: onDurum verilirse belge hazırlama adımları (indirme / PDF / yükleme)
// arayüze iletilir; böylece gönderim sırasında adım adım ilerleme görülür.
async function whatsappIcinBelgeHazirla(client, belge, beyan, yil, ay, onDurum = null) {
  const gelen = { ...(belge || {}) }
  const ad = String(gelen.ad || '')
  const url = String(gelen.url || '')
  if (!url) return gelen
  const excelMi = /\.xlsx?$/i.test(ad)
  // 2.8.476: Hazir PDF belgeler (bordro/tahakkuk) oldugu gibi gonderilir.
  // Onceden SGK PDF'leri canvas ile yeniden uretiliyordu; yatay bordro
  // dikey sayfaya cizilip kesiliyordu. Artik yalniz Excel -> PDF cevrilir.
  if (!excelMi) return gelen
  const durum = (adim) => { try { onDurum?.(adim) } catch { /* yoksay */ } }
  try {
    durum('indiriliyor')
    const r = await fetch(url, { cache: 'no-store' })
    if (!r.ok) throw new Error('HTTP ' + r.status)
    const blob = await r.blob()
    durum('PDF hazırlanıyor')
    const dosya = await excelPdfCevir(blob, ad)
    const yeniAd = dosya?.name || ad.replace(/\.[^.]+$/, '_tr.pdf')
    durum('yükleniyor')
    const yukleme = await uploadClientDocument({
      client,
      year: yil,
      month: ay,
      beyanType: beyan?.type || 'sgk',
      documentType: gelen.documentType === 'bordro' ? 'bordro' : 'tahakkuk',
      file: dosya,
      dosyaAdi: `wa_${Date.now()}_${yeniAd}`
    })
    if (!yukleme?.url) throw new Error('donusturulen dosya yuklenemedi')
    console.log('[whatsapp-donusum] PDF hazir:', ad, '->', yeniAd, yukleme.kaynak || 'storage')
    return { ...gelen, url: yukleme.url, ad: yeniAd, _donusturuldu: true }
  } catch (e) {
    console.warn('[whatsapp-donusum] dönüştürme başarısız, orijinal belge kullanılacak:', ad, e?.message || e)
    return excelMi ? { ...gelen, _donusturulamadi: true } : gelen
  }
}

/**
 * Daha once Google Drive'a yuklenmis (ve MUBiS'te kayitli) tahakkuk/bordro
 * belgelerini doner. Sira:
 *   1) clients.beyan_durumlari icindeki bu donem+ture ait kayitlar (URL -> Drive id)
 *   2) drive_belgeler'de bu donem klasorune (yil/AY) ait aktif dosyalar (isim eslesmesi)
 * Boylece onay/gonderim/GIB'den indir akislari once Drive'i kontrol eder; belge
 * yoksa GIB'e (vergi dairesine) baglanilir.
 * Donus: { belgeler: [{ url, ad, documentType, drive_file_id }], kaynak: 'drive' }
 */
export async function driveTahakkukBelgeleriGetir(clientId, year, month, tur) {
  const cid = Number(clientId)
  const yil = Number(year)
  const ayIdx = Number(month)
  if (!cid || !Number.isInteger(yil) || !Number.isInteger(ayIdx) || ayIdx < 0 || ayIdx > 11) return { belgeler: [], kaynak: 'drive' }
  const turNorm = String(tur || '').toLocaleLowerCase('tr')
  const sgkMi = sgkTuruMu(tur)

  let dm = {}
  try {
    const { data: row } = await supabase.from('clients').select('beyan_durumlari').eq('id', cid).single()
    dm = row?.beyan_durumlari || {}
  } catch { dm = {} }

  const baseKey = `${yil}_${ayIdx}_${tur}`
  const adaylar = [] // { url, ad, documentType, drive_file_id }
  const gorulen = new Set()
  const ekle = (url, ad, documentType) => {
    const u = String(url || '').trim()
    if (!u) return
    const fid = driveFileIdCikar(u)
    const anahtar = fid || u
    if (gorulen.has(anahtar)) return
    gorulen.add(anahtar)
    adaylar.push({ url: u, ad: ad || 'belge.pdf', documentType, drive_file_id: fid })
  }
  // 2.8.452: `_tahakkuklar` içinde baska aya ait eski Drive ID'leri
  // kalabiliyor (Kasım kaydında Ekim SGK tahakkuku gibi). Kanonik listeyi
  // `_tahakkuk_url` + `_documents[tahakkuk]` oluşturur; dışarıdaki kayıtlar
  // gönderime karışmaz.
  const kanonik = new Set()
  const tt = tahakkukUrlAnahtar(dm[`${baseKey}_tahakkuk_url`])
  if (tt) kanonik.add(tt)
  for (const doc of (Array.isArray(dm[`${baseKey}_documents`]) ? dm[`${baseKey}_documents`] : [])) {
    if (/tahakkuk/i.test(String(doc?.category || '')) && doc?.url) kanonik.add(tahakkukUrlAnahtar(doc.url))
  }
  for (const t of (Array.isArray(dm[`${baseKey}_tahakkuklar`]) ? dm[`${baseKey}_tahakkuklar`] : [])) {
    const u = String(t?.url || '').trim()
    if (kanonik.size && u && !kanonik.has(tahakkukUrlAnahtar(u))) continue
    ekle(u, t?.name || t?.ad, 'tahakkuk')
  }
  ekle(dm[`${baseKey}_tahakkuk_url`], 'tahakkuk.pdf', 'tahakkuk')
  for (const b of (Array.isArray(dm[`${baseKey}_bordrolar`]) ? dm[`${baseKey}_bordrolar`] : [])) ekle(b?.url, b?.name || b?.ad, 'bordro')
  ekle(dm[`${baseKey}_bordro_url`], 'bordro.pdf', 'bordro')
  for (const doc of (Array.isArray(dm[`${baseKey}_documents`]) ? dm[`${baseKey}_documents`] : [])) {
    const dt = /tahakkuk/i.test(String(doc?.category || '')) ? 'tahakkuk' : 'bordro'
    ekle(doc?.url, doc?.name, dt)
  }
  for (const b of (Array.isArray(dm[`${baseKey}_beyanlar`]) ? dm[`${baseKey}_beyanlar`] : [])) ekle(b?.url, b?.name || b?.ad, 'beyanname')
  ekle(dm[`${baseKey}_beyan_url`], 'beyanname.pdf', 'beyanname')

  // Sadece Drive URL'leri (Storage URL'leri burada islenmez; eski akis onlari zaten okur)
  const driveAdaylar = adaylar.filter(a => a.drive_file_id)
  const belgeler = []
  if (driveAdaylar.length) {
    let aktifler = new Map()
    try {
      const idList = driveAdaylar.map(a => a.drive_file_id)
      const { data: rows, error } = await supabase
        .from('drive_belgeler')
        .select('drive_file_id,dosya_adi,belge_turu,yol,durum,client_id')
        .in('drive_file_id', idList)
        .eq('durum', 'aktif')
      if (error) console.warn('[drive-kontrol] drive_belgeler okunamadi:', error.message)
      for (const r of (rows || [])) {
        if (r.client_id != null && Number(r.client_id) !== cid) continue
        aktifler.set(r.drive_file_id, r)
      }
    } catch (e) { console.warn('[drive-kontrol] sorgu hatasi:', e?.message || e); aktifler = new Map() }
    for (const a of driveAdaylar) {
      const kayit = aktifler.get(a.drive_file_id)
      if (!kayit) continue
      belgeler.push({
        url: a.url,
        ad: kayit.dosya_adi || a.ad,
        documentType: a.documentType,
        drive_file_id: a.drive_file_id,
      })
    }
  }

  // 2) beyan_durumlari'nda yoksa dogrudan Drive klasorune (yil/AY) bak
  const tahakkukVar = belgeler.some(b => b.documentType === 'tahakkuk')
  if (!tahakkukVar) {
    try {
      const { data: rows, error } = await supabase
        .from('drive_belgeler')
        .select('drive_file_id,dosya_adi,belge_turu,yol,durum,created_at')
        .eq('client_id', cid)
        .eq('durum', 'aktif')
        .order('created_at', { ascending: false })
        .limit(500)
      if (!error && Array.isArray(rows)) {
        const ayAd = AYLAR_DRIVE[ayIdx]
        const klasorSon = `${yil}/${ayAd}`
        // 2.8.480: KDV ve KDV2 aynı arşiv klasörünü (KDV) paylaşıyor. KDV için
        // `/kdv/i` deseni "KDV 2" / "KDV2" dosyalarını da yakalıyordu; Sedat
        // İzbulan'da KDV tahakkuku gönderilirken KDV2 fişi gidiyordu. KDV2
        // adlı dosyalar KDV taramasından, KDV adlı olanlar KDV2 taramasından
        // hariç tutulur.
        const adKdv2Mi = (ad) => /kdv[\s_\-]*2|kdv2/i.test(String(ad || ''))
        const turDeseni = sgkMi ? /sgk|hizmet|bordro/i
          : turNorm.includes('muhtasar') ? /muhtasar/i
            : turNorm === 'kdv2' ? /kdv[\s_\-]*2|kdv2/i
              : turNorm === 'kdv' ? /kdv/i
                : null
        for (const r of rows) {
          if (!r?.drive_file_id) continue
          const yolNorm = driveTrNorm(r.yol || '')
          if (!yolNorm.endsWith(driveTrNorm(klasorSon))) continue
          const ad = String(r.dosya_adi || '')
          const tahakkukMu = r.belge_turu === 'tahakkuk' || /tahakkuk|(?:^|_)THK(?:_|\.)/i.test(ad)
          if (!tahakkukMu) continue
          if (turDeseni && !turDeseni.test(ad)) continue
          if (turNorm === 'kdv' && adKdv2Mi(ad)) continue
          if (turNorm === 'kdv2' && !adKdv2Mi(ad)) continue
          if (belgeFarkliAyAdliMi(ad, ayIdx)) continue
          if (belgeler.some(b => b.drive_file_id === r.drive_file_id)) continue
          belgeler.push({
            url: `/api/drive-dosya?id=${encodeURIComponent(r.drive_file_id)}`,
            ad,
            documentType: 'tahakkuk',
            drive_file_id: r.drive_file_id,
          })
        }
      }
    } catch (e) { console.warn('[drive-kontrol] klasor taramasi hatasi:', e?.message || e) }
  }

  return { belgeler, kaynak: 'drive' }
}

/**
 * 2.7.157: Windows tepsisindeki MUBiS simgesi uzerinde balon (konuşma balonu)
 * bildirim gosterir. Yardimci programa /tray-bildir ile gonderilir; tray-host
 * 5 saniye icinde balonu sac altinda gosterir. Yardimci kapaliysa sessiz gecer.
 */
export async function yardimciTrayBildir(baslik, mesaj) {
  try {
    await fetch('http://127.0.0.1:8765/tray-bildir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baslik: String(baslik || 'MUBiS').substring(0, 120), mesaj: String(mesaj || '').substring(0, 400) })
    })
  } catch { /* yardimci kapali — bildirim atlanir */ }
}

const DOSYA_BEKLEME_MS = 6 * 60 * 1000 // kullanici captcha + indirme icin 6 dk
const YOKLAMA_MS = 4000

const IS_ADLARI = {
  gib: {
    tahakkuk: 'tahakkuk-indir',
    beyanname: 'beyanname-indir',
    makbuz: 'makbuz-indir'
  },
  etebligat: {
    tahakkuk: 'eb-tahakkuk-indir',
    beyanname: 'eb-beyanname-indir'
  }
}

/**
 * GIB / e-Bildirge'den belge indirir ve musterinin klasorune yukler.
 * documentType: 'tahakkuk' | 'beyanname' | 'makbuz'
 * sistem: 'gib' (dijital.gib.gov.tr, varsayilan) | 'etebligat' (ebildirge.dib.gov.tr)
 * statusKey: beyan_durumlari anahtari (makbuz icin verilmez)
 * onDurum: (durum: string) => void  — 'yardimci-kontrol' | 'gib-aciliyor' | 'dosya-bekleniyor' | 'yukleniyor'
 */
export async function gibBelgeIndirVeYukle({
  clientId,
  client = null,
  statusKey = null,
  year,
  month,
  beyanType,
  documentType = 'tahakkuk',
  sistem = 'gib',
  onDurum = null
}) {
  onDurum?.('yardimci-kontrol')

  // 1) Is oncesi dosya goruntusu (yeni inen dosyayi ayirt etmek icin)
  let onceki = []
  try { onceki = await gibDosyalariListele() } catch { /* liste alinamadiysa bos basla */ }

  // 2) Musteri kaydi + DVS giris bilgileri (gönderilen client objesi oncelikli)
  let musteri = client
  let giris = null
  if (clientId) {
    try {
      giris = await musteriGirisBilgileriGetir(clientId)
      if (!musteri && giris) musteri = giris
    } catch { /* bilgi yoksa yardimci config.json'a duser */ }
  }
  if (!musteri) throw new Error('Musteri kaydi bulunamadi')

  // 2.5) ONCE GOOGLE DRIVE: belge daha once Drive'a yuklenmis mi?
  // Varsa GIB'e/yardimciya HIC baglanilmaz, mevcut belge doner.
  if (sistem === 'gib' && documentType !== 'makbuz' && year != null && month != null && beyanType) {
    try {
      const drive = await driveTahakkukBelgeleriGetir(musteri.id || clientId, year, month, beyanType)
      const sgkMi = String(beyanType || '').toLocaleLowerCase('tr') === 'sgk'
      const uygun = drive.belgeler.filter(b => documentType === 'tahakkuk'
        ? b.documentType === 'tahakkuk'
        : (b.documentType === 'beyanname' || (sgkMi && b.documentType === 'bordro')))
      if (uygun.length) {
        console.log('[gib-indir] belge Google Drive\'da yuklu, GIB\'e baglanilmadi:', uygun[0].ad)
        return { path: `drive:${uygun[0].drive_file_id}`, url: uygun[0].url, name: uygun[0].ad, zatenYuklu: true, kaynak: 'drive', belgeler: uygun }
      }
    } catch (e) { console.warn('[gib-indir] Drive kontrolu atlandi:', e?.message || e) }
  }

  // 3) Isi gonder
  onDurum?.('gib-aciliyor')
  const isAdi = (IS_ADLARI[sistem] || IS_ADLARI.gib)[documentType] || 'tahakkuk-indir'
  const sonuc = await gibYardimciIs(isAdi, {
    kullaniciKodu: giris?.dvs_username || '',
    parola: giris?.dvs_password || '',
    yil: year,
    ay: month,
    tur: beyanType
  })
  if (!sonuc.ok) throw new Error(sonuc.error || 'Yardimci programa ulasilamadi. Yardimci programin kurulu ve calisir oldugundan emin olun.')

  // 4) Yeni dosya bekle (kullanici guvenlik kodu girip belgeyi indirir)
  onDurum?.('dosya-bekleniyor')
  const t0 = Date.now()
  let yeni = null
  while (Date.now() - t0 < DOSYA_BEKLEME_MS) {
    await new Promise(r => setTimeout(r, YOKLAMA_MS))
    let simdi = []
    try { simdi = await gibDosyalariListele() } catch { continue }
    yeni = simdi.find(f => !onceki.some(o => o.ad === f.ad))
    if (yeni) break
  }
  if (!yeni) {
    throw new Error('Belge indirilemedi (sure doldu). Acilan GIB penceresinde guvenlik kodunu girip belgeyi indirdiginizden emin olun.')
  }

  // 5) Blob'u cek ve Storage'a yukle
  onDurum?.('yukleniyor')
  const blob = await gibDosyaGetir(yeni.ad, 'otomatik', yeni)
  const ext = /\.xlsx?$/i.test(yeni.ad) ? '.xlsx' : '.pdf'
  const file = new File([blob], yeni.ad || `belge${ext}`, { type: ext === '.xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf' })

  let path = ''
  let url = ''
  if (documentType === 'makbuz') {
    const r = await uploadMakbuz({ client: musteri, name: yeni.ad.replace(/\.[^.]+$/, ''), file })
    path = r.path
    url = r.url
  } else {
    const r = await uploadClientDocument({
      client: musteri,
      year,
      month,
      beyanType,
      documentType,
      file
    })
    path = r.path
    url = r.url
  }

  // 6) beyan_durumlari'na yaz (coklu liste + eski tek URL anahtari)
  if (statusKey) {
    const { data: row, error: readErr } = await supabase
      .from('clients')
      .select('beyan_durumlari')
      .eq('id', musteri.id || clientId)
      .single()
    if (readErr) throw readErr

    const durumlar = { ...(row?.beyan_durumlari || {}) }
    const nowIso = new Date().toISOString()

    if (documentType === 'beyanname') {
      const liste = Array.isArray(durumlar[`${statusKey}_beyanlar`]) ? durumlar[`${statusKey}_beyanlar`] : []
      if (!liste.some(b => b?.url === url)) liste.push({ url, name: yeni.ad, uploadedAt: nowIso })
      durumlar[`${statusKey}_beyanlar`] = liste
      durumlar[`${statusKey}_beyan_url`] = url
    } else if (documentType === 'tahakkuk') {
      const liste = Array.isArray(durumlar[`${statusKey}_tahakkuklar`]) ? durumlar[`${statusKey}_tahakkuklar`] : []
      if (!liste.some(t => t?.url === url)) liste.push({ url, name: yeni.ad, uploadedAt: nowIso, tutar: 0, analiz_durumu: '' })
      durumlar[`${statusKey}_tahakkuklar`] = liste
      durumlar[`${statusKey}_tahakkuk_url`] = url
    }

    const { error: updErr } = await supabase
      .from('clients')
      .update({ beyan_durumlari: durumlar })
      .eq('id', musteri.id || clientId)
    if (updErr) throw updErr
  }

  return { path, url, name: yeni.ad }
}

/**
 * e-Devlet "e-Tebligatlarim"dan belgeleri indirir ve musterinin klasorune yukler.
 * kaynak: 'sgk' | 'vergi' | 'ptt' | 'tumu'
 * Akis: yardimci programa 'etebligat-indir' isi gonderilir -> kullanici e-Devlet
 * guvenlik kodunu girer -> listedeki belgeler indirilenler klasorune duser ->
 * yeni dosyalar musteri klasorune (Storage) yuklenir.
 */
export async function etebligatlariGetirVeYukle({ clientId, client = null, kaynak = 'tumu', onDurum = null }) {
  onDurum?.('yardimci-kontrol')

  let onceki = []
  try { onceki = await gibDosyalariListele() } catch { /* liste alinamadiysa bos basla */ }

  let musteri = client
  let giris = null
  if (clientId) {
    try {
      giris = await musteriGirisBilgileriGetir(clientId)
      if (!musteri && giris) musteri = giris
    } catch { /* bilgi yoksa hata asagida */ }
  }
  if (!musteri) throw new Error('Musteri kaydi bulunamadi')

  // Isaretli ortak varsa onun TC + sifresi, yoksa musterinin kendi bilgileri
  const kimlik = await edevletKimlikGetir(clientId, giris)
  const tc = kimlik.tc || giris?.vkn || giris?.tc || ''
  const edevletSifre = kimlik.edevletPass || giris?.edevlet_pass || ''
  if (!tc || !edevletSifre) {
    throw new Error('e-Devlet giris bilgileri eksik: musteri profilinde TC ve e-Devlet sifresi kayitli olmali')
  }

  onDurum?.('gib-aciliyor')
  const sonuc = await gibYardimciIs('etebligat-indir', { tc, edevletSifre, kaynak })
  if (!sonuc.ok) throw new Error(sonuc.error || sonuc.reason || 'Yardimci programa ulasilamadi. Yardimci programin kurulu ve calisir oldugundan emin olun.')

  // Yeni dosyalari bekle: her turda yeni gelenler eklenir; 2 ardisik turla
  // yeni dosya gelmezse indirme tamamlandi kabul edilir (max 8 dk)
  onDurum?.('dosya-bekleniyor')
  const t0 = Date.now()
  const oncekiAdlar = new Set(onceki.map(f => f.ad))
  const yeniDosyalar = []
  let bosTur = 0
  while (Date.now() - t0 < 8 * 60 * 1000 && bosTur < 2) {
    await new Promise(r => setTimeout(r, 5000))
    let simdi = []
    try { simdi = await gibDosyalariListele() } catch { continue }
    const yeni = simdi.filter(f => !oncekiAdlar.has(f.ad) && !yeniDosyalar.some(y => y.ad === f.ad))
    if (yeni.length > 0) {
      yeniDosyalar.push(...yeni)
      bosTur = 0
    } else if (yeniDosyalar.length > 0) {
      bosTur++
    }
  }
  if (yeniDosyalar.length === 0) {
    throw new Error('Belge indirilemedi (sure doldu). Acilan e-Devlet penceresinde guvenlik kodunu girip giris yaptiginizdan emin olun.')
  }

  // Her yeni belgeyi musteri klasorune yukle
  onDurum?.('yukleniyor')
  const bugun = new Date()
  const yuklenenler = []
  for (const f of yeniDosyalar) {
    const blob = await gibDosyaGetir(f.ad, 'otomatik', f)
    const file = new File([blob], f.ad, { type: 'application/pdf' })
    const r = await uploadClientDocument({
      client: musteri,
      year: bugun.getFullYear(),
      month: bugun.getMonth() + 1,
      beyanType: 'etebligat',
      documentType: 'etebligat',
      file
    })
    yuklenenler.push(r)
  }
  return { yuklenenler, sayi: yuklenenler.length }
}

/**
 * 2.7.170: Beyan belgelerini MUBiS'e yukler + beyan_durumlari'na yazar.
 * Hem GIB'den inen dosyalar hem G: arsivindeki dosyalar icin ortak yol.
 * dosyalar: dosya adi listesi; blobGetir(ad): dosyayi Blob olarak getirir.
 * kaynak: 'arsiv' | 'gib' (tepsi bildirimi metni icin).
 */
async function beyanBelgeleriniIsle({ client, year, month, tur, adaylar, blobGetir, kaynak = 'gib' }) {
  const yuklenenler = []
  const tahakkukBelgeleri = []
  const durumYazilari = {} // urlKey -> url, listeKey -> {url, name, uploadedAt}
  // 2.7.178: MUBiS'e DAHA ONCE yuklenmis belgeler tekrar yuklenmez —
  // beyan_durumlari listelerinde ayni ada sahip kayit varsa dosya atlanir.
  let mevcutListeler = {}
  try {
    const { data: oncekiRow } = await supabase
      .from('clients')
      .select('beyan_durumlari')
      .eq('id', client.id)
      .single()
    mevcutListeler = oncekiRow?.beyan_durumlari || {}
  } catch { /* okunamazsa bos — yukleme normal akar */ }
  const baseKeyOn = `${year}_${month}_${tur}`
  // 2.7.233: Luca dosya adlari suffix tabanli — _BYN = beyanname,
  // _THK/_TAH = tahakkuk (isim icinde "tahakkuk" kelimesi GECMEZ).
  // Eski kontrol sadece /tahakkuk/i aradigi icin Luca tahakkuğu
  // BEYANNAME diye siniflandiriliyordu; musteriyee yalniz tahakkuk
  // fisi gonderme kurali bozuluyordu.
  const belgeTuru = (ad) => /tahakkuk|(?:^|_)(?:THK|TAH)(?:_|\.)/i.test(ad) ? 'tahakkuk'
    : /hizmet|belge|bordro/i.test(ad) ? 'bordro' : 'beyanname'
  // Erişilemeyen belge URL'leri (ör. Google Drive bağlantısı kopmuş) "yüklü"
  // sayılmaz; aynı adlı belge arşivden yeniden yüklenip kayıt güncellenir.
  const mevcutUrlAdaylari = []
  for (const lk of [`${baseKeyOn}_tahakkuklar`, `${baseKeyOn}_bordrolar`, `${baseKeyOn}_beyanlar`]) {
    for (const it of (Array.isArray(mevcutListeler[lk]) ? mevcutListeler[lk] : [])) {
      const u = String(it?.url || '')
      if (/\/api\/drive-dosya\?/i.test(u) || /^drive:/i.test(u)) mevcutUrlAdaylari.push(u)
    }
  }
  const erisilemeyenUrl = new Set()
  await Promise.all([...new Set(mevcutUrlAdaylari)].map(async (u) => {
    if (!(await belgeUrlErisilebilirMi(u))) erisilemeyenUrl.add(u)
  }))
  // 2.8.452: Aynı döneme ait birden fazla belge listeyi OVERWRITE etmesin.
  // Mevcut kayıtları koru, yeni yüklenenleri ekle; parallel yüklemelerde
  // her dosya aynı snapshot'ı baz almasın diye birikim burada tutulur.
  const yeniListeler = {}
  for (const lk of [`${baseKeyOn}_tahakkuklar`, `${baseKeyOn}_bordrolar`, `${baseKeyOn}_beyanlar`]) {
    yeniListeler[lk] = (Array.isArray(mevcutListeler[lk]) ? mevcutListeler[lk] : [])
      .filter(it => !(it?.url && erisilemeyenUrl.has(String(it.url))))
      .map(it => ({ ...it }))
  }
  // Zaten yüklü (atlanacak) belgeler de gönderim listesinde bulunmalı;
  // aksi halde "hepsi yüklü" dalında tahakkukBelgeleri boş kalıyordu.
  // 2.8.463: `_tahakkuklar` listesindeki başka aya ait eski kayıtlar (ör. Kasım
  // listesinde Ekim'in ekim_sgk.pdf'i) gönderime karışmasın: kanonik tahakkuk
  // (`_tahakkuk_url` + `_documents[tahakkuk]`) dışındakiler atlanır.
  const kanonikOn = new Set()
  const ttOn = tahakkukUrlAnahtar(mevcutListeler[`${baseKeyOn}_tahakkuk_url`])
  if (ttOn) kanonikOn.add(ttOn)
  for (const doc of (Array.isArray(mevcutListeler[`${baseKeyOn}_documents`]) ? mevcutListeler[`${baseKeyOn}_documents`] : [])) {
    if (/tahakkuk/i.test(String(doc?.category || '')) && doc?.url) kanonikOn.add(tahakkukUrlAnahtar(doc.url))
  }
  for (const [lk, dt] of [[`${baseKeyOn}_tahakkuklar`, 'tahakkuk'], [`${baseKeyOn}_bordrolar`, 'bordro']]) {
    for (const it of yeniListeler[lk]) {
      const ad = it?.name || it?.ad || ''
      if (dt === 'tahakkuk' && kanonikOn.size && !kanonikOn.has(tahakkukUrlAnahtar(it?.url))) {
        console.warn('[beyan-belge] eski/kanonik olmayan tahakkuk kaydi gonderim listesine alinmadi:', ad)
        continue
      }
      if (belgeFarkliAyAdliMi(ad, month)) {
        console.warn('[beyan-belge] farkli aya ait belge gonderim listesine alinmadi:', ad)
        continue
      }
      if (it?.url && ad && !tahakkukBelgeleri.some(b => String(b.ad || '') === ad)) {
        tahakkukBelgeleri.push({ url: it.url, ad, documentType: dt })
      }
    }
  }
  const yukluAdlar = (documentType) => {
    const listeKey = documentType === 'tahakkuk'
      ? `${baseKeyOn}_tahakkuklar`
      : documentType === 'bordro'
        ? `${baseKeyOn}_bordrolar`
        : `${baseKeyOn}_beyanlar`
    const liste = Array.isArray(mevcutListeler[listeKey]) ? mevcutListeler[listeKey] : []
    // Ayni adli kayit BASKA bir donemin tahakkuk/bordro belgesine aitse
    // (eski toplu aktarimda aylar kaymis olabiliyor) "zaten yuklu" sayma;
    // bu donemin guncel belgesi yuklenip ayni adli kaydin yerine yazilir.
    const digerDonemUrl = new Set()
    if (documentType !== 'beyanname') {
      const ek = documentType === 'tahakkuk' ? '_tahakkuk_url' : '_bordro_url'
      for (const [k, v] of Object.entries(mevcutListeler)) {
        if (typeof v === 'string' && k.endsWith(ek) && k !== `${baseKeyOn}${ek}`) digerDonemUrl.add(v)
      }
    }
    return new Set(
      liste
        .filter(b => {
          const u = String(b?.url || '')
          if (u && erisilemeyenUrl.has(u)) return false
          if (documentType === 'beyanname' || !digerDonemUrl.size) return true
          const temizU = u.split('&v=')[0]
          if (!u) return true
          for (const d of digerDonemUrl) {
            if (d === u || String(d).split('&v=')[0] === temizU) return false
          }
          return true
        })
        .map(b => (b?.name || b?.ad || ''))
        .filter(Boolean)
    )
  }
  const atlanan = []
  // 2.7.157 SGK akisi: indirilen tahakkuk + hizmet listesi ayrica
  // ${baseKey}_documents'a category ile yazilir — SGK Evrak panelinde
  // (Tahakkuk Fişi / Hizmet Listesi / Bordro) OTOMATIK olarak gorunur.
  // Ayni zamanda muhtasar anahtarlarina yansitilir (SGK onayi muhtasar
  // beyanname + tahakkuku da kapsar).
  const sgkMi = sgkTuruMu(tur)
  const sgkDocsEklenecek = []
  // 2.8.479: KDV ve KDV2 aynı arşiv klasörünü (KDV) paylaşıyor (kullanıcı isteği:
  // "kdv2'ler de KDV klasörü içinde"). Karşı türün tahakkuk/beyannamesi bu
  // beyana bağlanmasın diye PDF içeriğinden alt tür kontrol edilir
  // (KDV2: kod 4017 / tevkifat; KDV: kod 0015 / gerçek usulde).
  // Serhan Aydın 24.12.2026: KDV2 onayında KDV fişi 5.628,44 TL + KDV2 fişi
  // 1.841,23 TL birlikte KDV2'ye yazılıp 7.469,67 TL / yanlış belge gitmişti.
  const kdvHedefAltTur = (() => {
    const t = String(tur || '').toLocaleLowerCase('tr')
    return t === 'kdv' || t === 'kdv2' ? t : ''
  })()
  const paralelSonuclar = await Promise.all(adaylar.map(async ad => {
    try {
      const documentType = belgeTuru(ad)
      let blob = null
      if (kdvHedefAltTur && (documentType === 'tahakkuk' || documentType === 'beyanname')) {
        try {
          blob = await blobGetir(ad)
          const metin = await pdfMetniOku(blob)
          const altTur = kdvBelgeAltTuru(metin)
          if (altTur && altTur !== kdvHedefAltTur) {
            console.warn('[beyan-belge] KDV alt türü uyuşmuyor, bu beyana alınmadı:', ad, '| belge:', altTur, '| beklenen:', kdvHedefAltTur)
            return { ad, documentType, kdvUyumsuz: true }
          }
        } catch { /* sınıflandırma yapılamazsa engelleme */ }
      }
      if (yukluAdlar(documentType).has(ad)) {
        return { ad, documentType, atlandi: true }
      }
      if (!blob) blob = await blobGetir(ad)
      const dosyaUzanti = (/\.([a-z0-9]+)$/i.exec(String(ad || '')) || [])[1]?.toLowerCase() || ''
      const dosyaTipi = dosyaUzanti === 'xls' ? 'application/vnd.ms-excel'
        : dosyaUzanti === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : dosyaUzanti === 'csv' ? 'text/csv'
            : dosyaUzanti === 'jpg' || dosyaUzanti === 'jpeg' ? 'image/jpeg'
              : dosyaUzanti === 'png' ? 'image/png' : 'application/pdf'
      const file = new File([blob], ad, { type: dosyaTipi })
      const r = await uploadClientDocument({
        client, year, month, beyanType: tur, documentType, file, dosyaAdi: ad
      })
      return { ad, documentType, r }
    } catch (e) {
      console.error('beyan_onay dosya yukleme hatasi:', ad, e)
      return null
    }
  }))
  for (const sr of paralelSonuclar) {
    if (!sr) continue
    const { ad, documentType, r } = sr
    // 2.8.479: KDV/KDV2 karışmasını önlemek için elenen belge ne yüklenmiş ne
    // "zaten yüklü" sayılır; beyana bağlanmaz.
    if (sr.kdvUyumsuz) continue
    if (sr.atlandi) { atlanan.push({ ad, documentType }); continue }
    yuklenenler.push(r)
    if (documentType === 'tahakkuk' || documentType === 'bordro') {
      const eski = tahakkukBelgeleri.findIndex(b => String(b.ad || '') === ad)
      const kayit = { url: r.url, ad, documentType }
      if (eski >= 0) tahakkukBelgeleri[eski] = kayit
      else tahakkukBelgeleri.push(kayit)
    }
    const baseKey = `${year}_${month}_${tur}`
    const urlKey = documentType === 'tahakkuk'
      ? `${baseKey}_tahakkuk_url`
      : documentType === 'bordro'
        ? `${baseKey}_bordro_url`
        : `${baseKey}_beyan_url`
    const listeKey = documentType === 'tahakkuk'
      ? `${baseKey}_tahakkuklar`
      : documentType === 'bordro'
        ? `${baseKey}_bordrolar`
        : `${baseKey}_beyanlar`
    // Surum etiketi: Drive URL'leri ?id=... tasir; '?v=' eklemek id'yi bozar.
    const urlHam = String(r.url || '')
    const urlTemiz = urlHam.replace(/([?&])v=\d+(?=&|$)/g, '').replace(/\?&/, '?').replace(/[?&]$/, '')
    durumYazilari[urlKey] = urlTemiz ? `${urlTemiz}${urlTemiz.includes('?') ? '&' : '?'}v=${Date.now()}` : urlHam
    if (!yeniListeler[listeKey].some(it => String(it?.url || '') === String(r.url || '') || String(it?.name || it?.ad || '') === ad)) {
      yeniListeler[listeKey].push({ url: r.url, name: ad, uploadedAt: new Date().toISOString() })
    }
    if (sgkMi) {
      // SGK Evrak paneline otomatik kayit (kategori: sigorta_tahakkuk / hizmet_listesi)
      const kategori = documentType === 'tahakkuk'
        ? 'sigorta_tahakkuk'
        : documentType === 'bordro' ? 'hizmet_listesi' : null
      if (kategori) {
        sgkDocsEklenecek.push({
          url: r.url,
          name: ad,
          category: kategori,
          uploaded_at: new Date().toISOString(),
          fileType: /\.xlsx?$/i.test(ad) ? 'excel' : 'pdf'
        })
      }
      // 2.7.163: Vergi takvimi yansitmasi — takvim SGK beyanini BEYAN
      // DOSYALAMA AYI anahtarindan okur (ay sonu is gunu; or. Agustos SGK'si
      // Eylul sonunda odenir -> takvim "2026_8_sgk" okur), onay akisi ise
      // AIT AY anahtarina yazar ("2026_7_sgg"). Indirilen tahakkuk anahtarlari
      // dosyalama ayi anahtarina da yazilir; boylece GIB'den inen tahakkuk
      // musteri vergi takviminde aninda gorunur.
      const fYil = month === 11 ? year + 1 : year
      const fAy = (month + 1) % 12
      const fBase = `${fYil}_${fAy}_sgk`
      if (documentType === 'tahakkuk') {
        durumYazilari[`${fBase}_tahakkuk_url`] = durumYazilari[urlKey]
        durumYazilari[`${fBase}_tahakkuklar`] = yeniListeler[listeKey]
      }
      // SGK onayindaki beyanname kaydi muhtasarin kendi beyannamesidir;
      // muhtasarin tahakkuku ise ayri bir tahakkuk fisidir ve kendi
      // belgeleri indirilerek yazilir. SGK tahakkukunu muhtasar anahtarina
      // kopyalamak yanlis tutar/belge gonderimine yol aciyordu -> kaldirildi.
      const mBase = `${year}_${month}_muhtasar`
      if (documentType === 'beyanname' && sgkMi) {
        durumYazilari[`${mBase}_beyan_url`] = durumYazilari[urlKey]
        durumYazilari[`${mBase}_beyanlar`] = yeniListeler[listeKey]
      }
    }
  }
  for (const [lk, liste] of Object.entries(yeniListeler)) durumYazilari[lk] = liste
  // 2.8.472: Ayni donemde BIRDEN FAZLA tahakkuk fisi olabilir (SGK: asil +
  // ek/geriye donuk fiş; TURAN OTO Kasim 2026'da 10.652,18 + 113.521,46).
  // Eskiden yalniz ILK tahakkuk PDF'i okunuyor, mesaja eksik tutar yaziliyordu.
  // Artik TUM tahakkuk fisleri okunur, tutarlar toplanir; her belgenin kendi
  // tutari da `_documents` / `_tahakkuklar` kaydina yazilir.
  const tahakkukSonuclari = paralelSonuclar.filter(s => s && s.documentType === 'tahakkuk')
  if (tahakkukSonuclari.length) {
    try {
      const bilgilerListesi = await Promise.all(tahakkukSonuclari.map(async (s) => {
        try {
          const b = await Promise.race([
            extractTahakkukBilgileri(s.r.url),
            new Promise(r => setTimeout(() => r({ amount: 0, dueDate: '' }), 90000))
          ])
          return { url: s.r.url, ad: s.ad, amount: Number(b?.amount) || 0, dueDate: b?.dueDate || '' }
        } catch { return { url: s.r.url, ad: s.ad, amount: 0, dueDate: '' } }
      }))
      // Her belgenin tutarini kayda yaz (gonderim aninda toplam bunlardan da hesaplanir)
      for (const b of bilgilerListesi) {
        if (!(b.amount > 0)) continue
        for (const d of sgkDocsEklenecek) {
          if (d.url === b.url) { d.tutar = b.amount; d.analiz_durumu = 'basarili' }
        }
        for (const lk of Object.keys(yeniListeler)) {
          if (!lk.endsWith('_tahakkuklar')) continue
          for (const it of yeniListeler[lk]) {
            if (it && it.url === b.url) { it.tutar = b.amount; it.analiz_durumu = 'basarili' }
          }
        }
      }
      const tutarlar = bilgilerListesi.map(b => b.amount)
      const hepsiOkundu = tutarlar.length > 0 && tutarlar.every(t => t > 0)
      // Hepsinden tutar okunamadiysa kismi toplam yazma; okunabilen ilk tutari kullan.
      const toplamTutar = hepsiOkundu
        ? tutarlar.reduce((a, b) => a + b, 0)
        : (tutarlar.find(t => t > 0) || 0)
      const ilkDue = bilgilerListesi.map(b => b.dueDate).find(Boolean) || ''
      if (toplamTutar > 0 || ilkDue) {
        const baseKey = `${year}_${month}_${tur}`
        // 2.8.456: Son ödeme tarihi PDF/AI okumasından değil, türün RESMİ takvim
        // kuralından gelir. AI fişteki kabul/düzenleme tarihini (ör. 18/12/2026)
        // vade sanabiliyordu; KDV'nin vadesi 28/12/2026'dır.
        const resmiSonOdeme = resmiOdemeSonGunu(tur, year, month) || ilkDue
        if (toplamTutar > 0) durumYazilari[`${baseKey}_tutar`] = toplamTutar
        if (resmiSonOdeme) durumYazilari[`${baseKey}_son_odeme`] = resmiSonOdeme
        // SGK aynasi (takvim/dosyalama ayi anahtari)
        if (sgkMi) {
          const fYil = month === 11 ? year + 1 : year
          const fAy = (month + 1) % 12
          const fBase = `${fYil}_${fAy}_sgk`
          if (toplamTutar > 0) durumYazilari[`${fBase}_tutar`] = toplamTutar
          if (resmiSonOdeme) durumYazilari[`${fBase}_son_odeme`] = resmiSonOdeme
        }
        // Muhtasar tutari kendi tahakkuk fisinden okunur; SGK tutarini
        // muhtasar anahtarina yazmak yanlis tutar gosterimine yol aciyordu.
        console.log('beyan_onay tahakkuk bilgileri okundu:', bilgilerListesi, '| toplam:', toplamTutar)
      }
    } catch (e) { console.warn('beyan_onay tutar okuma hatasi:', e.message) }
  }
  if (Object.keys(durumYazilari).length || sgkDocsEklenecek.length) {
    try {
      const { data: row } = await supabase
        .from('clients')
        .select('beyan_durumlari')
        .eq('id', client.id)
        .single()
      const durumlar = { ...(row?.beyan_durumlari || {}) }
      for (const [k, v] of Object.entries(durumYazilari)) {
        if (k.endsWith('_url') || k.endsWith('_tutar') || k.endsWith('_son_odeme')) {
          durumlar[k] = v
        } else if (Array.isArray(v)) {
          // 2.8.472: Liste dogrudan yazilir. Eskiden burada `v` (dizi) tek
          // kayit gibi `liste.push(v)` ediliyor, DB'de ic ice dizi
          // (`[[{...},{...}]]`) olusuyor ve `_tahakkuklar` okunurken kayitlar
          // kayboluyordu. Mevcut ic ice diziler de duzlestirilir.
          const temizle = (x) => (Array.isArray(x) ? x.flat(Infinity) : [x])
            .filter(o => o && typeof o === 'object' && !Array.isArray(o))
          const mevcut = Array.isArray(durumlar[k]) ? temizle(durumlar[k]) : []
          const yeni = temizle(v)
          for (const y of yeni) {
            const idx = mevcut.findIndex(b => b?.url === y.url || (y.name && (b?.name === y.name || b?.ad === y.name)))
            if (idx >= 0) mevcut[idx] = y
            else mevcut.push(y)
          }
          durumlar[k] = mevcut
        } else {
          const liste = Array.isArray(durumlar[k]) ? durumlar[k] : []
          // Ayni url veya ayni adli eski kayit varsa yenisiyle degistir
          // (yanlis aya ait eski tahakkukfis.pdf kaydi kalmasin).
          const idx = liste.findIndex(b => b?.url === v.url || (v.name && (b?.name === v.name || b?.ad === v.name)))
          if (idx >= 0) liste[idx] = v
          else liste.push(v)
          durumlar[k] = liste
        }
      }
      if (sgkDocsEklenecek.length) {
        const docsKey = `${year}_${month}_${tur}_documents`
        const docsListe = Array.isArray(durumlar[docsKey]) ? durumlar[docsKey] : []
        for (const d of sgkDocsEklenecek) {
          // Ayni adli eski kayit (ör. erişilemeyen Drive URL'si) yenisiyle değiştirilir.
          const eskiIdx = docsListe.findIndex(x => x?.url === d.url || x?.name === d.name)
          if (eskiIdx >= 0) docsListe[eskiIdx] = d
          else docsListe.push(d)
        }
        durumlar[docsKey] = docsListe
      }
      await supabase.from('clients').update({ beyan_durumlari: durumlar }).eq('id', client.id)
    } catch (e) { console.error('beyan_onay durumu yazilamadi:', e) }
  }
  // 2.7.157: MUBiS tepsi balonu — indirme/yukleme sonucu sac altinda belirir
  if (yuklenenler.length) {
    const musteriAd = client.name || client.company || client.shortName || 'Müşteri'
    const nereden = kaynak === 'arsiv' ? 'G: arşivinden MUBiS\'e yüklendi' : kaynak === 'luca' ? 'Luca’dan indirildi ve MUBiS’e yüklendi' : 'GİB\'den indirildi ve MUBiS\'e yüklendi'
    yardimciTrayBildir('MUBiS - Beyan İndirme', `${musteriAd}: ${yuklenenler.length} belge ${nereden} (${AYLAR_TR[month] || ''} ${year}).`).catch(() => {})
  } else if (atlanan.length) {
    const musteriAd = client.name || client.company || client.shortName || 'Müşteri'
    yardimciTrayBildir('MUBiS - Beyan İndirme', `${musteriAd}: Belgeler zaten MUBiS'te yüklü — tekrar yüklenmedi (${AYLAR_TR[month] || ''} ${year}).`).catch(() => {})
  }
  return { yuklenenler, tahakkukBelgeleri, atlanan }
}

/**
 * Beyan ONAY otomasyonu (2.7.139):
 * MUBiS beyan listesinde "onaylandi" isaretlenen beyan icin yardimci programa
 * 'eb-beyan-otomatik-indir' isi gonderilir. Yardimci program:
 *   - vergi turleri: e-Beyanname (ebildirge.dib.gov.tr) -> beyanname + tahakkuk PDF
 *   - sgk: SGK e-Bildirge -> tahakkuk + hizmet belgesi
 * dosyalarini indirir ve G:\Drive'ım\BEYANNAME\<musteri>\<tur>\<yil>\<ay>
 * klasorune kaydeder. Yeni inen dosyalar ayni zamanda musterinin MUBiS
 * klasorune yuklenir ve beyan_durumlari'na yazilir.
 * Hata dondurmesi normaldir (giris bilgisi yok / yardimci kapali): cagiran
 * taraf yakalayip sessiz gecer; onay akisi etkilenmez.
 */
/**
 * G: BEYANNAME arşivinde müşteri klasörünü bulmak için aday adlar üretir.
 * Klasörler çoğu zaman kısa ad, tam ünvan ya da ünvanın ilk kelimeleriyle
 * oluşturulmuş olabilir (ör. "UĞUR APARTMANI YÖNETİMİ" -> "UĞUR APARTMANI").
 * Yardımcı programın klasör eşleştirmesi Türkçe/aksan duyarsız ve tam eşleşme
 * olduğu için tüm makul adaylar sırayla denenir; ilk bulunan kullanılır.
 */
export function arsivAdayAdlari(client) {
  const adaylar = []
  const ekle = (deger) => {
    const s = String(deger || '')
      .replace(/[<>:"/\\|?*]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[.,;:]+$/, '')
    if (!s || s.length < 2) return
    const anahtar = s.toLocaleLowerCase('tr')
    if (adaylar.some(a => a.toLocaleLowerCase('tr') === anahtar)) return
    adaylar.push(s)
  }
  const kaynaklar = [client?.shortName, client?.short_name, client?.name, client?.company]
  for (const ham of kaynaklar) {
    const s = String(ham || '').replace(/\s+/g, ' ').trim()
    if (!s) continue
    ekle(s)
    // Resmi unvan / yönetim eklerini at (ör. "UĞUR APARTMANI YÖNETİMİ")
    ekle(s.replace(/\s+(YÖNETİMİ|YONETIMI|YÖNETİM|YONETIM|LİMİTED ŞİRKETİ|LIMITED SIRKETI|LTD\.?\s*ŞTİ\.?|LTD\.?\s*STI\.?|ANONİM ŞİRKETİ|A\.?\s*Ş\.?)$/i, ''))
    // Şirket türü/sanayi eklerinden sonrasını at
    ekle(s.replace(/\s+(SAN\.?\s*TİC\.?|SAN\.?\s*TIC\.?|TİC\.?\s*LTD\.?|TİC\.?\s*ŞİRKETİ|LTD\.?|ŞİRKETİ|SIRKETI|LİMİTED|LIMITED|İNŞ\.?\s*LTD\.?|İNŞAAT|INSAAT|OFİSİ|OFISI|MERK\.?\s*EĞT\.?|MERK\.?|EĞT\.?\s*HİZ\.?|HİZ\.?|GAY\.?|EMLAK).*$/i, ''))
    // Kelime önekleri (1..4 kelime)
    const kelimeler = s.replace(/[.,;:()]+/g, ' ').split(/\s+/).filter(Boolean)
    for (let n = 1; n <= Math.min(4, kelimeler.length - 1); n++) {
      ekle(kelimeler.slice(0, n).join(' '))
    }
  }
  return adaylar
}

function arsivKlasorAdi(hedef) {
  const parcalar = String(hedef || '').split(/[\\/]+/).filter(Boolean)
  // ...\<kok>\<musteri>\<tur>\<yil>\<ay> -> müşteri klasörü sondan 4. parça
  return parcalar.length >= 4 ? parcalar[parcalar.length - 4] : ''
}

/**
 * Yalnızca hızlı yerel kaynakları kontrol eder (GİB/Luca tarayıcısını AÇMAZ):
 *   1) Google Drive (drive_belgeler) kayıtları
 *   2) G:\Drive'ım\BEYANNAME\<musteri>\<tur>\<yil>\<ay> arşiv klasörü
 * Belge bulunursa MUBiS'e yükler ve gönderimde kullanılacak listeyi döner.
 * Dönüş: { bulundu, kaynak, tahakkukBelgeleri, hedef, sayi, yuklenenler,
 *          atlanan, zatenYuklu, musteriAd }
 */
export async function beyanOnayYerelBelgeleriGetir({ client, beyan }) {
  const yearValue = beyan?.belongYear
  const monthValue = beyan?.belongMonths?.[0]
  const year = Number(yearValue)
  const month = Number(monthValue)
  const tur = beyan?.type
  if (!client?.id || yearValue == null || monthValue == null || !Number.isInteger(year) || !Number.isInteger(month) || month < 0 || month > 11 || !tur) {
    throw new Error('Beyanname indirmek için müşteri ve geçerli beyan dönemi gerekli')
  }
  const sgkMi = sgkTuruMu(tur)
  const arsivTur = sgkMi ? 'sgk' : tur

  // 1) Google Drive: bu donem+ture ait tahakkuk/bordro belgeleri MUBiS'te kayitliysa.
  //    KRITIK: Kayıt var diye hemen "yüklü" denmez; URL gerçekten indirilebiliyor
  //    mu diye kontrol edilir. Google Drive bağlantısı kopmuşsa URL 4xx döner ve
  //    akış G: arşivinden belgeyi yeniden yüklemeye (Supabase Storage) geçer.
  let driveBelgeler = []
  try {
    const drive = await driveTahakkukBelgeleriGetir(client.id, year, month, tur)
    const tahakkukVar = drive.belgeler.some(b => b.documentType === 'tahakkuk')
    if (tahakkukVar) {
      const istenenAday = sgkMi
        ? drive.belgeler.filter(b => b.documentType === 'tahakkuk' || b.documentType === 'bordro')
        : drive.belgeler.filter(b => b.documentType === 'tahakkuk')
      const erisilebilirlik = await Promise.all(istenenAday.map(async b => ({ b, ok: await belgeUrlErisilebilirMi(b.url) })))
      driveBelgeler = erisilebilirlik.filter(x => x.ok).map(x => x.b)
      // 2.8.452: SGK'da tahakkuk VAR diye hizmet listesi/bordro atlanmasın.
      // Eksik tür varsa G: arşivinden tamamlamak için aşağıya geçilir.
      const eksikSGK = sgkMi && !driveBelgeler.some(b => b.documentType === 'bordro')
      if (driveBelgeler.some(b => b.documentType === 'tahakkuk') && !eksikSGK) {
        console.log('[beyan-onay] belgeler Google Drive\'da yuklu, GIB\'e baglanilmadi:', driveBelgeler.map(b => b.ad).join(', '))
        return { bulundu: true, ok: true, kaynak: 'drive', zatenYuklu: true, hedef: 'Google Drive', sayi: 0, atlanan: driveBelgeler.map(b => ({ ad: b.ad })), yuklenenler: [], tahakkukBelgeleri: driveBelgeler, musteriAd: '' }
      }
      if (istenenAday.length) console.warn('[beyan-onay] Drive belgeleri eksik/erisilemiyor, arsivden tamamlanacak:', istenenAday.map(b => b.ad).join(', '))
    }
  } catch (e) { console.warn('[beyan-onay] Drive kontrolu atlandi:', e?.message || e) }

  // 2) G: BEYANNAME arşivi — müşteri klasörü farklı adla oluşturulmuş olabilir;
  //    tüm aday adları sırayla dene (ilk bulunan klasör kullanılır).
  const donemYil = month === 11 ? year + 1 : year
  const donemAy = month === 11 ? 1 : month + 1
  let kl = null
  try { kl = await kayitKlasorleriGetir() } catch { kl = null }
  const adaylar = arsivAdayAdlari(client)
  // G: arşivi ofis bilgisayarındadır. Tarayıcı "sunucu modu"nda olsa bile
  // arşiv listeleme/dosya okuma YEREL yardımcıdan yapılır; yerel yardımcı
  // yoksa sunucu üzerinden denenir (kurulumda arşiv sunucuya bağlıysa).
  const arsivListele = async (params) => {
    // 2.8.476: Yerel yardimci 15 sn icinde cevap vermezse (uzun bir is kuyrugu
    // tutuyor olabilir) dakikalarca beklemek yerine hemen devam edilir.
    let yerelCevap = null
    try { yerelCevap = await yardimciIsYerel('eb-arsiv-listele', params, 15000) } catch { yerelCevap = null }
    if (yerelCevap?.ok) { sonArsivListelemeYerelCevap = true; return yerelCevap }
    const yanitGeldi = !!(yerelCevap && yerelCevap.reason !== 'kurulu-degil' && yerelCevap.reason !== 'servis-yanit-vermedi' && yerelCevap.reason !== 'servis-hatasi')
    sonArsivListelemeYerelCevap = yanitGeldi
    if (yanitGeldi) return { ok: false, reason: yerelCevap.reason || 'arsiv-yok' }
    return { ok: false, yerelCevapsiz: true, reason: yerelCevap?.reason || 'yerel-cevap-yok' }
  }
  for (const musteriAd of adaylar) {
    try {
      const r = await arsivListele({
        musteriAd, yil: donemYil, ay: donemAy, tur: arsivTur, beyanKok: kl?.beyannameKlasoru || ''
      })
      if (r?.yerelCevapsiz) {
        console.warn('[beyan-onay] yerel yardimci yanit vermedi (mesgul olabilir); arsiv listeleme atlandi, belgeler sunucudan indirilecek')
        break
      }
      // 2.8.452: Bordro Excel'i (xls/xlsx) de MUBiS'e yüklenir ve müşteriye
      // E-POSTA ile gönderilir; WhatsApp'a yalnız PDF/görsel çıkarken (bkz.
      // whatsappGonderilebilirBelgeMi) SGK hizmet listesi/bordro eksik kalmasın.
      const arsivBelgeleri = (Array.isArray(r?.dosyalar) ? r.dosyalar : [])
        .filter(f => /\.(pdf|jpe?g|png|xlsx|xls|csv)$/i.test(String(f?.ad || '')))
      if (!(r?.ok && arsivBelgeleri.length)) continue
      const arsivTam = sgkMi ||
        (arsivBelgeleri.some(f => /beyanname|(?:^|_)BYN(?:_|\.)/i.test(f.ad)) &&
         arsivBelgeleri.some(f => /tahakkuk|(?:^|_)(?:THK|TAH)(?:_|\.)/i.test(f.ad)))
      if (!arsivTam) continue
      const klasorAdi = arsivKlasorAdi(r.hedef) || musteriAd
      const islenen = await beyanBelgeleriniIsle({
        client, year, month, tur,
        adaylar: arsivBelgeleri.map(f => f.ad),
        blobGetir: async (ad) => {
          const f = arsivBelgeleri.find(x => x.ad === ad)
          return arsivDosyaGetir(f?.yol || ad)
        },
        kaynak: 'arsiv'
      })
      if (islenen.yuklenenler.length > 0) {
        return { bulundu: true, ok: true, kaynak: 'arsiv', hedef: r.hedef || '', sayi: islenen.yuklenenler.length, yuklenenler: islenen.yuklenenler, tahakkukBelgeleri: islenen.tahakkukBelgeleri, musteriAd: klasorAdi }
      }
      // Klasordeki TUM belgeler zaten MUBiS'te yuklu — GIB'e baglanma.
      if (islenen.atlanan.length > 0) {
        console.log('[beyan-onay] belgeler zaten MUBiS\'te yuklu, atlandi:', islenen.atlanan.map(a => a.ad).join(', '))
        return { bulundu: true, ok: true, kaynak: 'arsiv', zatenYuklu: true, hedef: r.hedef || '', sayi: 0, atlanan: islenen.atlanan, yuklenenler: [], tahakkukBelgeleri: islenen.tahakkukBelgeleri, musteriAd: klasorAdi }
      }
      console.warn('[beyan-onay] arsivden yukleme basarisiz, GIB akisina geciliyor:', r.hedef)
    } catch (e) { console.warn('[beyan-onay] arsiv kontrolu atlandi:', musteriAd, e?.message || e) }
  }
  if (driveBelgeler.length) {
    return { bulundu: true, ok: true, kaynak: 'drive', zatenYuklu: true, hedef: 'Google Drive', sayi: 0, atlanan: driveBelgeler.map(b => ({ ad: b.ad })), yuklenenler: [], tahakkukBelgeleri: driveBelgeler, musteriAd: '' }
  }
  return { bulundu: false, ok: true, tahakkukBelgeleri: [], musteriAd: '' }
}

export async function beyanOnayOtomatikIndir({ client, beyan }) {
  const yearValue = beyan?.belongYear
  const monthValue = beyan?.belongMonths?.[0]
  const year = Number(yearValue)
  const month = Number(monthValue)
  const tur = beyan?.type
  if (!client?.id || yearValue == null || monthValue == null || !Number.isInteger(year) || !Number.isInteger(month) || month < 0 || month > 11 || !tur) {
    throw new Error('Beyanname indirmek için müşteri ve geçerli beyan dönemi gerekli')
  }

  // 2.7.170 ONCE YEREL: Google Drive kayıtları ve G: BEYANNAME arşivi.
  // Bulunursa GİB'e/Luca'ya hiç bağlanılmaz.
  const yerel = await beyanOnayYerelBelgeleriGetir({ client, beyan })
  if (yerel?.bulundu) {
    const { bulundu, musteriAd, ...sonuc } = yerel
    return sonuc
  }

  const donemYil = month === 11 ? year + 1 : year
  const donemAy = month === 11 ? 1 : month + 1
  const sgkMi = sgkTuruMu(tur)
  // Arşiv klasörleri kısa adla tutulur; bulunamadıysa da kısa adı tercih et.
  const musteriAdArsiv = client.shortName || client.short_name || client.name || client.company || 'DIGER'
  let kl = null
  try { kl = await kayitKlasorleriGetir() } catch { kl = null }

  let onceki = []
  try { onceki = await gibDosyalariListele() } catch { /* bos basla */ }
  const oncekiAdlar = new Set(onceki.map(f => f.ad))

  const giris = await musteriGirisBilgileriGetir(client.id)
  // 2.7.150: Giris ADMIN'in GİB (vergi dairesi) bilgileriyle yapilir
  // (Ayarlar → GİB Bağlantı'da saklanir). Beyanlar tek admin hesabi uzerinden
  // yonetildigi icin musteri kimlikleri degil, admin kimlikleri kullanilir;
  // musterinin sadece VKN/TCKN'i aramada kullanilir. Admin bilgisi girilmemisse
  // musterinin kendi VD bilgilerine duser (geriye donuk uyum).
  let kullaniciKodu = '', parola = '', luca = null
  try {
    const st = await getSettings()
    kullaniciKodu = st?.admin_gib_kullanici_kodu || ''
    parola = st?.admin_gib_parola || ''
    luca = {
      member: st?.luca_member || '',
      username: st?.luca_username || '',
      password: st?.luca_password || ''
    }
  } catch (e) { console.warn('[beyan-onay] ayarlar okunamadi:', e?.message) }
  // 2.7.186: Ofis filtresi anahtari kacirdiysa (ofis eslesmesi / RLS) FILTRESIZ
  // app_settings taramasi — admin GIB bilgisi tek kume, ofis farki akisi
  // bogmamali. Hata 'admin-gib-bilgi-yok' veriyordu.
  if ((!luca?.member || !luca?.username || !luca?.password) && (!kullaniciKodu || !parola)) {
    try {
      const { data: satirlar } = await supabase
        .from('app_settings')
        .select('key, value')
        .in('key', ['admin_gib_kullanici_kodu', 'admin_gib_parola'])
      for (const s of (satirlar || [])) {
        if (s.key === 'admin_gib_kullanici_kodu' && !kullaniciKodu) kullaniciKodu = s.value || ''
        if (s.key === 'admin_gib_parola' && !parola) parola = s.value || ''
      }
    } catch (e) { console.warn('[beyan-onay] app_settings yedek okuma hatasi:', e?.message) }
  }
  const turNorm = String(tur || '').toLocaleLowerCase('tr')
  if (sgkMi) {
    if (!giris?.sgk_username) throw new Error('musteri-sgk-bilgi-yok')
  } else if (!luca?.member || !luca?.username || !luca?.password) {
    throw new Error('Luca giriş bilgileri eksik: Ayarlar > Luca Bağlantısı bölümünü doldurun')
  }
  // 2.7.163: Kimlik tipi MUSTERI TIPINE gore — type 'individual'/'sahis'
  // (GERCEK KISI) ise TC kimlik no, sirket ise VERGI KIMLIK NO ile arama.
  // Tip alanı boşsa numara uzunlugundan türetilir (10 = VKN, 11 = TCKN).
  // Eski hata: vkn her zaman öncelikliydigi icin gercek kisi mukellefin
  // TC'si yerine bos/hatali tc gonderiliyordu.
  const vknAday = String(client?.vkn || client?.vergi_no || '').replace(/\D/g, '')
  const tcAday = String(client?.tc || client?.tckn || '').replace(/\D/g, '')
  const tipNorm = String(client?.type || '').toLocaleLowerCase('tr')
  let kimlikTip = ''
  if (tipNorm === 'individual' || tipNorm === 'sahis' || tipNorm === 'gercek_kisi') kimlikTip = 'tckn'
  else if (tipNorm === 'company' || tipNorm === 'sirket') kimlikTip = 'vkn'
  else if (vknAday.length === 10) kimlikTip = 'vkn'
  else if (tcAday.length === 11) kimlikTip = 'tckn'
  else if (vknAday.length === 11) kimlikTip = 'tckn'
  const indirParametreleri = {
    kaynak: sgkMi ? 'gib' : 'luca',
    lucaMember: luca?.member || '',
    lucaUsername: luca?.username || '',
    lucaPassword: luca?.password || '',
    shortName: client.shortName || client.name || client.company || '',
    kullaniciKodu,
    parola,
    kimlikTip,
    vkn: vknAday,
    tc: tcAday || (vknAday.length === 11 ? vknAday : ''),
    kullaniciAdi: giris?.sgk_username || '',
    isyeriKodu: giris?.sgkIsyeriKodu || '',
    sistemSifre: giris?.sgk_password || '',
    isyeriSifre: giris?.sgk_work_password || '',
    yil: donemYil,
    ay: donemAy,
    tur,
    musteriAd: musteriAdArsiv,
    beyanKok: kl?.beyannameKlasoru || ''
  }
  // 2.8.476: Yerel yardimci mesgulse (arsiv listeleme cevap vermediyse) dogrudan
  // Istanbul sunucusu uzerinden indirilir; boylece uzun bir yerel is kuyrugu
  // onay/tahakkuk gonderimini bloklamaz.
  let sonuc = null
  if (sonArsivListelemeYerelCevap || sunucuModuAktif()) {
    try { sonuc = await gibYardimciIs('eb-beyan-otomatik-indir', indirParametreleri, 5 * 60 * 1000) } catch { sonuc = null }
  }
  if (!sonuc?.ok && !sunucuModuAktif()) {
    console.warn('[beyan-onay] yerel yardimci indiremedi/bos; Istanbul sunucusundan deneniyor:', sonuc?.reason || sonuc?.error || '')
    try {
      sonuc = await yardimciIsSunucu('eb-beyan-otomatik-indir', indirParametreleri, 6 * 60 * 1000, undefined, { yerelYedek: false })
    } catch (e) {
      sonuc = sonuc || { ok: false, reason: e?.message || 'yardimci-hatasi' }
    }
  }
  if (!sonuc?.ok) throw new Error(sonuc?.reason || sonuc?.error || 'Yardimci programa ulasilamadi')
  if (!sgkMi && (!Array.isArray(sonuc.dosyalar) || sonuc.dosyalar.length !== 2)) {
    throw new Error('Luca beyanname ve tahakkuk PDF dosyalarinin ikisi de indirilemedi')
  }

  // Yardimci zaten arsive kopyaladi (sonuc.dosyalar). Yeni inen dosyalari
  // MUBiS'e yukle + beyan_durumlari'na yaz — ortak islev:
  // beyanBelgeleriniIsle (arsiv yoluyla ayni kod, tek yazim).
  const adaylar = (Array.isArray(sonuc.dosyalar) && sonuc.dosyalar.length)
    ? sonuc.dosyalar.map(y => y.replace(/^.*[\\/]/, ''))
    : []
  const islenen = await beyanBelgeleriniIsle({ client, year, month, tur, adaylar, blobGetir: gibDosyaGetir, kaynak: sgkMi ? 'gib' : 'luca' })
  if (!sgkMi && islenen.yuklenenler.length + islenen.atlanan.length < 2) {
    throw new Error('Luca belgeleri indirildi ancak ikisi birden MUBiS’e yüklenemedi; müşteri klasörünü kontrol edin')
  }
  return { ok: true, kaynak: sgkMi ? 'gib' : 'luca', sayi: islenen.yuklenenler.length, yuklenenler: islenen.yuklenenler, tahakkukBelgeleri: islenen.tahakkukBelgeleri, hedef: sonuc.hedef || '' }
}

/**
 * Tahakkuk/bordro belgelerini musterinin gonderim tercihine gore iletir.
 * tercih (client.beyanDurumlari.tahakkukGonderim): 'whatsapp' | 'mail' | 'ikisi' | 'yok'
 * 'yok' seciliyse hicbir kanaldan gonderim yapilmaz.
 */

// ---- Ortak: kalem hazırlığı -------------------------------------------------
// Tek beyan ve toplu gönderim AYNI kuralları kullanır (ödeme günü kuralı,
// tutar/son ödeme okuma, SGK'da hizmet listesi + bordro kapsamı).
function tahakkukTuruEtiketi(beyan) {
  const t = String(beyan?.type || '').toLocaleLowerCase('tr')
  if (t.includes('sgk')) return { ad: 'SGK (sigorta)', kisa: 'sigorta' }
  if (t.includes('muhtasar')) return { ad: 'Muhtasar', kisa: 'muhtasar' }
  if (t === 'kdv2') return { ad: 'KDV2', kisa: 'kdv2' }
  if (t === 'kdv') return { ad: 'KDV', kisa: 'kdv' }
  if (t.includes('gecici')) return { ad: 'Geçici vergi', kisa: 'geçici vergi' }
  if (t.includes('kurumlar')) return { ad: 'Kurumlar vergisi', kisa: 'kurumlar vergisi' }
  if (t.includes('gelir')) return { ad: 'Gelir vergisi', kisa: 'gelir vergisi' }
  const ad = beyan?.label || beyan?.type || 'Beyanname'
  return { ad, kisa: ad.toLocaleLowerCase('tr') }
}

function paraMetni(tutar) {
  const v = Number(tutar) || 0
  if (!(v > 0)) return ''
  return `${v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`
}

// "DD/MM/YYYY" son ödeme tarihini sıralanabilir sayıya çevirir.
// Tarih yok/geçersizse listenin SONUNA düşsün diye +Infinity döner.
function odemeTarihiDegeri(sonOdeme) {
  const m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(String(sonOdeme || '').trim())
  if (!m) return Number.POSITIVE_INFINITY
  return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]))
}

async function tahakkukKalemiHazirla(client, beyan, tahakkukBelgeleri = []) {
  const year = beyan?.belongYear
  const month = beyan?.belongMonths?.[0]
  const baseKey = `${year}_${month}_${beyan?.type}`
  // Gönderim kapsamı: SGK'da tahakkuk + hizmet listesi + bordro gider;
  // diger tum beyanlarda YALNIZ tahakkuk fisi gonderilir (bordro/hizmet hariç).
  const sgkMi = String(beyan?.type || '').toLocaleLowerCase('tr').includes('sgk')

  // Tutar + son odeme: beyan_durumlari'ndan (tahakkuk analizi yaziyor)
  let tutar = 0, sonOdeme = ''
  // 2.8.463: `_tahakkuklar` listesinde baska aya ait eski tahakkuk kaydi
  // kalabiliyor (Nermin Hacimamisoğlu Kasım listesinde Ekim'in ekim_sgk.pdf'i
  // gibi). KANONIK tahakkuk = `_tahakkuk_url` + `_documents[category~tahakkuk]`.
  // Kanonik liste varsa yalniz ona uyan tahakkuk belgeleri gonderilir.
  let kanonikTah = null
  try {
    const { data: row } = await supabase
      .from('clients')
      .select('beyan_durumlari')
      .eq('id', client.id)
      .single()
    const d = row?.beyan_durumlari || {}
    const duzListe = (v) => (Array.isArray(v) ? v.flat(Infinity) : [])
      .filter(x => x && typeof x === 'object' && !Array.isArray(x))
    tutar = Number(d[`${baseKey}_tutar`]) || 0
    if (!tutar) {
      const listeT = duzListe(d[`${baseKey}_tahakkuklar`])
      tutar = listeT.reduce((t, b) => t + (Number(b?.tutar) || 0), 0)
    }
    // 2.8.472: Ayni donemde birden fazla tahakkuk fisi (SGK asil + ek fiş)
    // varsa her belgenin kendi tutari toplanir. Tek fis varsa `_tutar` aynen
    // kalir; belge tutarlari henuz yazilmamissa eski davranis korunur.
    if (sgkMi) {
      const belgeTutarlari = new Map()
      const ekleTutar = (url, t) => {
        const a = tahakkukUrlAnahtar(url)
        const n = Number(t) || 0
        if (a && n > 0 && !belgeTutarlari.has(a)) belgeTutarlari.set(a, n)
      }
      for (const kk of [`${baseKey}_documents`, `${baseKey}_tahakkuklar`]) {
        for (const it of duzListe(d[kk])) {
          if (kk.endsWith('_documents') && !/tahakkuk/i.test(String(it?.category || ''))) continue
          ekleTutar(it?.url, it?.tutar)
        }
      }
      if (belgeTutarlari.size) {
        const toplamBelge = [...belgeTutarlari.values()].reduce((a, b) => a + b, 0)
        if (toplamBelge > 0) tutar = toplamBelge
      }
    }
    sonOdeme = d[`${baseKey}_son_odeme`] || ''
    const kSet = new Set()
    const tt = tahakkukUrlAnahtar(d[`${baseKey}_tahakkuk_url`])
    if (tt) kSet.add(tt)
    for (const doc of (Array.isArray(d[`${baseKey}_documents`]) ? d[`${baseKey}_documents`] : [])) {
      if (/tahakkuk/i.test(String(doc?.category || '')) && doc?.url) kSet.add(tahakkukUrlAnahtar(doc.url))
    }
    if (kSet.size) kanonikTah = kSet
  } catch { /* tutar/son odeme opsiyonel */ }
  const tahakkukKanonikMi = (b) => {
    if (!kanonikTah) return true
    if (b?.documentType !== 'tahakkuk') return true
    const u = tahakkukUrlAnahtar(b?.url)
    return !!u && kanonikTah.has(u)
  }
  // 2.8.480: KDV / KDV2 aynı klasörü paylaştığı için isim bazlı son güvenlik
  // ağı: KDV kaydına KDV2 fişi (ve tersi) gönderilmesin. Eski yanlış
  // kayıtlar `_kdv_tahakkuk_url` içinde KDV2 belgesi tutsa bile elenir.
  const gonderimTuru = String(beyan?.type || '').toLocaleLowerCase('tr')
  const adKdv2Mi = (ad) => /kdv[\s_\-]*2|kdv2/i.test(String(ad || ''))
  const kdvTuruUygunMu = (b) => {
    if (gonderimTuru !== 'kdv' && gonderimTuru !== 'kdv2') return true
    const ad = String(b?.ad || b?.name || '')
    if (!/kdv/i.test(ad)) return true
    return gonderimTuru === 'kdv2' ? adKdv2Mi(ad) : !adKdv2Mi(ad)
  }
  const uygunBelgeler = tahakkukBelgeleri.filter(b => tahakkukKanonikMi(b) && kdvTuruUygunMu(b) && !belgeFarkliAyAdliMi(b?.ad, month))
  const gonderilecek = sgkMi
    ? uygunBelgeler
    : uygunBelgeler.filter(b => b.documentType === 'tahakkuk')
  // 2.7.237 yedek: analiz yazmadiysa beyan takvimindeki odeme son gunu
  if (!sonOdeme) sonOdeme = beyan?.paymentDeadline || beyan?.deadline || ''
  // 2.8.452 ODENE GUNU KURALI: PDF'ten okunan tarih yanlış çıkabiliyor
  // (MUSA GÜLTEKİN Kasım KDV'sinde 11/12 okunmuştu). KDV/KDV2/Muhtasar/SGK
  // için takvim kuralı esas alınır; hafta sonu/resmi tatile denk gelirse
  // takip eden ilk iş günü kullanılır.
  const turNorm = String(beyan?.type || '').toLocaleLowerCase('tr')
  const kural = turNorm.includes('muhtasar') ? { gun: 26 }
    : turNorm.includes('sgk') ? { gun: null } // izleyen ayın son günü
      : turNorm === 'kdv' ? { gun: 28 }
        : turNorm === 'kdv2' ? { gun: 25 } : null
  if (kural) {
    const nYil = month === 11 ? year + 1 : year
    const nAy = (month + 1) % 12 // izleyen ayin JS ay indeksi
    // SGK: izleyen ayin SON GUNU — ay uzunlugu HEDEF yilin ayindan alinmali
    // (Aralik doneminde izleyen ay Ocak oldugu icin yil bir sonraki yildir).
    const gun = kural.gun == null ? new Date(nYil, nAy + 1, 0).getDate() : kural.gun
    let dt = new Date(nYil, nAy, gun)
    // 2.8.467 KRİTİK: isBusinessDay() yalnızca Pazar'ı hafta tatili sayar
    // (izin hesabı kuralı). VERGİ takviminde CUMARTESİ de hafta sonudur:
    // 26/12/2026 Cumartesi -> Muhtasar son ödeme 28/12/2026 Pazartesi.
    // Bu yüzden hafta sonu/tatil kontrolü isVergiHaftaSonu + isResmiTatil ile.
    while (isVergiHaftaSonu(dt) || isResmiTatil(dt)) dt = getNextVergiWorkDay(dt)
    sonOdeme = `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`
  } else {
    // 2.7.238: Diger beyanlarda da son ödeme tarihi hafta sonuna veya resmi
    // tatile denk gelirse takip eden ilk is gunune ertelenir.
    const dte = String(sonOdeme || '').match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/)
    if (dte) {
      let dt = new Date(Number(dte[3]), Number(dte[2]) - 1, Number(dte[1]))
      if (isVergiHaftaSonu(dt) || isResmiTatil(dt)) {
        while (isVergiHaftaSonu(dt) || isResmiTatil(dt)) dt = getNextVergiWorkDay(dt)
        sonOdeme = `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`
      }
    }
  }

  // 2.8.483: KDV1 tahakkuk fişinden DEVREDEN KDV bilgisi (YALNIZ KDV).
  // 0015 - KDV satırında MAHSUP EDİLEN > TAHAKKUK EDEN ise fark sonraki aya
  // devreden KDV'dir; üst yazıda "Aralık ayına devreden kdv tutarınız ... TL ' dir."
  // satırı olarak eklenir. TAHAKKUK EDEN >= MAHSUP EDİLEN ise satır yazılmaz.
  // KDV2 (4017), SGK, Muhtasar ve diğer beyanlarda UYGULANMAZ.
  let devredenKdv = 0
  let devredenAy = ''
  if (String(beyan?.type || '').toLocaleLowerCase('tr') === 'kdv') {
    try {
      const urls = [...new Set(gonderilecek
        .filter(b => b?.url && (b.documentType === 'tahakkuk' || !b.documentType))
        .map(b => b.url))]
      for (const u of urls) {
        const metin = await pdfMetniOku(u)
        if (!metin) continue
        const satir = kdvTahakkukSatiriOku(metin)
        if (!satir) continue
        if (satir.devreden > 0) {
          devredenKdv = satir.devreden
          devredenAy = kdvDevredenAyAdi(month)
        }
        break
      }
    } catch { /* devreden bilgisi opsiyonel — gönderimi engellemez */ }
  }

  const { ad } = tahakkukTuruEtiketi(beyan)
  return {
    beyan,
    gonderilecek,
    tutar,
    sonOdeme,
    turAdi: ad,
    ayAdi: `${AYLAR_TR[month] || ''}${year ? ` ${year}` : ''}`.trim(),
    devredenKdv,
    devredenAy
  }
}

// Toplu (tek seferde) üst yazı:
//   Sayın X,
//   Ağustos 2026 dönemine ait tahakkuklarınız ektedir.
//   • SGK (sigorta) ödemesi: 12.345,67 TL — Son ödeme: 31/08/2026
//   • Muhtasar ödemesi: 3.456,78 TL — Son ödeme: 26/09/2026
//   Toplam ödeme: 15.802,45 TL
// 2.8.465: Belge açıklaması (caption) KISA ve sade: yalnız belge türü.
// Örn. "SGK tahakkuk", "SGK hizmet dökümü", "Bordro", "Muhtasar", "KDV", "KDV2".
// Uzun açıklama / dönem / tutar bilgisi ön yazı mesajında zaten var.
function belgeKisaEtiket(belge) {
  const ad = String(belge?.ad || '').toLocaleLowerCase('tr')
  const tur = String(belge?._beyanTuru || '').toLocaleLowerCase('tr')
  if (/bordro/.test(ad)) return 'Bordro'
  if (/hizmet/.test(ad)) return 'SGK hizmet dökümü'
  if (belge?._sgk || tur.includes('sgk')) return 'SGK tahakkuk'
  if (tur.includes('muhtasar') || /muhtasar/.test(ad)) return 'Muhtasar'
  if (tur === 'kdv2' || /kdv\s*2|kdv2/.test(ad)) return 'KDV2'
  if (tur === 'kdv' || /kdv/.test(ad)) return 'KDV'
  if (/tahakkuk/.test(ad)) return belge?._turAdi || 'Tahakkuk'
  return 'Tahakkuk'
}

function topluTahakkukMesaji({ musteriAd, kalemler }) {
  // 2.8.463: ÖN YAZI ayrı bir WhatsApp mesajı olarak (belgelerden önce) gider.
  // İçerik: Sayın X, bu ayki ödemeleriniz; tür tür tutar + son ödeme + toplam.
  const satirlar = [`Sayın ${musteriAd},`]
  const donemler = [...new Set(kalemler.map(k => k.ayAdi).filter(Boolean))]
  satirlar.push(`${donemler.length ? donemler.join(', ') + ' dönemi ' : ''}bu ayki ödemeleriniz:`)
  satirlar.push('')
  // Ödeme kalemleri YAKIN TARİHTEN UZAĞA sıralanır (son ödeme tarihine göre).
  // Tarihi olmayan kalemler listenin sonunda yer alır.
  const sirali = [...kalemler].sort((a, b) => {
    const fark = odemeTarihiDegeri(a.sonOdeme) - odemeTarihiDegeri(b.sonOdeme)
    if (fark !== 0) return fark
    return String(a.turAdi || '').localeCompare(String(b.turAdi || ''), 'tr')
  })
  let toplam = 0
  for (const k of sirali) {
    const tutar = paraMetni(k.tutar)
    if (tutar) toplam += Number(k.tutar) || 0
    const odeme = k.sonOdeme ? ` — Son ödeme: ${k.sonOdeme}` : ''
    satirlar.push(`• ${k.turAdi}: ${tutar || 'tutar belirtilmedi'}${odeme}`)
    // 2.8.483: Yalnız KDV tahakkukunda devreden KDV satırı (mahsup > tahakkuk eden).
    if (Number(k.devredenKdv) > 0 && k.devredenAy) {
      satirlar.push(`  ${k.devredenAy} ayına devreden kdv tutarınız ${paraMetni(k.devredenKdv)} ' dir.`)
    }
  }
  if (toplam > 0 && kalemler.length > 1) {
    satirlar.push('')
    satirlar.push(`Toplam: ${paraMetni(toplam)}`)
  }
  if (kalemler.some(k => String(k?.beyan?.type || '').toLocaleLowerCase('tr').includes('sgk'))) {
    satirlar.push('')
    satirlar.push('Ekler: Sigorta tahakkuk fişi, hizmet listesi ve bordro dosyaları ektedir.')
  }
  satirlar.push('')
  satirlar.push('Saygılarımızla, MUBİS ERP')
  return satirlar.join('\n')
}

/**
 * Birden fazla beyanın tahakkuklarını TEK SEFERDE gönderir.
 *
 * - Tüm belgeler tek işlemde toplanır (SGK → tahakkuk + hizmet listesi +
 *   bordro; diğerleri → yalnız tahakkuk fişi).
 * - TEK üst yazı: kalem kalem tutar + son ödeme + genel toplam.
 * - Üst yazı yalnız ilk belgeyle gider; sonraki belgeler kısa açıklamayla
 *   gönderilir (böylece müşteri tek bir yazı + tüm PDF'leri alır).
 *
 * kalemler: [{ beyan, tahakkukBelgeleri }]
 */
// 2.8.456: onDurum({ adim, yuzde, belge, i, toplam }) gönderim sırasında
// adım adım ilerlemeyi arayüze bildirir (opsiyonel — eski çağrılar etkilenmez).
export async function tahakkuklariTopluGonder({ client, kalemler = [], onDurum = null }) {
  const ilerleme = (adim, ekstra = {}) => {
    try { onDurum?.({ adim, ...ekstra }) } catch { /* yoksay */ }
  }
  if (!client?.id || !Array.isArray(kalemler) || !kalemler.length) {
    return { ok: false, reason: 'eksik-parametre' }
  }
  ilerleme('Belgeler kontrol ediliyor', { yuzde: 5 })
  const tercih = client?.beyanDurumlari?.tahakkukGonderim || 'whatsapp'
  // Musteri "Gonderim Yok" secmisse hicbir kanaldan gonderim yapma
  if (tercih === 'yok') {
    console.log('[tahakkuk-toplu] atlandi (tercih: gonderim yok):', client.name)
    return { ok: true, tercih, atlandi: true, reason: 'gonderim-yok' }
  }

  const hazir = []
  for (const kalem of kalemler) {
    if (!kalem?.beyan) continue
    let belgeler = Array.isArray(kalem.tahakkukBelgeleri) ? kalem.tahakkukBelgeleri.filter(b => b?.url) : []
    // ONCE GOOGLE DRIVE: bu donem+ture ait tahakkuk belgesi Drive'a yuklu mu?
    // Kuyruktaki belge listesi bos/bayat olabilir; Drive'daki guncel tahakkuk
    // fisi varsa onu kullan (GIB'e baglanmaya gerek kalmaz).
    const yb = kalem.beyan?.belongYear
    const mb = kalem.beyan?.belongMonths?.[0]
    const tur = kalem.beyan?.type
    const sgkMiK = sgkTuruMu(tur)
    // Erişilemeyen (ör. Google Drive bağlantısı kopmuş) belge URL'lerini onar:
    // G: arşivinden yeniden yüklenip Supabase Storage URL'sine geçirilir.
    try {
      const kontrol = await Promise.all(belgeler.map(async b => ({ b, ok: await belgeUrlErisilebilirMi(b.url) })))
      if (kontrol.some(x => !x.ok)) {
        console.warn('[tahakkuk-toplu] erisilemeyen belge var, arsivden onarim deneniyor:', client.name)
        const onarim = await beyanOnayYerelBelgeleriGetir({ client, beyan: kalem.beyan })
        const onarimBelgeleri = Array.isArray(onarim?.tahakkukBelgeleri) ? onarim.tahakkukBelgeleri : []
        if (onarimBelgeleri.length) {
          belgeler = onarimBelgeleri.filter(b => sgkMiK ? b.documentType !== 'beyanname' : b.documentType === 'tahakkuk')
        } else {
          belgeler = kontrol.filter(x => x.ok).map(x => x.b)
        }
      }
    } catch (e) { console.warn('[tahakkuk-toplu] belge onarim hatasi:', e?.message || e) }
    const tahakkukVarMi = belgeler.some(b => b.documentType === 'tahakkuk')
    // 2.8.452: SGK'da tahakkuk bulunsa bile hizmet listesi/bordro eksik
    // olabilir; Drive kayıtlarını HER ZAMAN birleştir.
    if (client?.id && yb != null && mb != null && tur && (sgkMiK || !tahakkukVarMi)) {
      try {
        ilerleme(`${tur}: Google Drive kontrol ediliyor`, { yuzde: 10 })
        const drive = await driveTahakkukBelgeleriGetir(client.id, yb, mb, tur)
        const uygun = drive.belgeler.filter(b => sgkMiK ? b.documentType !== 'beyanname' : b.documentType === 'tahakkuk')
        if (uygun.length) {
          const gorulenU = new Set(belgeler.map(b => b.url))
          const gorulenAd = new Set(belgeler.map(b => String(b.ad || '')))
          for (const b of uygun) {
            const ad = String(b.ad || '')
            if (gorulenU.has(b.url) || gorulenAd.has(ad)) continue
            belgeler.push(b); gorulenU.add(b.url); gorulenAd.add(ad)
          }
          console.log('[tahakkuk-toplu] belgeler Google Drive\'dan alindi:', uygun.map(b => b.ad).join(', '))
        }
      } catch (e) { console.warn('[tahakkuk-toplu] Drive kontrolu atlandi:', e?.message || e) }
    }
    ilerleme(`${tur || 'Beyan'}: tutar ve son ödeme hazırlanıyor`, { yuzde: 15 })
    hazir.push(await tahakkukKalemiHazirla(client, kalem.beyan, belgeler))
  }
  // Belgesi veya tutarı olmayan kalem mesaja girmez
  const anlamli = hazir.filter(h => h.gonderilecek.length > 0 || Number(h.tutar) > 0)
  if (!anlamli.length) {
    console.log('[tahakkuk-toplu] gonderilecek tahakkuk fisi yok:', client.name)
    return { ok: true, tercih, atlandi: true, reason: 'tahakkuk-fisi-yok' }
  }

  // Belgeleri TEK listeye topla (aynı belge iki kalemde olabilir — tekilleştir)
  const belgeler = []
  const gorulen = new Set()
  for (const h of anlamli) {
    for (const b of bordroPdfTercihEt(h.gonderilecek)) {
      if (!b?.url) continue
      const anahtar = `${b.url}|${b.ad || ''}`
      if (gorulen.has(anahtar)) continue
      gorulen.add(anahtar)
      belgeler.push({ ...b, _sgk: sgkTuruMu(h.beyan?.type), _beyanTuru: h.beyan?.type || '', _turAdi: h.turAdi || '' })
    }
  }
  if (!belgeler.length) {
    console.log('[tahakkuk-toplu] gonderilecek belge yok:', client.name)
    return { ok: true, tercih, atlandi: true, reason: 'tahakkuk-fisi-yok' }
  }

  const musteriAd = client.name || client.company || client.shortName || 'Müşterimiz'
  const mesaj = topluTahakkukMesaji({ musteriAd, kalemler: anlamli })
  const toplamTutar = anlamli.reduce((t, h) => t + (Number(h.tutar) || 0), 0)
  const donemMetni = [...new Set(anlamli.map(h => h.ayAdi).filter(Boolean))].join(', ')
  const konu = `${donemMetni ? donemMetni + ' ' : ''}dönemi tahakkukları`
  const beyanTipleri = [...new Set(anlamli.map(h => h.beyan?.type).filter(Boolean))]
  const year = anlamli[0]?.beyan?.belongYear
  const month = anlamli[0]?.beyan?.belongMonths?.[0]

  // 2.8.453: WhatsApp için belgeleri hazırla. SGK PDF'leri görsel tabanlı
  // olarak yeniden üretilir (Türkçe karakter bozulması olan font eşlemesini
  // aşmak için), bordro Excel'i DejaVuSans ile PDF'e çevrilir. E-posta
  // orijinal belgeleri kullanmaya devam eder.
  // 2.8.456: belgeler paralel hazırlanır (her biri indirme + PDF + yükleme
  // yaptığı için tek tek beklemek gönderimi gereksiz yavaşlatıyordu).
  ilerleme('WhatsApp belgeleri hazırlanıyor', { yuzde: 20, toplam: belgeler.length })
  const waHazirBelgeler = await Promise.all(belgeler.map(async (b, i) => {
    const beyan = (anlamli.find(h => sgkTuruMu(h.beyan?.type) === !!b._sgk) || anlamli[0])?.beyan
    return whatsappIcinBelgeHazirla(client, b, beyan, year, month, (adim) => {
      ilerleme(`${b.ad || 'Belge'}: ${adim}`, {
        yuzde: 20 + Math.round(((i + 1) / belgeler.length) * 30),
        belge: b.ad, i: i + 1, toplam: belgeler.length
      })
    })
  }))

  let ayarlar = null
  try { ayarlar = await getSettings() } catch { /* ayarlar okunamadi */ }

  const sonuc = {
    tercih, whatsapp: null, mail: null, hatalar: [],
    belgeSayisi: belgeler.length, kalemSayisi: anlamli.length, tutar: toplamTutar, mesaj,
    sonOdeme: (anlamli.find(h => h.sonOdeme) || {}).sonOdeme || ''
  }

  if (tercih === 'whatsapp' || tercih === 'ikisi') {
    // 2.8.440: ana numara + iletişim kartındaki TÜM WhatsApp numaraları.
    const numaralar = odemeGonderimAdresleri(client, 'whatsapp')
    // 2.8.470: MÜŞTERİ BAZLI WHATSAPP GRUBU. Müşteri kartında grup adı
    // tanımlıysa müşteriye ek olarak aynı ön yazı + tahakkuk PDF'leri gruba
    // da gönderilir (müşteriye normal gönderim devam eder).
    const grupAdi = String(client?.beyanDurumlari?._whatsapp_grup || client?.beyan_durumlari?._whatsapp_grup || '')
      .replace(/\s+/g, ' ').trim()
    // 2.8.471: "sadece" seçiliyse tahakkuk WhatsApp mesajı YALNIZ gruba gider;
    // müşteri numaralarına gönderilmez. "ek" (varsayılan) ise müşteri + grup.
    const grupModu = String(client?.beyanDurumlari?._whatsapp_grup_mod || client?.beyan_durumlari?._whatsapp_grup_mod || 'ek')
    const sadeceGrup = grupModu === 'sadece'
    const hedefler = sadeceGrup
      ? (grupAdi ? [{ grup: grupAdi, etiket: `WhatsApp grup "${grupAdi}"` }] : [])
      : [
          ...numaralar.map(tel => ({ phone: tel, etiket: `WhatsApp ${tel}` })),
          ...(grupAdi ? [{ grup: grupAdi, etiket: `WhatsApp grup "${grupAdi}"` }] : [])
        ]
    sonuc.grup = grupAdi
    sonuc.grupModu = grupModu
    const waBelgeleri = waHazirBelgeler.filter(b => whatsappGonderilebilirBelgeMi(b.ad))
    if (!hedefler.length) {
      sonuc.hatalar.push(sadeceGrup ? 'Sadece gruba gönder seçili ama müşteri kartında WhatsApp grup adı tanımlı değil' : 'WhatsApp/telefon numarasi yok')
    } else if (!waBelgeleri.length) {
      sonuc.hatalar.push('WhatsApp için gönderilebilir PDF belge yok')
    } else {
      const turOzeti = anlamli.map(h => h.turAdi).join(' + ')
      ilerleme(`WhatsApp gönderimi başlıyor (${waBelgeleri.length} belge)`, { yuzde: 50, toplam: waBelgeleri.length })
      for (const hedef of hedefler) {
        // 2.8.463: ÖN YAZI (Sayın X, bu ayki ödemeleriniz: ...) ayrı bir metin
        // mesajı olarak belgelerden ÖNCE gönderilir. Böylece müşteri PDF'leri
        // açmadan tutarları / son ödeme tarihlerini / toplamı görür.
        ilerleme(`${hedef.etiket}: ön yazı gönderiliyor`, { yuzde: 50, toplam: waBelgeleri.length })
        try {
          const onSonuc = await openWhatsAppWeb({
            phone: hedef.phone,
            grup: hedef.grup,
            message: mesaj,
            fallbackOnHelperFailure: false
          })
          if (onSonuc?.ok === false) {
            sonuc.hatalar.push(`${hedef.etiket} ön yazı: ${onSonuc?.not || onSonuc?.reason || 'gonderilemedi'}`)
          }
        } catch (e) { sonuc.hatalar.push(`${hedef.etiket} ön yazı: ${e.message}`) }
        for (let i = 0; i < waBelgeleri.length; i++) {
          const belge = waBelgeleri[i]
          ilerleme(`${hedef.etiket}: ${belge.ad || 'Belge'} gönderiliyor (${i + 1}/${waBelgeleri.length})`, {
            yuzde: 50 + Math.round(((i + 1) / waBelgeleri.length) * 35),
            belge: belge.ad, i: i + 1, toplam: waBelgeleri.length
          })
          // 2.8.465: Ön yazı ayrı gittiği için her belgenin açıklaması yalnız
          // belge türünü söyler (SGK tahakkuk, SGK hizmet dökümü, Bordro, Muhtasar, KDV...).
          const caption = belgeKisaEtiket(belge)
          try {
            const waSonuc = await sendDocumentViaWhatsAppChannel({
              phone: hedef.phone,
              grup: hedef.grup,
              documentUrl: belge.url,
              documentName: belge.ad,
              caption,
              clientId: client.id,
              beyanType: beyanTipleri.join(','),
              year,
              month,
              documentType: belge.documentType,
              settings: ayarlar
            })
            if (!hedef.grup) sonuc.whatsapp = waSonuc
            else sonuc.grupSonuc = waSonuc
            if (waSonuc?.ok === false) {
              sonuc.hatalar.push(`${hedef.etiket}: ${waSonuc?.not || waSonuc?.reason || 'gonderilemedi'}`)
            }
          } catch (e) { sonuc.hatalar.push(`${hedef.etiket}: ${e.message}`) }
        }
      }
    }
  }

  if (tercih === 'mail' || tercih === 'ikisi') {
    if (!client.email) {
      sonuc.hatalar.push('E-posta adresi yok')
    } else {
      try {
        ilerleme('E-posta gönderiliyor', { yuzde: 90 })
        sonuc.mail = await sendEmail({
          toEmail: client.email,
          toName: musteriAd,
          subject: konu,
          message: mesaj,
          documents: belgeler.map(b => ({ url: b.url, name: b.ad })),
          clientId: client.id,
          beyanType: beyanTipleri.join(','),
          year,
          month,
          documentType: 'tahakkuk',
          // 2.8.434: müşteri kartındaki TÜM e-posta adreslerine gönderilir
          tumAdresler: true,
          settings: ayarlar
        })
      } catch (e) { sonuc.hatalar.push(`Mail: ${e.message}`) }
      // 2.8.452: Çoklu alıcıda bazı adresler başarısız olabilir; üst yazı
      // "mail gönderildi" demesin — hatayı görünür kıl.
      for (const h of (sonuc.mail?.hatali || [])) {
        sonuc.hatalar.push(`Mail ${h.adres}: ${h.hata}`)
      }
      // 2.8.473: Kullanıcıya "E-posta gönderildi" bilgisini açıkça ver.
      if (sonuc.mail?.ok !== false && sonuc.hatalar.length === 0) {
        const mailAdresleri = [
          ...(Array.isArray(sonuc.mail?.adresler) ? sonuc.mail.adresler : []),
          ...odemeGonderimAdresleri(client, 'mail')
        ].filter((a, i, arr) => a && arr.indexOf(a) === i)
        sonuc.mailGonderildi = true
        sonuc.mailAdresleri = mailAdresleri
        const adresMetni = mailAdresleri.length ? `: ${mailAdresleri.join(', ')}` : ''
        ilerleme(`E-posta gönderildi${adresMetni}`, { yuzde: 96 })
      }
    }
  }

  console.log('[tahakkuk-toplu]', musteriAd, '| tercih:', tercih, '| kalem:', anlamli.length,
    '| belge:', belgeler.length, '| mail:', sonuc.mailGonderildi ? 'gonderildi' : '-',
    sonuc.hatalar.length ? '| hatalar: ' + sonuc.hatalar.join(' ; ') : '')
  if (sonuc.hatalar.length === 0) {
    const kanal = tercih === 'ikisi' ? 'WhatsApp + E-Posta' : tercih === 'mail' ? 'E-Posta' : 'WhatsApp'
    const ozet = anlamli.map(h => `${h.turAdi} ${paraMetni(h.tutar)}`.trim()).join(', ')
    const mailNotu = sonuc.mailGonderildi ? ' E-posta gönderildi.' : ''
    yardimciTrayBildir('MUBiS - Tahakkuk Gönderimi', `${musteriAd}: ${ozet} tek seferde gönderildi (${kanal}).${mailNotu}`).catch(() => {})
  }
  const basariAdimi = sonuc.hatalar.length === 0
    ? (sonuc.mailGonderildi ? 'Tamamlandı — E-posta gönderildi' : 'Tamamlandı')
    : 'Tamamlandı (bazı adımlar başarısız)'
  ilerleme(basariAdimi, { yuzde: 100, bitti: true })
  return { ok: sonuc.hatalar.length === 0, ...sonuc }
}

// Tek beyan için geriye dönük uyumlu sarmalayıcı (toplu gönderime delege eder).
export async function tahakkuklariGonder({ client, beyan, tahakkukBelgeleri = [], onDurum = null }) {
  if (!client?.id || !tahakkukBelgeleri.length) return { ok: false, reason: 'eksik-parametre' }
  return tahakkuklariTopluGonder({ client, kalemler: [{ beyan, tahakkukBelgeleri }], onDurum })
}
