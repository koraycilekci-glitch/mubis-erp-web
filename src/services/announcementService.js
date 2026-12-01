import { supabase } from '../lib/supabase'
import { getWhatsAppConfig } from './settingsService'
import { getWhatsAppChannel, openWhatsAppWeb } from './whatsappService'
import { yardimciIsYerel } from '../utils/gibOdemeHelper'

const WHATSAPP_API_VERSION = 'v18.0'

function getWhatsAppApiUrl(phoneNumberId) {
  return `https://graph.facebook.com/${WHATSAPP_API_VERSION}/${phoneNumberId}/messages`
}

function normalizePhone(phone) {
  if (!phone) return ''
  let cleaned = String(phone).replace(/\D/g, '')
  if (!cleaned) return ''
  if (cleaned.startsWith('0')) cleaned = cleaned.slice(1)
  if (!cleaned.startsWith('90')) cleaned = '90' + cleaned
  return cleaned
}

// ============ DUYURU CRUD ============

export async function createAnnouncement({ title, message, type = 'duyuru', channels }) {
  try {
    const { data: userData } = await supabase.auth.getUser()
    const { data, error } = await supabase
      .from('announcements')
      .insert({
        title,
        message,
        type,
        channels,
        created_by: userData?.user?.id
      })
      .select()
      .single()
    if (error) {
      console.error('Duyuru olusturma hatasi:', error)
      throw new Error('Duyuru kaydedilemedi: ' + error.message)
    }
    return data
  } catch (e) {
    console.error('Duyuru olusturma hatasi:', e)
    throw e
  }
}

export async function getAnnouncements() {
  try {
    const { data, error } = await supabase
      .from('announcements')
      .select('*')
      .order('created_at', { ascending: false })
    if (error) {
      console.warn('Duyurular yuklenemedi:', error.message)
      return []
    }
    return data || []
  } catch (e) {
    console.warn('Duyurular yuklenemedi:', e.message)
    return []
  }
}

export async function getAnnouncementById(id) {
  try {
    const { data, error } = await supabase
      .from('announcements')
      .select('*, announcement_recipients(*)')
      .eq('id', id)
      .single()
    if (error) {
      console.warn('Duyuru bulunamadi:', error.message)
      return null
    }
    return data
  } catch (e) {
    console.warn('Duyuru bulunamadi:', e.message)
    return null
  }
}

export async function deleteAnnouncement(id) {
  try {
    const { error } = await supabase
      .from('announcements')
      .delete()
      .eq('id', id)
    if (error) console.warn('Duyuru silinemedi:', error.message)
  } catch (e) {
    console.warn('Duyuru silinemedi:', e.message)
  }
}

// ============ ALICI YONETIMI ============

export async function addRecipients(announcementId, clientIds, channel) {
  const rows = clientIds.map(clientId => ({
    announcement_id: announcementId,
    client_id: clientId,
    channel,
    status: 'bekliyor'
  }))
  const { data, error } = await supabase
    .from('announcement_recipients')
    .insert(rows)
    .select()
  if (error) throw new Error('Alıcılar eklenemedi: ' + error.message)
  if (!data || data.length !== rows.length) throw new Error('Alıcı kayıtları tamamlanamadı; gönderim başlatılmadı.')
  return data
}

export async function getRecipientsByAnnouncement(announcementId) {
  try {
    const { data, error } = await supabase
      .from('announcement_recipients')
      .select('*, clients(name, company, phone, email)')
      .eq('announcement_id', announcementId)
      .order('created_at', { ascending: true })
    if (error) {
      console.warn('Alicilar yuklenemedi:', error.message)
      return []
    }
    return data || []
  } catch (e) {
    console.warn('Alicilar yuklenemedi:', e.message)
    return []
  }
}

// ============ GONDERIM ============

async function sendWhatsAppText({ phone, message, settings }) {
  const to = normalizePhone(phone)
  if (!to) throw new Error('Geçerli telefon numarası bulunamadı')
  const channel = getWhatsAppChannel(settings)
  if (channel === 'web') {
    const result = await openWhatsAppWeb({ phone: to, message, kaynak: settings?.whatsapp_web_kaynak })
    if (result?.ok !== true || result?.otomatik !== true) {
      throw new Error(result?.not || result?.reason || 'WhatsApp gönderimi doğrulanamadı')
    }
    return result
  }
  if (channel === 'masaustu') {
    const result = await yardimciIsYerel('whatsapp-desktop-gonder', { telefon: to, mesaj: message })
    if (result?.ok !== true || result?.gonderildi !== true) {
      throw new Error(result?.not || result?.reason || 'WhatsApp masaüstü gönderimi doğrulanamadı')
    }
    return result
  }
  const { phoneNumberId, accessToken } = getWhatsAppConfig(settings)
  if (!phoneNumberId || !accessToken) throw new Error('WhatsApp API ayarları eksik')

  const res = await fetch(getWhatsAppApiUrl(phoneNumberId), {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'text',
      text: { body: message }
    })
  })

  const result = await res.json()
  if (!res.ok) {
    throw new Error(result?.error?.message || `WhatsApp API hatasi: ${res.status}`)
  }
  if (!result?.messages?.[0]?.id) throw new Error('WhatsApp API gönderimi doğrulamadı')
  return result
}

async function sendEmailMessage({ to, subject, body, settings }) {
  const { sendEmail } = await import('./whatsappService')
  return sendEmail({ toEmail: to, subject, message: body, settings, emailStyle: 'announcement' })
}

export async function sendAnnouncementToRecipients(announcementId, settings = null) {
  try {
    // Eger settings disaridan gelmediyse, veritabanindan cek
    if (!settings) {
      try {
        const { getSettings } = await import('./settingsService')
        settings = await getSettings()
      } catch (e) {
        console.warn('Ayarlar yuklenemedi:', e.message)
      }
    }

    // Recipients ve announcement bilgilerini cek
    const { data: announcement, error: aErr } = await supabase
      .from('announcements')
      .select('*')
      .eq('id', announcementId)
      .single()
    if (aErr) {
      console.error('Duyuru bulunamadi:', aErr)
      throw new Error('Duyuru bulunamadi: ' + aErr.message)
    }

    const { data: recipients, error: rErr } = await supabase
      .from('announcement_recipients')
      .select('*, clients(name, company, phone, email, phonenumbers, emails)')
      .eq('announcement_id', announcementId)
      .eq('status', 'bekliyor')
    if (rErr) {
      console.error('Alicilar bulunamadi:', rErr)
      throw new Error('Alicilar bulunamadi: ' + rErr.message)
    }

    if (!recipients || recipients.length === 0) {
      throw new Error('Bekleyen alıcı bulunamadı; gönderim yapılmadı.')
    }

    let sent = 0
    let failed = 0
    const errors = []

    for (const rec of recipients) {
      const client = rec.clients
      const message = formatAnnouncementMessage(announcement.message, client?.name || client?.company)
      let errorMessage = ''

      try {
        let targets
        let send
        if (rec.channel === 'whatsapp') {
          targets = [...new Set([
            client?.phone,
            ...(Array.isArray(client?.phonenumbers) ? client.phonenumbers.filter(pn => pn.isWhatsapp).map(pn => pn.phone) : [])
          ].map(normalizePhone).filter(Boolean))]
          if (!targets.length) throw new Error('Telefon numarası yok')
          send = phone => sendWhatsAppText({ phone, message, settings })
        } else if (rec.channel === 'email') {
          targets = [...new Set([
            client?.email,
            ...(Array.isArray(client?.emails) ? client.emails.map(item => item.email) : [])
          ].map(email => String(email || '').trim()).filter(Boolean))]
          if (!targets.length) throw new Error('E-posta adresi yok')
          send = async to => {
            const result = await sendEmailMessage({ to, subject: announcement.title, body: message, settings })
            if (result?.ok === false) throw new Error(result.error || result.reason || 'E-posta gönderilemedi')
          }
        } else {
          throw new Error('Desteklenmeyen gönderim kanalı: ' + rec.channel)
        }

        const targetErrors = []
        let delivered = 0
        for (const target of targets) {
          try {
            await send(target)
            delivered++
          } catch (err) {
            targetErrors.push(`${target}: ${err.message}`)
          }
        }
        if (targetErrors.length) {
          const partial = delivered ? `${delivered}/${targets.length} adrese gönderildi. Tekrar göndermeden önce başarılı adresleri kontrol edin. ` : ''
          throw new Error(partial + targetErrors.join('; '))
        }
      } catch (err) {
        errorMessage = err.message || 'Gönderim doğrulanamadı'
      }

      const { error: updateError } = await supabase
        .from('announcement_recipients')
        .update(errorMessage
          ? { status: 'basarisiz', error_message: errorMessage }
          : { status: 'gonderildi', sent_at: new Date().toISOString(), error_message: null })
        .eq('id', rec.id)
      if (updateError) throw new Error('Gönderim sonucu kaydedilemedi; tekrar göndermeden önce alıcıyı kontrol edin: ' + updateError.message)
      if (errorMessage) {
        failed++
        errors.push({ client: client?.name || client?.company || 'Bilinmeyen müşteri', channel: rec.channel, message: errorMessage })
      } else {
        sent++
      }
    }

    const { error: summaryError } = await supabase
      .from('announcements')
      .update({
        sent_count: (announcement.sent_count || 0) + sent,
        failed_count: (announcement.failed_count || 0) + failed
      })
      .eq('id', announcementId)
    if (summaryError) throw new Error('Gönderim özeti kaydedilemedi; tekrar göndermeden önce geçmişi kontrol edin: ' + summaryError.message)

    return { sent, failed, total: recipients.length, errors }
  } catch (e) {
    console.error('Gonderim hatasi:', e)
    throw e
  }
}

// ============ SABLONLAR ============

const DEFAULT_TEMPLATES = [
  {
    id: 'yeni_yil',
    title: 'Yeni Yil Duyurusu',
    message: 'Sayin {musteri_adi},\n\nYeni yilinizi en icten dileklerimizle kutlariz. Mali konularda her turlu destek icin yaninizdayiz.\n\nSaygilarimizla,\nMUBiS ERP'
  },
  {
    id: 'beyan_hatirlatma',
    title: 'Beyanname Hatirlatma',
    message: 'Sayin {musteri_adi},\n\nYaklasan beyanname donemi hatirlatmasidir. Lutfen gerekli evraklari hazirlayiniz.\n\nSaygilarimizla,\nMUBiS ERP'
  },
  {
    id: 'genel_duyuru',
    title: 'Genel Duyuru',
    message: 'Sayin {musteri_adi},\n\n{mesaj}\n\nSaygilarimizla,\nMUBiS ERP'
  }
]

const STORAGE_KEY = 'mubis_announcement_templates'
const DEFAULT_OVERRIDES_KEY = 'mubis_announcement_template_overrides'

export function getAnnouncementTemplates() {
  try {
    const custom = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    const overrides = JSON.parse(localStorage.getItem(DEFAULT_OVERRIDES_KEY) || '{}')
    return [...DEFAULT_TEMPLATES.map(template => ({ ...template, ...overrides[template.id], id: template.id })), ...custom]
  } catch (e) {
    console.warn('Sablonlar yuklenemedi:', e)
    return DEFAULT_TEMPLATES
  }
}

export function updateAnnouncementTemplate(templateId, { title, message }) {
  if (templateId.startsWith('custom_')) {
    const custom = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    if (!custom.some(template => template.id === templateId)) throw new Error('Şablon bulunamadı')
    localStorage.setItem(STORAGE_KEY, JSON.stringify(custom.map(template => template.id === templateId ? { ...template, title, message } : template)))
    return
  }
  if (!DEFAULT_TEMPLATES.some(template => template.id === templateId)) throw new Error('Şablon bulunamadı')
  const overrides = JSON.parse(localStorage.getItem(DEFAULT_OVERRIDES_KEY) || '{}')
  overrides[templateId] = { title, message }
  localStorage.setItem(DEFAULT_OVERRIDES_KEY, JSON.stringify(overrides))
}

export function addCustomTemplate(template) {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    const custom = stored ? JSON.parse(stored) : []
    const newTemplate = {
      id: 'custom_' + Date.now(),
      title: template.title,
      message: template.message
    }
    custom.push(newTemplate)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(custom))
    return newTemplate
  } catch (e) {
    console.error('Sablon eklenemedi:', e)
    throw e
  }
}

export function deleteCustomTemplate(templateId) {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return
    const custom = JSON.parse(stored)
    const filtered = custom.filter(t => t.id !== templateId)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(filtered))
  } catch (e) {
    console.error('Sablon silinemedi:', e)
  }
}

export function formatAnnouncementMessage(template, clientName) {
  return template
    .replace(/{musteri_adi}/g, clientName || 'Degerli Musterimiz')
}
