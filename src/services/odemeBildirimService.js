import { supabase } from '../lib/supabase'
import { getSettings, getAppSetting, setAppSetting, deleteAppSetting, listAppSettings } from './settingsService'
import { getMyOfficeId } from './officeService'
import { sendEmail, sendShareDocumentsViaWhatsApp, sendDocumentViaWhatsAppChannel, getWhatsAppChannel } from './whatsappService'
import { odemeGonderimAdresleri } from '../utils/odemeGonderimKuyrugu'
import { ODEME_IMZA, bugunEtiketi, esmmOdemeOzeti, esmmTaslakPayload, faturaAciklamasi, kapsananAylar, odemeBilgiMesaji } from '../utils/odemeBildirimMetni'
import { tahsilEdildi } from '../utils/muhasebeUcretleri'
import { adresSadele, ilceTahmini, sahisMi, vergiKimligi } from '../utils/mukellefKimlik'

// Ödeme kaydı sonrası otomatik bilgilendirme (WhatsApp / Mail) ve e-SMM
// fatura taslağı hazırlama işlemleri.
//
// - Mesajlar WhatsApp üzerinden gönderilir; Mail gönderimi toplu bildirim
//   ekranından yapılır ve ikisi de aynı log tablosunda (whatsapp_logs) tutulur.
// - Fatura taslağı e-Fatura/e-Arşiv/e-SMM kesim ekranının kullandığı
//   `efatura_kesim_draft_<clientId>_<ts>` kaydıyla aynı biçimde saklanır.

export { ODEME_IMZA, bugunEtiketi, faturaAciklamasi, kapsananAylar, odemeBilgiMesaji }

// Makbuz (Defter Tasdik / Dijital Dönüşüm Katkı Payı) log türleri.
// 'makbuz' kaydı gönderilen mesajlar listesinde PDF bağlantısıyla görünür.
export const MAKBUZ_LOG_TURU = 'makbuz'

export const ODEME_LOG_TURLERI = ['odeme_bildirimi', 'borc_bildirimi', 'esmm_taslak', 'makbuz']

/**
 * Faturayı kesen serbest meslek erbabının (SMM) bilgileri.
 * Ofis adıyla eşleşen mükellef kaydından (ör. "AZİZ KORAY ÇİLEKCİ") alınır;
 * yoksa ofis kaydındaki ad/adres kullanılır.
 */
export async function faturaKesenGetir(ofisIdArg = null) {
  let ofis = null
  let kesen = null
  try {
    const ofisId = ofisIdArg || await getMyOfficeId()
    const { data } = await supabase.from('offices').select('*').eq('id', ofisId).maybeSingle()
    ofis = data || null
    const { data: adaylar } = await supabase.from('clients').select('*').eq('office_id', ofisId)
    const hedef = adresSadele(ofis?.name)
    if (hedef) {
      kesen = (adaylar || []).find((c) => adresSadele(c.name) === hedef) || null
      if (!kesen) {
        // Ünvan birebir yazılmamış olabilir: ofis sahibinin kendi kaydı.
        kesen = (adaylar || []).find((c) => String(c.name || '').toLocaleUpperCase('tr').includes(hedef.slice(0, 10))) || null
      }
    }
    // Ofis adı eşleşmezse: e-SMM yetkisi açık tek mükellef varsa o,
    // faturayı kesen serbest meslek erbabıdır (taslak sahibi de o olmalı).
    if (!kesen) {
      const esmmAdaylari = (adaylar || []).filter((c) => c.esmm)
      if (esmmAdaylari.length === 1) kesen = esmmAdaylari[0]
    }
  } catch { /* ofis/mükellef okunamazsa ofis kaydıyla devam */ }
  const adres = String(kesen?.address || ofis?.address || '').trim()
  const il = String(kesen?.city || 'İSTANBUL').trim()
  return {
    // Mükellef kaydındaki id: e-SMM taslakları faturayı KESEN kişinin
    // (SMM) kayıtlı taslaklarında görünsün diye taslak sahibi bu id olur.
    clientId: kesen?.id || null,
    unvan: String(kesen?.name || ofis?.name || '').trim(),
    kimlik: vergiKimligi(kesen || {}),
    sahis: sahisMi(kesen || {}),
    vergiDairesi: String(kesen?.tax_office || '').trim(),
    adres,
    il,
    ilce: ilceTahmini(il, adres, kesen?.district || ''),
    telefon: String(ofis?.phone || '').trim(),
    email: String(ofis?.email || '').trim(),
    ofis: String(ofis?.code || '').trim()
  }
}

/** e-SMM taslağını (e-Fatura kesim ekranındaki taslak biçimiyle) kaydeder. */
export async function esmmTaslakOlustur({ client, clientId, tutar, aciklama, tarih = new Date(), satici = null }) {
  const { key, payload, toplamlar } = esmmTaslakPayload({ client, clientId, tutar, aciklama, tarih, satici })
  await setAppSetting(key, JSON.stringify(payload))
  return { key, payload, toplamlar }
}

const isoOdemeTarihi = (tarih) => {
  if (tarih instanceof Date && !Number.isNaN(tarih.getTime())) {
    const iki = (n) => String(n).padStart(2, '0')
    return `${tarih.getFullYear()}-${iki(tarih.getMonth() + 1)}-${iki(tarih.getDate())}`
  }
  const metin = String(tarih || '').trim().slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(metin) ? metin : ''
}

// ---- e-SMM'ye DAHİL EDİLMEYECEK ödemeler -----------------------------------
// Ödeme kaydında "e-SMM fatura taslağı hazırla" işareti kaldırıldığında o ödeme
// aynı günün birleşik faturasına girmemelidir. Fatura taslağının hangi
// ödemeleri kapsadığı `odeme_ids` ile zaten tutuluyor; burada işaretsiz
// ödemelerin id'leri müşteri bazında app_settings'te saklanır.
const haricAnahtar = (clientId) => `efatura_haric_odeme_${clientId}`

export async function faturaHaricOdemeIdleri(clientId) {
  if (!clientId) return new Set()
  try {
    const satir = await getAppSetting(haricAnahtar(clientId))
    const deger = satir?.value ?? satir
    const liste = Array.isArray(deger) ? deger : JSON.parse(typeof deger === 'string' ? deger : '[]')
    return new Set((Array.isArray(liste) ? liste : []).map((id) => String(id)))
  } catch { return new Set() }
}

/**
 * Ödeme id'lerini "faturaya dahil değil" listesine ekler/çıkarır.
 * Ödeme kaydedilirken fatura seçeneği kapalıysa haric=true ile çağrılır.
 */
export async function faturaHaricIsaretle({ clientId, odemeIds = [], haric = true }) {
  const idler = (Array.isArray(odemeIds) ? odemeIds : [odemeIds]).map((id) => String(id)).filter(Boolean)
  if (!clientId || !idler.length) return
  const mevcut = await faturaHaricOdemeIdleri(clientId)
  for (const id of idler) {
    if (haric) mevcut.add(id)
    else mevcut.delete(id)
  }
  try {
    await setAppSetting(haricAnahtar(clientId), JSON.stringify([...mevcut]))
  } catch (e) {
    console.warn('Fatura hariç işareti kaydedilemedi:', e?.message || e)
  }
}

/**
 * Aynı müşterinin AYNI GÜN yaptığı tüm ödemeleri tek e-SMM taslağında
 * birleştirir. Tutarlar toplanır; kapsanan aylar/dönemler açıklamada tek tek
 * yazılır. Taslak anahtarı müşteri + gün bazında sabittir, böylece aynı gün
 * ikinci ödeme girildiğinde yeni taslak oluşmaz, mevcut taslak güncellenir.
 * GİB'e doldurulmuş (durum !== 'hazir') taslaklara DOKUNULMAZ; sonradan giren
 * ödeme için ayrı taslak açılır, böylece aynı tutar iki kez faturalanmaz.
 */
export async function esmmTaslakBirlestir({ client, clientId, tarih, aylikTutarlar = {}, satici = null, eskiTarih = null }) {
  const iso = isoOdemeTarihi(tarih)
  if (!iso) throw new Error('Geçerli ödeme tarihi yok.')
  const aliciId = clientId || client?.id
  if (!aliciId) throw new Error('Fatura taslağı için müşteri bilgisi yok.')
  const sahipId = satici?.clientId || satici?.id || aliciId
  const anahtar = (t) => `efatura_kesim_draft_${sahipId}_odeme_${aliciId}_${String(t).replace(/-/g, '')}`
  const hazirTaslaklariSil = async (t) => {
    const satirlar = await listAppSettings(anahtar(t)).catch(() => [])
    for (const r of satirlar) {
      try {
        const v = JSON.parse(r.value || '{}')
        if (v?.kaynak === 'odeme-takip' && v?.durum === 'hazir') await deleteAppSetting(r.key)
      } catch { /* bozuk/eski kayıt: yoksay */ }
    }
  }

  const { data, error } = await supabase
    .from('payments')
    .select('id, tutar, donem, odeme_tarihi, durum, odeme_kanali')
    .eq('client_id', aliciId)
    .eq('odeme_tarihi', iso)
  if (error) throw error
  // "e-SMM fatura taslağı hazırla" işareti kaldırılmış ödemeler birleşik
  // faturaya DAHİL EDİLMEZ (kullanıcı bilinçli olarak fatura dışı bıraktı).
  const haricIdler = await faturaHaricOdemeIdleri(aliciId)
  const odemeler = (data || [])
    .filter(tahsilEdildi)
    .filter((o) => !haricIdler.has(String(o.id)))

  const gunTaslaklari = async (t) => {
    const rows = await listAppSettings(anahtar(t)).catch(() => [])
    return rows
      .map((r) => {
        try { return { key: r.key, ...(JSON.parse(r.value || '{}')) } } catch { return null }
      })
      .filter(Boolean)
      .filter((x) => x.kaynak === 'odeme-takip')
  }

  const onEk = anahtar(iso)
  const taslaklar = await gunTaslaklari(iso)
  const eski = eskiTarih ? isoOdemeTarihi(eskiTarih) : ''
  const eskiTaslaklar = eski && eski !== iso ? await gunTaslaklari(eski) : []

  const gonderilmisIdler = new Set()
  let hazirTaslak = null
  for (const t of taslaklar) {
    if (t.durum === 'hazir') {
      if (!hazirTaslak) hazirTaslak = t
      continue
    }
    if (t.durum) (t.odeme_ids || []).forEach((id) => gonderilmisIdler.add(String(id)))
  }
  // Tarihi düzeltilen ödeme eski günün GİB'e gönderilmiş taslağında kaldıysa
  // yeni günün taslağına da eklenmemeli (mükerrer fatura olur).
  for (const t of eskiTaslaklar) {
    if (t.durum && t.durum !== 'hazir') (t.odeme_ids || []).forEach((id) => gonderilmisIdler.add(String(id)))
  }

  if (!odemeler.length) {
    for (const t of taslaklar) {
      if (t.durum !== 'hazir') continue
      try { await deleteAppSetting(t.key) } catch { /* yoksay */ }
    }
    if (eski && eski !== iso) await hazirTaslaklariSil(eski)
    return null
  }

  const dahil = odemeler.filter((o) => !gonderilmisIdler.has(String(o.id)))
  if (!dahil.length) {
    // Bugünün ödemeleri tamamen faturalanmışsa elde kalan "hazir" taslak
    // silinmiş bir ödemeye ait olabilir; mükerrer fatura olmaması için temizle.
    for (const t of taslaklar) {
      if (t.durum !== 'hazir') continue
      try { await deleteAppSetting(t.key) } catch { /* yoksay */ }
    }
    return { key: null, tutar: 0, adet: 0, atlandi: true, aciklama: '', aylar: [] }
  }

  const ozet = esmmOdemeOzeti({ odemeler: dahil, aylikTutarlar })
  if (!(ozet.toplam > 0)) return null

  const taslak = esmmTaslakPayload({
    client,
    clientId: aliciId,
    tutar: ozet.toplam,
    aciklama: ozet.aciklama,
    tarih: new Date(`${iso}T12:00:00`),
    satici
  })
  const idler = dahil.map((o) => Number(o.id)).filter((id) => Number.isFinite(id) && id > 0)
  const hedefKey = hazirTaslak?.key || `${onEk}_${idler.length ? Math.min(...idler) : Date.now()}`
  const payload = {
    ...taslak.payload,
    kaynak: 'odeme-takip',
    odeme_tarihi: iso,
    odeme_ids: dahil.map((o) => o.id),
    kapsanan_aylar: ozet.aylar
  }
  await setAppSetting(hedefKey, JSON.stringify(payload))
  // Aynı gün için birden fazla "hazir" taslak kalmışsa (eski sürüm artıkları)
  // tek taslak kuralını bozmasın diye fazlalıkları sil.
  for (const t of taslaklar) {
    if (t.key === hedefKey || t.durum !== 'hazir') continue
    try { await deleteAppSetting(t.key) } catch { /* yoksay */ }
  }

  // Ödeme tarihi düzeltildiyse eski günün taslağını da yeniden hesapla.
  if (eski && eski !== iso) {
    try {
      await esmmTaslakBirlestir({ client, clientId: aliciId, tarih: eski, aylikTutarlar, satici })
    } catch { /* eski gün temizliği başarısız olsa da yeni taslak korunur */ }
  }

  return {
    key: hedefKey,
    tutar: ozet.toplam,
    adet: dahil.length,
    aciklama: ozet.aciklama,
    aylar: ozet.aylar
  }
}

/**
 * Bir günün GİB'e gönderilmiş (durum !== 'hazir') e-SMM taslaklarında yer alan
 * ödeme id'lerini döndürür. Gönderilmiş fatura geri alınamaz; ödeme kaydı
 * düzeltilirken/silinirken mükerrer veya uyumsuz fatura oluşmaması için
 * çağıran ekran bu listeyi kontrol eder.
 */
export async function esmmGonderilmisOdemeIdleri({ clientId, tarih, satici = null }) {
  const iso = isoOdemeTarihi(tarih)
  if (!iso || !clientId) return new Set()
  const sahipId = satici?.clientId || satici?.id || clientId
  const onEk = `efatura_kesim_draft_${sahipId}_odeme_${clientId}_${iso.replace(/-/g, '')}`
  const satirlar = await listAppSettings(onEk).catch(() => [])
  const idler = new Set()
  for (const r of satirlar) {
    try {
      const v = JSON.parse(r.value || '{}')
      if (v?.kaynak === 'odeme-takip' && v?.durum && v.durum !== 'hazir') {
        (v.odeme_ids || []).forEach((id) => idler.add(String(id)))
      }
    } catch { /* bozuk kayıt: yoksay */ }
  }
  return idler
}

/** Gönderim kaydı (whatsapp_logs) — tarih/saat ve kime gönderildiği burada tutulur. */
export async function odemeGonderimKaydet({
  clientId,
  channel,
  target = '',
  status = 'sent',
  errorMessage = '',
  documentType = 'odeme_bildirimi',
  year = null,
  month = null,
  beyanType = 'muhasebe_odeme',
  belgeUrl = ''
}) {
  try {
    const whatsappKanali = String(channel || '').startsWith('whatsapp')
    const { error } = await supabase.from('whatsapp_logs').insert({
      client_id: clientId || null,
      beyan_type: beyanType,
      year: year || null,
      month: month || null,
      document_type: documentType,
      phone: whatsappKanali ? (target || '') : '',
      email: channel === 'email' ? (target || '') : '',
      channel,
      // message_id bu türlerde kullanılmıyor: makbuz PDF bağlantısı için ayrılır.
      message_id: belgeUrl || '',
      status,
      error_message: errorMessage || '',
      sent_at: new Date().toISOString()
    })
    if (error) console.error('Ödeme gönderim kaydı yazılamadı:', error)
  } catch (e) {
    console.error('Ödeme gönderim kaydı yazılamadı:', e)
  }
}

/**
 * Ödeme bilgilendirme mesajını WhatsApp'tan gönderir ve sonucu kaydeder.
 * belge: { url, ad } verilirse mesaj metni BELGENİN AÇIKLAMASI olur ve dosya
 *        WhatsApp'tan belge olarak gönderilir (yardımcı 2.8.440+).
 * Dönüş: { ok, adet, otomatik?, belge?, hatali? }
 */
export async function odemeMesajiGonderWhatsApp({ client, clientId, message, yil, ay, belge = null }) {
  const adresler = odemeGonderimAdresleri(client, 'whatsapp')
  if (!adresler.length) throw new Error('Müşterinin WhatsApp numarası kayıtlı değil.')
  const settings = await getSettings()
  // 2.8.440: Belge gönderiminde yardımcı servis logu kendisi yazar
  // (sendDocumentViaWhatsAppChannel → logSend); mükerrer kayıt olmasın.
  const belgeVar = !!(belge && belge.url)
  const gonderilenAdresler = []
  const hatalar = []
  let belgeGitti = false
  let linkYedek = false
  for (const adres of adresler) {
    try {
      let sonuc
      if (belgeVar) {
        sonuc = await sendDocumentViaWhatsAppChannel({
          phone: adres,
          documentUrl: belge.url,
          documentName: belge.ad || 'makbuz.pdf',
          caption: message,
          clientId,
          beyanType: 'muhasebe_odeme',
          year: yil || null,
          month: ay || null,
          documentType: 'makbuz',
          settings
        })
      } else {
        sonuc = await sendShareDocumentsViaWhatsApp({ phone: adres, message, settings, fallbackOnHelperFailure: false })
      }
      if (sonuc?.ok === false) {
        const hata = sonuc.not || sonuc.reason || 'WhatsApp gönderimi doğrulanamadı'
        if (!belgeVar) {
          await odemeGonderimKaydet({ clientId, channel: 'whatsapp', target: adres, status: 'failed', errorMessage: hata, year: yil, month: ay })
        }
        hatalar.push({ adres, hata })
        continue
      }
      if (belgeVar) {
        if (sonuc?.belge !== false) belgeGitti = true
        if (sonuc?.linkYedek) linkYedek = true
      } else {
        const otomatik = getWhatsAppChannel(settings) !== 'web' || sonuc?.otomatik !== false
        await odemeGonderimKaydet({
          clientId,
          channel: 'whatsapp',
          target: adres,
          status: otomatik ? 'sent' : 'pending',
          year: yil,
          month: ay
        })
      }
      gonderilenAdresler.push(adres)
    } catch (e) {
      const hata = e?.message || 'WhatsApp gönderilemedi'
      if (!belgeVar) {
        await odemeGonderimKaydet({ clientId, channel: 'whatsapp', target: adres, status: 'failed', errorMessage: hata, year: yil, month: ay }).catch(() => {})
      }
      hatalar.push({ adres, hata })
    }
  }
  if (!gonderilenAdresler.length) throw new Error(hatalar[0]?.hata || 'WhatsApp gönderilemedi')
  return { ok: true, adet: gonderilenAdresler.length, otomatik: true, hatali: hatalar, belge: belgeVar && belgeGitti, linkYedek }
}

/** Ödeme bilgilendirme mesajını e-posta ile gönderir (sendEmail kendi logunu yazar). */
export async function odemeMesajiGonderMail({ client, clientId, message, yil, ay, konu = null, ekler = [] }) {
  const adresler = odemeGonderimAdresleri(client, 'email')
  if (!adresler.length) throw new Error('Müşterinin e-posta adresi kayıtlı değil.')
  const baslik = konu
    || `Muhasebe Hizmet Bedeli Ödeme Bilgilendirmesi - ${String(yil || '').trim()}`.trim()
  for (const adres of adresler) {
    await sendEmail({
      toEmail: adres,
      toName: client?.company || client?.name || '',
      subject: baslik,
      message,
      // ekler: [{ url, name }] — yardımcı program URL'den indirip ekler
      documents: ekler,
      clientId,
      beyanType: 'muhasebe_odeme',
      year: yil || null,
      month: ay || null,
      documentType: 'odeme_bildirimi',
      fallbackOnHelperFailure: false
    })
  }
  return { ok: true, adet: adresler.length }
}

/**
 * Gönderilen mesaj kaydını (whatsapp_logs) siler.
 * Yalnızca ödeme bildirim türlerine ait kayıtlar silinebilir; başka
 * amaçla tutulan WhatsApp loglarına dokunulmaz.
 */
export async function odemeGonderimSil(id) {
  if (!id) throw new Error('Silinecek mesaj kaydı belirtilmedi')
  const { data, error } = await supabase
    .from('whatsapp_logs')
    .delete()
    .eq('id', id)
    .in('document_type', ODEME_LOG_TURLERI)
    .select('id')
  if (error) throw error
  if (!data || data.length === 0) {
    throw new Error('Kayıt silinemedi; yetki veya kayıt bulunamadı')
  }
}

/** Gönderilen ödeme mesajlarını (WhatsApp / Mail / fatura taslağı) listeler. */
export async function odemeGonderimleriGetir({ limit = 500 } = {}) {
  const { data, error } = await supabase
    .from('whatsapp_logs')
    .select('id, client_id, channel, phone, email, status, error_message, sent_at, document_type, year, month')
    .in('document_type', ODEME_LOG_TURLERI)
    .order('sent_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return data || []
}
