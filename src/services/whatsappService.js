import { supabase } from '../lib/supabase'
import { getWhatsAppConfig, getSMTPConfig, getSettings } from './settingsService'
import { gibYardimciIs, yardimciIsSunucu, yerelYardimciUygunMu } from '../utils/gibOdemeHelper'
import { createAnnouncementEmailHtml } from '../utils/announcementEmail'

const WHATSAPP_API_VERSION = 'v18.0'

function getWhatsAppApiUrl(phoneNumberId) {
  return `https://graph.facebook.com/${WHATSAPP_API_VERSION}/${phoneNumberId}/messages`
}

function normalizePhone(phone) {
  if (!phone) return ''
  let cleaned = String(phone).replace(/\D/g, '')
  if (cleaned.startsWith('0')) cleaned = cleaned.slice(1)
  if (!cleaned.startsWith('90')) cleaned = '90' + cleaned
  return cleaned
}

// ---- Müşteri iletişim listeleri (TÜM kişiler) -----------------------------
// Müşteri kartında birden fazla kişi/numara ve birden fazla e-posta olabilir.
// WA işaretli (isWhatsapp !== false) tüm numaralara, tüm e-posta adreslerine
// gönderim yapılır. Aynı numara/adres bir kez işlenir.
export function musteriWhatsAppNumaralari(client) {
  if (!client) return []
  const liste = Array.isArray(client.phoneNumbers) ? client.phoneNumbers : []
  const gorulen = new Set()
  const sonuc = []
  const ekle = (phone, name = '') => {
    const anahtar = normalizePhone(phone)
    if (!anahtar || anahtar.length < 12 || gorulen.has(anahtar)) return
    gorulen.add(anahtar)
    sonuc.push({ phone: String(phone || '').trim(), name: String(name || '').trim(), anahtar })
  }
  for (const kisi of liste) {
    if (!kisi || typeof kisi !== 'object') continue
    if (kisi.isWhatsapp === false) continue
    ekle(kisi.phone, kisi.name)
  }
  if (client.phone) ekle(client.phone)
  return sonuc
}

export function musteriEpostaAdresleri(client) {
  if (!client) return []
  const liste = Array.isArray(client.emails) ? client.emails : []
  const gorulen = new Set()
  const sonuc = []
  const ekle = (adres) => {
    const temiz = String(adres || '').trim()
    if (!temiz || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(temiz)) return
    const anahtar = temiz.toLowerCase()
    if (gorulen.has(anahtar)) return
    gorulen.add(anahtar)
    sonuc.push(temiz)
  }
  for (const kayit of liste) {
    if (typeof kayit === 'string') ekle(kayit)
    else if (kayit && typeof kayit === 'object') ekle(kayit.email || kayit.adres)
  }
  if (client.email) ekle(client.email)
  return sonuc
}

// clientId verildiğinde müşteri kartındaki TÜM alıcıları döndürür.
async function musteriIletisim(clientId) {
  if (!clientId) return null
  try {
    const { getClientById } = await import('./clientService')
    const client = await getClientById(clientId)
    if (!client) return null
    return {
      telefonlar: musteriWhatsAppNumaralari(client),
      adresler: musteriEpostaAdresleri(client),
      client
    }
  } catch {
    return null
  }
}

export function getWhatsAppChannel(settings) {
  if (settings?.whatsapp_channel === 'web') return 'web'
  if (settings?.whatsapp_channel === 'masaustu') return 'masaustu'
  return 'api'
}

/**
 * Ayarlardaki kanala gore WhatsApp gonderimi yapar.
 * - api: WhatsApp Business API uzerinden dosya eki ile gonderir.
 * - web: web.whatsapp.com uzerinden link iceren hazir mesaj acar.
 *
 * ÇOKLU ALICI: `clientId` verilirse müşteri kartındaki WA işaretli TÜM
 * numaralara gönderilir (phone ile verilen numara da dahil).
 */
export async function sendDocumentViaWhatsAppChannel(secenekler) {
  const { clientId } = secenekler
  if (clientId && secenekler.tumNumaralar === true) {
    const iletisim = await musteriIletisim(clientId)
    const numaralar = []
    const gorulen = new Set()
    const ekle = (p) => {
      const n = normalizePhone(p)
      if (!n || n.length < 12 || gorulen.has(n)) return
      gorulen.add(n)
      numaralar.push(n)
    }
    if (secenekler.phone) ekle(secenekler.phone)
    for (const k of (iletisim?.telefonlar || [])) ekle(k.phone)
    if (numaralar.length > 1) {
      const basarili = []
      const hatali = []
      let son = null
      for (const n of numaralar) {
        try {
          const r = await sendDocumentViaWhatsAppTek({ ...secenekler, phone: n })
          son = r
          if (r?.ok === false) hatali.push({ phone: n, not: r?.not || r?.reason || 'gönderilemedi' })
          else basarili.push(n)
        } catch (e) {
          hatali.push({ phone: n, not: e?.message || 'gönderilemedi' })
        }
      }
      if (!basarili.length) {
        return { ok: false, coklu: true, gonderilen: [], hatali, not: hatali[0]?.not || 'WhatsApp gönderilemedi.' }
      }
      return { ...(son || {}), ok: true, coklu: true, gonderilen: basarili, hatali }
    }
  }
  return sendDocumentViaWhatsAppTek(secenekler)
}

async function sendDocumentViaWhatsAppTek({
  phone,
  grup = '',
  documentUrl,
  documentName,
  caption,
  clientId,
  beyanType,
  year,
  month,
  documentType,
  settings = null
}) {
  const grupAdi = String(grup || '').replace(/\s+/g, ' ').trim()
  const hedefLog = grupAdi ? `grup:${grupAdi}` : normalizePhone(phone)
  const channel = grupAdi ? 'web' : getWhatsAppChannel(settings)

  // 2.7.172: WINDOWS WHATSAPP UYGULAMASI — whatsapp:// derin baglantisiyla
  // masastu programdan otomatik gonderim (yardimci program >= 2.7.172).
  // Yardimci yok / uygulama acilmadiysa tarayici WhatsApp Web'e duser.
  if (channel === 'masaustu') {
    try {
      const res = await gibYardimciIs('whatsapp-desktop-gonder', {
        telefon: normalizePhone(phone),
        mesaj: [caption || 'Merhaba, dosyaniz asagidaki linktedir:', documentUrl].filter(Boolean).join('\n')
      })
      if (res?.ok) {
        await logSend({
          clientId, beyanType, year, month, documentType,
          channel: 'whatsapp_desktop',
          target: hedefLog,
          status: 'sent',
          messageId: ''
        })
        return { ...res, channel: 'whatsapp_desktop' }
      }
      console.warn('[whatsapp-desktop] yardimci gonderemedi, WhatsApp Web yedegine geciliyor:', res?.reason)
    } catch (e) { /* yardimci hic yok - asagida eski yontem */ }
    return openWhatsAppWeb({ phone, message: [caption || 'Merhaba, dosyaniz asagidaki linktedir:', documentUrl].filter(Boolean).join('\n') })
  }

  if (channel === 'web') {
    const aciklama = caption || 'Merhaba, dosyaniz ektedir.'
    let result = null

    if (documentUrl) {
      // 2.8.450 KRİTİK: PDF gönderilemediğinde SESSİZCE linke düşmek YASAK.
      // Eskiden linke düşüp durumu yine "sent" yazıyordu; müşteriye PDF değil
      // link gidiyor, ekranda "gönderildi" görünüyordu. Artık:
      //   1) Belge olarak gönderilir,
      //   2) geçici/teknik bir nedenle başarısızsa BİR KEZ daha denenir,
      //   3) yine olmazsa ok:false + net mesaj döner (durum "failed" yazılır).
      // Belge gerçekten yoksa (404/410) hemen net hata ver — boşa denemeyiz.
      let belgeYok = false
      try {
        const h = await fetch(documentUrl, { method: 'HEAD' })
        if (h.status === 404 || h.status === 410) belgeYok = true
      } catch { /* HEAD desteklenmiyorsa devam */ }
      if (belgeYok) {
        const sonucEksik = {
          ok: false, channel: 'whatsapp_web', otomatik: false, belge: false, linkYedek: false,
          reason: 'dosya-yok', not: "Belge sunucuda bulunamadı (404). PDF yüklenmemiş olabilir; gönderim yapılmadı."
        }
        await logSend({
          clientId, beyanType, year, month, documentType,
          channel: 'whatsapp_web', target: hedefLog, status: 'failed',
          errorMessage: sonucEksik.not, messageId: ''
        })
        return sonucEksik
      }
      const belge = { url: documentUrl, ad: documentName || 'belge.pdf' }
      // VPS (veya secili makine) disinda yerel tarayicida WhatsApp ACMA:
      // VPS'e ulasilamazsa net hata don, bilgisayarda WhatsApp Web acma.
      result = await openWhatsAppWeb({ phone, grup: grupAdi, message: aciklama, dosya: belge, fallbackOnHelperFailure: false })
      if (result?.ok === false) {
        const neden = String(result.reason || result.not || '')
        const gecici = /dosya-indirilemedi|dosya-yuklenemedi|zaman-asimi|timeout|yuklenemedi|baglanti|sayfasi kapatildi|sayfa kapandi|VPS_IS_BULUNAMADI|is-bulunamadi|crash|target closed/i.test(neden)
        if (gecici) {
          // Gecici yardimci sekme/sunucu hatasi: birkac saniye bekleyip bir kez
          // daha dene (VPS yardimcisi yeniden acilirken is kaydi kaybolabilir).
          for (let deneme = 1; deneme <= 2 && result?.ok === false; deneme++) {
            console.warn(`[whatsapp-web] belge gonderilemedi, ${deneme}. tekrar deneniyor:`, neden)
            await new Promise(r => setTimeout(r, 2500 * deneme))
            const tekrar = await openWhatsAppWeb({ phone, grup: grupAdi, message: aciklama, dosya: belge, fallbackOnHelperFailure: false })
            if (tekrar?.ok !== false) { result = tekrar; break }
            const yeniNeden = String(tekrar?.reason || tekrar?.not || '')
            if (!/sayfasi kapatildi|sayfa kapandi|VPS_IS_BULUNAMADI|is-bulunamadi|target closed/i.test(yeniNeden)) { result = tekrar; break }
          }
        }
      }
      if (result?.ok === false) {
        const neden = String(result.reason || result.not || '').trim()
        result = {
          ...result,
          ok: false,
          belge: false,
          linkYedek: false,
          not: `Belge WhatsApp'tan gönderilemedi${neden ? ` (${neden})` : ''}. Yardımcı programı güncelleyin (2.8.440+) ve tekrar deneyin. Link gönderilmedi.`
        }
      }
    } else {
      result = await openWhatsAppWeb({ phone, grup: grupAdi, message: aciklama, fallbackOnHelperFailure: false })
    }

    const basarili = result?.ok !== false
    await logSend({
      clientId,
      beyanType,
      year,
      month,
      documentType,
      channel: 'whatsapp_web',
      target: hedefLog,
      status: basarili ? (result?.otomatik ? 'sent' : 'pending') : 'failed',
      errorMessage: basarili ? '' : (result?.not || result?.reason || 'WhatsApp Web gonderimi yapilamadi'),
      messageId: ''
    })

    return { ...result, channel: 'whatsapp_web' }
  }

  return sendDocumentToWhatsApp({
    phone,
    documentUrl,
    documentName,
    caption,
    clientId,
    beyanType,
    year,
    month,
    documentType,
    settings
  })
}

/**
 * WhatsApp'a PDF dosyasi gonderir.
 * Ayarlar Settings sayfasindan veya ortam degiskenlerinden okunur.
 */
export async function sendDocumentToWhatsApp({
  phone,
  documentUrl,
  documentName,
  caption,
  clientId,
  beyanType,
  year,
  month,
  documentType,
  settings = null
}) {
  const config = getWhatsAppConfig(settings)
  const phoneNumberId = config.phoneNumberId
  const accessToken = config.accessToken

  const to = normalizePhone(phone)
  if (!to) throw new Error('Gecerli telefon numarasi bulunamadi')
  if (!phoneNumberId || !accessToken) {
    throw new Error('WhatsApp API ayarlari eksik. Lutfen Ayarlar > Iletisim kismindan girin.')
  }

  let mediaId = null
  try {
    const mediaFormData = new FormData()
    const response = await fetch(documentUrl)
    if (!response.ok) throw new Error('PDF dosyasi indirilemedi')
    const blob = await response.blob()
    mediaFormData.append('file', blob, documentName || 'beyanname.pdf')
    mediaFormData.append('messaging_product', 'whatsapp')

    const mediaUploadRes = await fetch(`https://graph.facebook.com/${WHATSAPP_API_VERSION}/${phoneNumberId}/media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: mediaFormData
    })
    const mediaData = await mediaUploadRes.json()
    if (!mediaUploadRes.ok) throw new Error(mediaData.error?.message || 'Media upload hatasi')
    mediaId = mediaData.id

    const messageBody = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'document',
      document: {
        id: mediaId,
        caption: caption || 'Beyanname/Tahakkuk dosyaniz ektedir.',
        filename: documentName || 'beyanname.pdf'
      }
    }

    const sendRes = await fetch(getWhatsAppApiUrl(phoneNumberId), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(messageBody)
    })
    const sendData = await sendRes.json()
    if (!sendRes.ok) throw new Error(sendData.error?.message || 'WhatsApp mesaj gonderim hatasi')

    await logSend({
      clientId,
      beyanType,
      year,
      month,
      documentType,
      channel: 'whatsapp',
      target: to,
      status: 'sent',
      messageId: sendData.messages?.[0]?.id || ''
    })

    return sendData
  } catch (err) {
    await logSend({
      clientId,
      beyanType,
      year,
      month,
      documentType,
      channel: 'whatsapp',
      target: to,
      status: 'failed',
      errorMessage: err.message
    })
    throw err
  }
}

/**
 * Kendi /api/send-email endpoint'imiz uzerinden mail gonderir.
 *
 * ÇOKLU ALICI: `tumAdresler: true` + `clientId` verilirse müşteri kartındaki
 * TÜM e-posta adreslerine gönderilir (toEmail de dahil, tekrarlar ayıklanır).
 */
export async function sendEmail(secenekler) {
  const { clientId } = secenekler
  // Alıcı listesi: verilen adres(ler) + müşteri kartındaki tüm adresler
  const verilen = []
  const kaynak = secenekler.toEmail
  if (Array.isArray(kaynak)) verilen.push(...kaynak)
  else if (kaynak) verilen.push(kaynak)
  let adresler = []
  // tumAdresler: çağıran taraf zaten adres adres döngü kurmuyorsa true verilir.
  // Böylece müşteri kartındaki TÜM e-postalara tek çağrıda gönderilir ve
  // dış döngüyle birlikte kullanıldığında mükerrer gönderim olmaz.
  if (clientId && secenekler.tumAdresler === true) {
    const iletisim = await musteriIletisim(clientId)
    if (iletisim) adresler = iletisim.adresler
  }
  const birlesik = []
  const gorulen = new Set()
  for (const adres of [...verilen, ...adresler]) {
    const temiz = String(adres || '').trim()
    if (!temiz || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(temiz)) continue
    const anahtar = temiz.toLowerCase()
    if (gorulen.has(anahtar)) continue
    gorulen.add(anahtar)
    birlesik.push(temiz)
  }
  if (!birlesik.length) throw new Error('E-posta adresi bulunamadı.')
  if (birlesik.length === 1) return sendEmailTek({ ...secenekler, toEmail: birlesik[0] })

  // Birden fazla alıcı: her birine ayrı ayrı gönder
  const sonuclar = []
  const hatalar = []
  for (const adres of birlesik) {
    try {
      sonuclar.push({ adres, sonuc: await sendEmailTek({ ...secenekler, toEmail: adres }) })
    } catch (e) {
      hatalar.push({ adres, hata: e?.message || 'gönderilemedi' })
    }
  }
  if (!sonuclar.length) throw new Error(hatalar[0]?.hata || 'E-posta gönderilemedi.')
  // 2.8.452: Kısmi başarı "tam gönderildi" sayılmasın. Bir alıcı even
  // başarısızsa ok=false döner ve hatalar listesi çağırana iletilir.
  return {
    ok: hatalar.length === 0,
    channel: sonuclar[0].sonuc?.channel,
    adresler: sonuclar.map(s => s.adres),
    hatali: hatalar,
    coklu: true
  }
}

async function sendEmailTek({
  toEmail,
  toName,
  subject,
  message,
  documentUrl,
  documents,
  clientId,
  beyanType,
  year,
  month,
  documentType,
  settings = null,
  emailStyle = null,
  fallbackOnHelperFailure = true
}) {
  // Ayarlar parametre gelmediyse veya eksikse ayarlardan yukle
  let smtpSettings = settings
  let config = getSMTPConfig(smtpSettings)
  if (!config.host || !config.user || !config.pass) {
    try { smtpSettings = await getSettings() } catch { /* ayarlar okunamadi */ }
    config = getSMTPConfig(smtpSettings)
  }
  if (!config.host || !config.user || !config.pass) {
    throw new Error('SMTP ayarlari eksik. Lutfen Ayarlar > Iletisim kismindan girin.')
  }

  // 2.8.471 KRITIK: Ek URL'leri MUTLAK olmali. `beyan_durumlari` icindeki
  // tahakkuk URL'leri goreli (/api/drive-dosya?id=...). VPS/Cloudflare
  // yardimcisi goreli URL'i fetch edemiyor, hata sessizce yutulup mail
  // EKSIZ gonderiliyor ve "gonderildi" yaziliyordu (TURAN OTO Kasim 2026).
  const mutlakUrl = (ham) => {
    const u = String(ham || '').trim()
    if (!u) return ''
    if (/^https?:\/\//i.test(u)) return u
    const taban = (typeof window !== 'undefined' && window.location?.origin)
      ? window.location.origin
      : 'https://mubiserp.com'
    return `${taban}${u.startsWith('/') ? '' : '/'}${u}`
  }
  const eklenecekBelgeler = (Array.isArray(documents) && documents.length
    ? documents
    : (documentUrl ? [{ url: documentUrl, name: documentType === 'tahakkuk' ? 'tahakkuk.pdf' : 'belge.pdf' }] : []))
    .filter(d => d && d.url)
    .map(d => ({ ...d, url: mutlakUrl(d.url) }))

  // 2.7.171: ONCE LOKAL YARDIMCI — Cloudflare Workers raw SMTP acamadigi
  // icin e-posta nodemailer'la lokal yardimci programdan gider (PDF ekleri
  // URL'den indirilip eklenir). Yardimci yoksa eski /api/send-email yolu
  // denenir; o da yoksa hatanin kendisi yukariya firlatilir (sessiz
  // basarisizlik olmasin).
  try {
    const res = await gibYardimciIs('mail-gonder', {
      host: config.host,
      port: config.port,
      secure: config.secure !== false,
      user: config.user,
      pass: config.pass,
      from: config.from || config.user,
      to: toEmail,
      toName,
      subject,
      mesaj: message,
      html: emailStyle === 'announcement' ? createAnnouncementEmailHtml({ subject, message }) : undefined,
      documents: eklenecekBelgeler
    }, 120000, fallbackOnHelperFailure ? {} : { yerelYedek: false })
    if (res?.ok) {
      // 2.8.471: Istenen eklerden biri bile indirilemediyse "gonderildi" deme;
      // /api/send-email yedegine dus (oradan da olmazsa hata yukari cikar).
      if (Number(res.ekHata) > 0) {
        throw new Error(`Mail eklerinin ${res.ekHata} tanesi indirilemedi`)
      }
      await logSend({
        clientId,
        beyanType,
        year,
        month,
        documentType,
        channel: 'email',
        target: toEmail,
        status: 'sent',
        messageId: res.messageId || ''
      })
      return { ok: true, channel: 'yardimci', ekAdet: res.ekAdet, messageId: res.messageId || '' }
    }
    throw new Error(res?.error || res?.reason || 'Yardimci program mail gonderemedi')
  } catch (yardimciHatasi) {
    if (!fallbackOnHelperFailure) throw new Error(`E-posta gönderimi doğrulanamadı; tekrar göndermeden önce kontrol edin: ${yardimciHatasi.message}`)
    console.warn('[send-email] yardimci yolu basarisiz, /api/send-email denenir:', yardimciHatasi.message)
  }

  const body = {
    toEmail,
    toName,
    subject,
    message,
    emailStyle,
    documentUrl: eklenecekBelgeler[0]?.url || mutlakUrl(documentUrl),
    documents: eklenecekBelgeler,
    clientId,
    beyanType,
    year,
    month,
    documentType
  }

  try {
    const res = await fetch('/api/send-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || 'Email gonderilemedi')

    await logSend({
      clientId,
      beyanType,
      year,
      month,
      documentType,
      channel: 'email',
      target: toEmail,
      status: 'sent',
      messageId: data?.messageId || ''
    })

    return data
  } catch (err) {
    await logSend({
      clientId,
      beyanType,
      year,
      month,
      documentType,
      channel: 'email',
      target: toEmail,
      status: 'failed',
      errorMessage: err.message
    })
    throw err
  }
}

/**
 * Gonderim logu kaydeder.
 */
// 2.8.388: Loglama duzeltmesi. `whatsapp_logs.phone` alani yalnizca
// channel === 'whatsapp' iken dolduruluyordu; WhatsApp Web ve masaustu
// gonderimlerinde (whatsapp_web / whatsapp_desktop) telefon BOS kaliyor,
// bu yuzden "kime gitti" bilgisi kaydedilmiyordu. Artik whatsapp ile
// baslayan TUM kanallarda hedef telefon yazilir.
async function logSend({
  clientId,
  beyanType,
  year,
  month,
  documentType,
  channel,
  target,
  status,
  messageId = '',
  errorMessage = ''
}) {
  const whatsappKanali = String(channel || '').startsWith('whatsapp')
  try {
    const { error } = await supabase.from('whatsapp_logs').insert({
      client_id: clientId || null,
      beyan_type: beyanType || '',
      year: year || null,
      month: month || null,
      document_type: documentType || 'beyanname',
      phone: whatsappKanali ? (target || '') : '',
      email: channel === 'email' ? (target || '') : '',
      channel,
      message_id: messageId || '',
      status,
      error_message: errorMessage || '',
      sent_at: new Date().toISOString()
    })
    if (error) console.error('Gonderim log kayit hatasi:', error)
  } catch (logErr) {
    console.error('Gonderim log kayit hatasi:', logErr)
  }
}

/**
 * Kullanicinin kendi WhatsApp Web / masaustu uygulamasi uzerinden gonderim yapmasini saglar.
 * Yardimci program (gib-yardimci >= 2.6.6) calisiyorsa tam otomatik gonderim yapar:
 * web.whatsapp.com'da sohbeti acar, mesaji yazar ve GONDER tusuna otomatik basar.
 * Yardimci yoksa eski davranis: tarayicida hazir mesaj acilir, gonderi kullanici basar.
 * Otomatik PDF eklenemez; sadece metin ve link gonderilir.
 */
export async function openWhatsAppWeb({ phone, message, kaynak = null, fallbackOnHelperFailure = true, clientId = null, tumNumaralar = false, dosya = null, grup = '' }) {
  const mesaj = message || ''
  // 2.8.470: Müşteri bazlı WhatsApp grubuna gönderim. `grup` verilirse
  // müşteri numaralarına ek olarak (veya yerine) grup sohbetine gider.
  if (grup) {
    return openWhatsAppWebTek({ phone, grup, message: mesaj, kaynak, fallbackOnHelperFailure, dosya })
  }

  // ÇOKLU ALICI: tumNumaralar + clientId verilirse müşteri kartındaki WA
  // işaretli TÜM numaralara gönderilir (phone ile verilen numara da dahil).
  // Dışarıda numara numara döngü kuruluyorsa bu bayrak KULLANILMAZ (mükerrer
  // gönderim olmasın).
  if (clientId && tumNumaralar === true) {
    const iletisim = await musteriIletisim(clientId)
    const numaralar = []
    const gorulen = new Set()
    const ekle = (p) => {
      const n = normalizePhone(p)
      if (!n || n.length < 12 || gorulen.has(n)) return
      gorulen.add(n)
      numaralar.push(n)
    }
    if (phone) ekle(phone)
    for (const k of (iletisim?.telefonlar || [])) ekle(k.phone)
    if (!numaralar.length) throw new Error('Gecerli telefon numarasi bulunamadi')
    if (numaralar.length === 1) {
      return openWhatsAppWebTek({ phone: numaralar[0], message: mesaj, kaynak, fallbackOnHelperFailure, dosya })
    }
    const basarili = []
    const hatali = []
    for (const n of numaralar) {
      try {
        const r = await openWhatsAppWebTek({ phone: n, message: mesaj, kaynak, fallbackOnHelperFailure, dosya })
        if (r?.ok === false) hatali.push({ phone: n, not: r?.not || r?.reason || 'gönderilemedi' })
        else basarili.push(n)
      } catch (e) {
        hatali.push({ phone: n, not: e?.message || 'gönderilemedi' })
      }
    }
    if (!basarili.length) {
      return { ok: false, channel: 'whatsapp_web', otomatik: false, coklu: true, gonderilen: [], hatali, not: hatali[0]?.not || 'WhatsApp gönderilemedi.' }
    }
    return { ok: true, channel: 'whatsapp_web', otomatik: true, coklu: true, gonderilen: basarili, hatali }
  }

  return openWhatsAppWebTek({ phone, message: mesaj, kaynak, fallbackOnHelperFailure, dosya })
}

async function openWhatsAppWebTek({ phone, grup = '', message, kaynak = null, fallbackOnHelperFailure = true, dosya = null }) {
  const grupAdi = String(grup || '').replace(/\s+/g, ' ').trim()
  const to = grupAdi ? '' : normalizePhone(phone)
  if (!to && !grupAdi) throw new Error('Gecerli telefon numarasi veya grup adi bulunamadi')
  const mesaj = message || ''

  // 2.8.35: Gonderim makinesi secimi (Ayarlar > Iletisim > WhatsApp Web):
  // 'vps'    -> Istanbul sunucusundaki yardimci (ofis kapali olsa da calisir)
  // 'yerel'  -> bu bilgisayardaki yardimci program
  // kaynak verilmezse app_settings.whatsapp_web_kaynak okunur (varsayilan vps).
  let hedefKaynak = kaynak
  if (hedefKaynak !== 'vps' && hedefKaynak !== 'yerel') {
    try {
      const s = await getSettings()
      hedefKaynak = s?.whatsapp_web_kaynak === 'yerel' ? 'yerel' : 'vps'
    } catch { hedefKaynak = 'vps' }
  }
  // Yerel yardimci seçili ama kurulu değilse otomatik VPS'e düş (telefon/bilgisayar fark etmez).
  if (hedefKaynak === 'yerel') {
    const yerelVar = await yerelYardimciUygunMu().catch(() => false)
    if (!yerelVar) hedefKaynak = 'vps'
  }

  // 1) Yardimci program varsa tam otomatik gonderim (GONDER tusuna otomatik basar)
  let yardimciHata = ''
  let yardimciSonuc = null
  // 2.8.440: dosya verildiyse yardimci belge olarak gonderir (5 dk zaman asimi).
  // KRITIK: Yardimci (ozellikle VPS'teki Node sureci) goreli URL'i (/api/drive-dosya...)
  // cozemez — fetch hatasi verir ("dosya-indirilemedi"). Bu yuzden adres her
  // zaman mutlak URL olarak gonderilir.
  const mutlakBelgeUrl = (ham) => {
    const u = String(ham || '').trim()
    if (!u) return ''
    if (/^https?:\/\//i.test(u)) return u
    const taban = (typeof window !== 'undefined' && window.location?.origin)
      ? window.location.origin
      : 'https://mubiserp.com'
    return `${taban}${u.startsWith('/') ? '' : '/'}${u}`
  }
  const dosyaParam = dosya && (dosya.url || dosya.yol)
    ? (dosya.yol && !dosya.url
        ? { yol: dosya.yol, ad: dosya.ad || dosya.name || 'belge.pdf' }
        : { url: mutlakBelgeUrl(dosya.url), ad: dosya.ad || dosya.name || 'belge.pdf' })
    : null
  const zamanAsimi = dosyaParam ? 5 * 60 * 1000 : 3 * 60 * 1000
  try {
    const gonder = hedefKaynak === 'vps'
      ? (p) => yardimciIsSunucu('whatsapp-web-gonder', p, zamanAsimi, undefined, fallbackOnHelperFailure ? {} : { yerelYedek: false })
      : (p) => gibYardimciIs('whatsapp-web-gonder', p, zamanAsimi, fallbackOnHelperFailure ? {} : { yerelYedek: false })
    const hedefParam = grupAdi ? { grup: grupAdi } : { telefon: to }
    const res = await gonder(dosyaParam ? { ...hedefParam, mesaj, dosya: dosyaParam } : { ...hedefParam, mesaj })
    yardimciSonuc = res
    if (res?.ok) {
      // 2.8.394: teslim durumu (gonderildi/iletildi/okundu) arayuze tasinir.
      return {
        ok: true,
        channel: 'whatsapp_web',
        otomatik: true,
        kaynak: hedefKaynak,
        grup: grupAdi || res.grup || '',
        teslimDurumu: res.teslimDurumu || 'gonderildi',
        teslimIkonlari: res.teslimIkonlari || '',
        belge: !!res.belge,
        dosya: res.dosya || dosyaParam?.ad || ''
      }
    }
    // 2.8.440: Eski yardimci surumu "dosya" parametresini bilmiyorsa metin
    // gonderir (belge gitmez). Bu durumu ayirt edip cagirana bildir.
    if (dosyaParam && /dosya-tur-desteklenmiyor|dosya-indirilemedi|dosya-yuklenemedi|dosya-gonderilemedi|dosya-boyut-asildi/.test(String(res?.reason || ''))) {
      return {
        ok: false,
        channel: 'whatsapp_web',
        otomatik: false,
        kaynak: hedefKaynak,
        reason: res?.reason || 'dosya-gonderilemedi',
        not: res?.not || 'Belge WhatsApp uzerinden gonderilemedi. Yardimci programi guncelleyin (2.8.440+).'
      }
    }
    // QR girisi gerekli: yardimci Chrome penceresi acik; fallback YAPILMAZ
    // (wa.me sekmesi acmak kullaniciyi iki pencereyle basbasa birakir)
    if (res?.reason === 'giris-gerekli') {
      return {
        ok: false,
        channel: 'whatsapp_web',
        otomatik: false,
        kaynak: hedefKaynak,
        reason: 'giris-gerekli',
        not: res.not || (hedefKaynak === 'vps'
          ? "Sunucudaki WhatsApp oturumu yok. Ayarlar > Iletisim bolumundeki 'QR Kodu Göster' ile QR kodu okutun."
          : "Yardimci programin Chrome penceresinde WhatsApp'a bir kez QR ile giris yapin; sonraki gonderimler otomatik olacak.")
      }
    }
    yardimciHata = res?.reason || res?.error || ''
  } catch (e) { yardimciHata = e?.message || '' }

  // 2.8.37: VPS seciliyken yerel tarayicida WhatsApp ACMA. Kullanici acikca
  // "Sunucu (VPS)" sectiyse gonderim orada yapilmalidir; hata varsa net mesaj
  // ver. (Eskiden sessizce wa.me sekmesi aciliyor, "yerel WhatsApp acildi"
  // goruntusune yol aciyordu.)
  if (hedefKaynak === 'vps') {
    // QR/giris gerekli ise fallback YAPMA (VPS Chrome'da taranmasi gerekir)
    if (yardimciSonuc?.reason === 'giris-gerekli') {
      return {
        ok: false,
        channel: 'whatsapp_web',
        otomatik: false,
        kaynak: 'vps',
        reason: 'giris-gerekli',
        not: yardimciSonuc.not || "Sunucudaki WhatsApp oturumu yok. Ayarlar > İletişim bölümündeki 'QR Kodu Göster' ile QR kodu okutun."
      }
    }
    // 2.8.370: Yardimci net bir neden dondurduyse (gecersiz numara / gonderim
    // dogrulanamadi) onu AYNEN kullaniciya goster; genel "dogrulanamadi"
    // mesajina cevirme.
    if (yardimciSonuc?.not) {
      return {
        ok: false,
        channel: 'whatsapp_web',
        otomatik: false,
        kaynak: 'vps',
        reason: yardimciSonuc.reason || yardimciHata || 'gonderim-dogrulanamadi',
        not: yardimciSonuc.not
      }
    }
    // VPS kaynaklı seçiliyken tarayıcıda wa.me açma: otomatik gönderim
    // başarısız olsa bile kullanıcıyı istemsiz WhatsApp sekmesiyle baş başa
    // bırakma. Sadece net hata mesajı ver; VPS WhatsApp oturumu kontrol edilsin.
    return {
      ok: false,
      channel: 'whatsapp_web',
      otomatik: false,
      kaynak: 'vps',
      reason: yardimciHata || 'gonderim-dogrulanamadi',
      not: 'Sunucu (VPS) üzerinden gönderim doğrulanamadı (' + (yardimciHata || 'bilinmeyen hata') + '). Sunucudaki WhatsApp oturumunu (QR) kontrol edin; tarayıcıda WhatsApp açılmadı.'
    }
  }

  // 2) Yedek: VPS kaynaklı seçiliyse tarayıcıda WhatsApp AÇMA (kullanıcı istemsiz
  // sekme açılmasını istemiyor). Yerel seçiliyse de tarayıcıda açma; sadece hata.
  if (yardimciSonuc?.not) {
    return {
      ok: false,
      channel: 'whatsapp_web',
      otomatik: false,
      kaynak: hedefKaynak,
      reason: yardimciSonuc.reason || yardimciHata || 'gonderim-yapilamadi',
      not: yardimciSonuc.not
    }
  }
  return { ok: false, channel: 'whatsapp_web', otomatik: false, kaynak: hedefKaynak, reason: yardimciHata || 'gonderim-yapilamadi', not: 'Otomatik gönderim yapılamadı (' + (yardimciHata || 'bilinmeyen hata') + '). Yardımcı programı (VPS/yerel) kontrol edin.' }
}

/**
 * 2.8.470: VPS WhatsApp Web'deki sohbet/grup listesini getirir.
 * Müşteri kartına grup adı eşlerken otomatik tamamlama için kullanılır.
 */
export async function vpsWhatsAppSohbetleri(arama = '') {
  try {
    const res = await yardimciIsSunucu('whatsapp-web-sohbetler', { arama }, 60 * 1000)
    if (!res?.ok) return []
    return Array.isArray(res.sohbetler) ? res.sohbetler : []
  } catch { return [] }
}

/**
 * WhatsApp Web oturum durumu / QR goruntusu getirir.
 * kaynak: 'vps' | 'yerel'
 * Donus: { ok, girisVar, goruntu?, not }
 */
export async function whatsappWebDurum({ kaynak = 'vps', qr = false } = {}) {
  const isAdi = qr ? 'whatsapp-web-qr' : 'whatsapp-web-durum'
  const gonder = kaynak === 'vps'
    ? (p) => yardimciIsSunucu(isAdi, p, 2 * 60 * 1000)
    : (p) => gibYardimciIs(isAdi, p, 2 * 60 * 1000)
  try {
    const res = await gonder({})
    if (!res?.ok) {
      return { ok: false, hata: res?.reason || res?.error || 'Yardimci yanit vermedi' }
    }
    return { ok: true, girisVar: !!res.girisVar, goruntu: res.goruntu || '', not: res.not || '' }
  } catch (e) {
    return { ok: false, hata: e?.message || 'Baglanti kurulamadi' }
  }
}

/**
 * Gonderim logu kaydeder (WhatsApp Web icin manuel gonderim varsayilir).
 */
export async function logWhatsAppWebSend({
  clientId,
  beyanType,
  year,
  month,
  documentType,
  target,
  status = 'pending',
  errorMessage = ''
}) {
  await logSend({
    clientId,
    beyanType,
    year,
    month,
    documentType,
    channel: 'whatsapp',
    target,
    status,
    errorMessage
  })
}

/**
 * Secili evraklarin linklerini iceren mesaji WhatsApp'tan gonderir.
 * Ayarlardaki kanala gore:
 * - api: WhatsApp Business API uzerinden text mesaji olarak gonderir.
 * - web: web.whatsapp.com uzerinden hazir mesaj acar.
 */
export async function sendShareDocumentsViaWhatsApp({ phone, message, settings = null, fallbackOnHelperFailure = true }) {
  const channel = getWhatsAppChannel(settings)

  if (channel === 'web') {
    return openWhatsAppWeb({ phone, message, fallbackOnHelperFailure })
  }

  const to = normalizePhone(phone)
  if (!to) throw new Error('Gecerli telefon numarasi bulunamadi')

  if (channel === 'masaustu') {
    const result = await gibYardimciIs('whatsapp-desktop-gonder', { telefon: to, mesaj: message }, 10 * 60 * 1000, fallbackOnHelperFailure ? {} : { yerelYedek: false })
    if (result?.ok !== true || result?.gonderildi !== true) {
      throw new Error(result?.not || result?.reason || 'WhatsApp masaüstü gönderimi doğrulanamadı')
    }
    return result
  }

  const config = getWhatsAppConfig(settings)
  if (!config.phoneNumberId || !config.accessToken) {
    throw new Error('WhatsApp API ayarlari eksik')
  }

  const body = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'text',
    text: { body: message }
  }

  const res = await fetch(getWhatsAppApiUrl(config.phoneNumberId), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.error) {
    const msg = data.error?.message || data.error?.error_user_msg || 'WhatsApp mesaji gonderilemedi'
    throw new Error(msg)
  }
  if (!data.messages?.[0]?.id) throw new Error('WhatsApp API mesajı kabul ettiğini doğrulamadı')
  return data
}

/**
 * Onayli mesaj sablonu ile text mesaj gonder (alternatif, test icin)
 */
export async function sendTemplateMessage({ phone, templateParams = [], settings = null }) {
  const config = getWhatsAppConfig(settings)
  if (!config.phoneNumberId || !config.accessToken) {
    throw new Error('WhatsApp API ayarlari eksik')
  }

  const to = normalizePhone(phone)
  if (!to) throw new Error('Gecerli telefon numarasi bulunamadi')

  const body = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'template',
    template: {
      name: config.templateName,
      language: { code: 'tr' },
      components: templateParams.length
        ? [{ type: 'body', parameters: templateParams.map(p => ({ type: 'text', text: String(p) })) }]
        : undefined
    }
  }

  const res = await fetch(getWhatsAppApiUrl(config.phoneNumberId), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error?.message || 'Sablon mesaj gonderilemedi')
  return data
}

// UNIQUE_MARKER_12345
