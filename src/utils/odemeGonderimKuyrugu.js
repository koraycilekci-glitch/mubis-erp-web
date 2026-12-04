export const ODEME_TEST_MESAJI = 'MUBİS test mesajı - lütfen dikkate almayın'

export function odemeGonderimAdresleri(client, channel) {
  if (channel === 'whatsapp') {
    // Ödeme ekranındaki gönderimler ELLE yapılır: müşterinin "otomatik
    // WhatsApp bildirimi" izni (whatsapp_opt_out) burada DİKKATE ALINMAZ.
    // Bu izin yalnızca otomatik hatırlatma cron'larında (beyan/ödeme/e-Tebligat)
    // uygulanır.
    const extra = client?.phoneNumbers || client?.phonenumbers
    const numbers = [client?.phone, ...(Array.isArray(extra) ? extra : []).filter(item => item?.isWhatsapp).map(item => item.phone)]
    return [...new Set(numbers.map(number => String(number || '').trim()).filter(number => number.replace(/\D/g, '').length >= 10))].slice(0, 1)
  }
  const emails = Array.isArray(client?.emails) ? client.emails : []
  return [...new Set([client?.email, ...emails.map(item => typeof item === 'string' ? item : item?.email)].map(email => String(email || '').trim()).filter(Boolean))]
}

export async function odemeGonderimKuyrugunuCalistir({ liste, otomatik, durduruldu, durumGuncelle, gonder }) {
  for (let index = 0; index < liste.length; index++) {
    if (durduruldu()) break
    const item = liste[index]
    if (item.durum !== 'bekliyor') continue
    durumGuncelle(index, { durum: 'gonderiliyor', aciklama: '' })
    try {
      const sonuc = await gonder(item, durduruldu)
      durumGuncelle(index, sonuc)
    } catch (error) {
      durumGuncelle(index, { durum: 'hata', aciklama: error?.message || 'Gönderim doğrulanamadı' })
    }
    if (!otomatik) break
  }
}
