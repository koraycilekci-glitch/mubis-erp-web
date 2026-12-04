import { supabase } from '../lib/supabase'
import { getSettings, setAppSetting } from './settingsService'
import { getMyOfficeId } from './officeService'
import { sendEmail, sendShareDocumentsViaWhatsApp, getWhatsAppChannel } from './whatsappService'
import { odemeGonderimAdresleri } from '../utils/odemeGonderimKuyrugu'
import { ODEME_IMZA, bugunEtiketi, esmmTaslakPayload, faturaAciklamasi, kapsananAylar, odemeBilgiMesaji } from '../utils/odemeBildirimMetni'
import { adresSadele, ilceTahmini, sahisMi, vergiKimligi } from '../utils/mukellefKimlik'

// Ödeme kaydı sonrası otomatik bilgilendirme (WhatsApp / Mail) ve e-SMM
// fatura taslağı hazırlama işlemleri.
//
// - Mesajlar WhatsApp üzerinden gönderilir; Mail gönderimi toplu bildirim
//   ekranından yapılır ve ikisi de aynı log tablosunda (whatsapp_logs) tutulur.
// - Fatura taslağı e-Fatura/e-Arşiv/e-SMM kesim ekranının kullandığı
//   `efatura_kesim_draft_<clientId>_<ts>` kaydıyla aynı biçimde saklanır.

export { ODEME_IMZA, bugunEtiketi, faturaAciklamasi, kapsananAylar, odemeBilgiMesaji }

export const ODEME_LOG_TURLERI = ['odeme_bildirimi', 'borc_bildirimi', 'esmm_taslak']

/**
 * Faturayı kesen serbest meslek erbabının (SMM) bilgileri.
 * Ofis adıyla eşleşen mükellef kaydından (ör. "AZİZ KORAY ÇİLEKCİ") alınır;
 * yoksa ofis kaydındaki ad/adres kullanılır.
 */
export async function faturaKesenGetir() {
  let ofis = null
  let kesen = null
  try {
    const ofisId = await getMyOfficeId()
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
  } catch { /* ofis/mükellef okunamazsa ofis kaydıyla devam */ }
  const adres = String(kesen?.address || ofis?.address || '').trim()
  const il = String(kesen?.city || 'İSTANBUL').trim()
  return {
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
  beyanType = 'muhasebe_odeme'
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
      message_id: '',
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
 * Dönüş: { ok, adet, otomatik?, not? }
 */
export async function odemeMesajiGonderWhatsApp({ client, clientId, message, yil, ay }) {
  const adresler = odemeGonderimAdresleri(client, 'whatsapp')
  if (!adresler.length) throw new Error('Müşterinin WhatsApp numarası kayıtlı değil.')
  const settings = await getSettings()
  const sonuc = await sendShareDocumentsViaWhatsApp({ phone: adresler[0], message, settings, fallbackOnHelperFailure: false })
  if (sonuc?.ok === false) {
    const hata = sonuc.not || sonuc.reason || 'WhatsApp gönderimi doğrulanamadı'
    await odemeGonderimKaydet({ clientId, channel: 'whatsapp', target: adresler[0], status: 'failed', errorMessage: hata, year: yil, month: ay })
    throw new Error(hata)
  }
  const otomatik = getWhatsAppChannel(settings) !== 'web' || sonuc?.otomatik !== false
  await odemeGonderimKaydet({
    clientId,
    channel: 'whatsapp',
    target: adresler[0],
    status: otomatik ? 'sent' : 'pending',
    year: yil,
    month: ay
  })
  return { ok: true, adet: 1, otomatik, teslim: sonuc?.teslimDurumu || '' }
}

/** Ödeme bilgilendirme mesajını e-posta ile gönderir (sendEmail kendi logunu yazar). */
export async function odemeMesajiGonderMail({ client, clientId, message, yil, ay }) {
  const adresler = odemeGonderimAdresleri(client, 'email')
  if (!adresler.length) throw new Error('Müşterinin e-posta adresi kayıtlı değil.')
  const baslik = `Muhasebe Hizmet Bedeli Ödeme Bilgilendirmesi - ${String(yil || '').trim()}`.trim()
  for (const adres of adresler) {
    await sendEmail({
      toEmail: adres,
      toName: client?.company || client?.name || '',
      subject: baslik,
      message,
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
